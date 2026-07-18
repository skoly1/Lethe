create or replace function public.import_memory_batch(
  p_source jsonb,
  p_memories jsonb
)
returns table(source_id uuid, memory_ids uuid[])
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_source_id uuid;
  v_memory_ids uuid[] := '{}';
  v_memory jsonb;
  v_memory_id uuid;
  v_evidence jsonb;
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if jsonb_typeof(p_source) <> 'object'
    or jsonb_typeof(p_memories) <> 'array'
    or jsonb_array_length(p_memories) > 100 then
    raise exception 'Invalid memory import payload' using errcode = '22023';
  end if;

  if length(coalesce(p_source ->> 'title', '')) not between 1 and 160
    or length(coalesce(p_source ->> 'sourceType', 'conversation')) > 40 then
    raise exception 'Invalid source metadata' using errcode = '22023';
  end if;

  insert into public.sources (user_id, title, source_type, source_date)
  values (
    v_user_id,
    p_source ->> 'title',
    coalesce(nullif(p_source ->> 'sourceType', ''), 'conversation'),
    nullif(p_source ->> 'sourceDate', '')::date
  )
  returning id into v_source_id;

  for v_memory in
    select value from jsonb_array_elements(p_memories)
  loop
    if jsonb_typeof(v_memory) <> 'object'
      or length(coalesce(v_memory ->> 'claim', '')) not between 1 and 600
      or length(coalesce(v_memory ->> 'detail', '')) > 2000
      or length(coalesce(v_memory ->> 'context', '')) > 2000
      or jsonb_typeof(coalesce(v_memory -> 'evidence', '[]'::jsonb)) <> 'array' then
      raise exception 'Invalid memory in import payload' using errcode = '22023';
    end if;

    insert into public.memories (
      user_id,
      claim,
      detail,
      kind,
      temporal_scope,
      confidence,
      first_seen_at,
      last_confirmed_at,
      review_at,
      context
    )
    values (
      v_user_id,
      v_memory ->> 'claim',
      coalesce(v_memory ->> 'detail', ''),
      v_memory ->> 'kind',
      v_memory ->> 'temporalScope',
      (v_memory ->> 'confidence')::numeric,
      nullif(v_memory ->> 'firstSeenAt', '')::date,
      nullif(v_memory ->> 'lastConfirmedAt', '')::date,
      nullif(v_memory ->> 'reviewAt', '')::date,
      nullif(v_memory ->> 'context', '')
    )
    returning id into v_memory_id;

    v_memory_ids := array_append(v_memory_ids, v_memory_id);

    insert into public.memory_events (
      user_id,
      memory_id,
      action,
      after_data
    )
    select
      v_user_id,
      v_memory_id,
      'created',
      to_jsonb(saved_memory)
    from public.memories as saved_memory
    where saved_memory.id = v_memory_id
      and saved_memory.user_id = v_user_id;

    for v_evidence in
      select value
      from jsonb_array_elements(coalesce(v_memory -> 'evidence', '[]'::jsonb))
    loop
      if jsonb_typeof(v_evidence) <> 'object'
        or length(coalesce(v_evidence ->> 'excerpt', '')) not between 1 and 1500 then
        raise exception 'Invalid evidence in import payload' using errcode = '22023';
      end if;

      insert into public.memory_evidence (
        user_id,
        memory_id,
        source_id,
        excerpt,
        observed_at,
        relationship
      )
      values (
        v_user_id,
        v_memory_id,
        v_source_id,
        v_evidence ->> 'excerpt',
        nullif(v_evidence ->> 'observedAt', '')::date,
        v_evidence ->> 'relationship'
      );
    end loop;
  end loop;

  return query select v_source_id, v_memory_ids;
end;
$$;

revoke all on function public.import_memory_batch(jsonb, jsonb)
from public, anon, authenticated;
grant execute on function public.import_memory_batch(jsonb, jsonb)
to authenticated;

create or replace function public.update_memory_with_event(
  p_memory_id uuid,
  p_status text,
  p_claim text,
  p_context text,
  p_context_is_set boolean
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_before public.memories%rowtype;
  v_after public.memories%rowtype;
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if p_status not in ('active', 'contextualized', 'released', 'rewritten')
    or (p_claim is not null and length(p_claim) not between 1 and 600)
    or (p_context is not null and length(p_context) > 2000) then
    raise exception 'Invalid memory update payload' using errcode = '22023';
  end if;

  select *
  into v_before
  from public.memories
  where id = p_memory_id
    and user_id = v_user_id
  for update;

  if not found then
    return null;
  end if;

  update public.memories
  set
    status = p_status,
    claim = coalesce(p_claim, v_before.claim),
    context = case when p_context_is_set then p_context else v_before.context end
  where id = p_memory_id
    and user_id = v_user_id
  returning * into v_after;

  insert into public.memory_events (
    user_id,
    memory_id,
    action,
    before_data,
    after_data
  )
  values (
    v_user_id,
    p_memory_id,
    p_status,
    to_jsonb(v_before),
    to_jsonb(v_after)
  );

  return to_jsonb(v_after);
end;
$$;

revoke all on function public.update_memory_with_event(uuid, text, text, text, boolean)
from public, anon, authenticated;
grant execute on function public.update_memory_with_event(uuid, text, text, text, boolean)
to authenticated;

create or replace function public.record_crossing(
  p_question text,
  p_kept jsonb,
  p_released jsonb,
  p_receipt jsonb,
  p_released_memory_ids uuid[]
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_kept_id uuid;
  v_released_id uuid;
  v_crossing_id uuid;
  v_influence jsonb;
  v_memory_id uuid;
  v_owned_released_memory_ids uuid[] := '{}';
  v_sensitivity_score smallint;
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if length(coalesce(p_question, '')) not between 8 and 1000
    or jsonb_typeof(p_kept) <> 'object'
    or jsonb_typeof(p_released) <> 'object'
    or jsonb_typeof(p_receipt) <> 'object' then
    raise exception 'Invalid crossing payload' using errcode = '22023';
  end if;

  insert into public.recommendations (
    user_id,
    question,
    profile_variant,
    title,
    answer,
    summary,
    next_steps,
    uncertainties
  )
  values (
    v_user_id,
    p_question,
    'mnemosyne',
    p_kept ->> 'title',
    p_kept ->> 'recommendation',
    p_kept ->> 'summary',
    coalesce(p_kept -> 'nextSteps', '[]'::jsonb),
    coalesce(p_kept -> 'uncertainties', '[]'::jsonb)
  )
  returning id into v_kept_id;

  if jsonb_typeof(p_kept -> 'influences') = 'array' then
    for v_influence in
      select value from jsonb_array_elements(p_kept -> 'influences')
    loop
      begin
        v_memory_id := (v_influence ->> 'memoryId')::uuid;
      exception when invalid_text_representation then
        continue;
      end;

      insert into public.recommendation_influences (
        user_id,
        recommendation_id,
        memory_id,
        direction,
        importance,
        explanation
      )
      select
        v_user_id,
        v_kept_id,
        owned_memory.id,
        v_influence ->> 'direction',
        least(1, greatest(0, (v_influence ->> 'importance')::numeric)),
        v_influence ->> 'explanation'
      from public.memories as owned_memory
      where owned_memory.id = v_memory_id
        and owned_memory.user_id = v_user_id;
    end loop;
  end if;

  insert into public.recommendations (
    user_id,
    question,
    profile_variant,
    title,
    answer,
    summary,
    next_steps,
    uncertainties
  )
  values (
    v_user_id,
    p_question,
    'lethe',
    p_released ->> 'title',
    p_released ->> 'recommendation',
    p_released ->> 'summary',
    coalesce(p_released -> 'nextSteps', '[]'::jsonb),
    coalesce(p_released -> 'uncertainties', '[]'::jsonb)
  )
  returning id into v_released_id;

  if jsonb_typeof(p_released -> 'influences') = 'array' then
    for v_influence in
      select value from jsonb_array_elements(p_released -> 'influences')
    loop
      begin
        v_memory_id := (v_influence ->> 'memoryId')::uuid;
      exception when invalid_text_representation then
        continue;
      end;

      insert into public.recommendation_influences (
        user_id,
        recommendation_id,
        memory_id,
        direction,
        importance,
        explanation
      )
      select
        v_user_id,
        v_released_id,
        owned_memory.id,
        v_influence ->> 'direction',
        least(1, greatest(0, (v_influence ->> 'importance')::numeric)),
        v_influence ->> 'explanation'
      from public.memories as owned_memory
      where owned_memory.id = v_memory_id
        and owned_memory.user_id = v_user_id;
    end loop;
  end if;

  select coalesce(array_agg(owned_memory.id), '{}')
  into v_owned_released_memory_ids
  from public.memories as owned_memory
  where owned_memory.user_id = v_user_id
    and owned_memory.id = any(coalesce(p_released_memory_ids, '{}'));

  v_sensitivity_score := least(
    100,
    greatest(0, round(coalesce((p_receipt ->> 'sensitivityScore')::numeric, 0)))
  )::smallint;

  insert into public.crossings (
    user_id,
    question,
    kept_recommendation_id,
    released_recommendation_id,
    released_memory_ids,
    sensitivity_score,
    comparison
  )
  values (
    v_user_id,
    p_question,
    v_kept_id,
    v_released_id,
    v_owned_released_memory_ids,
    v_sensitivity_score,
    p_receipt
  )
  returning id into v_crossing_id;

  return v_crossing_id;
end;
$$;

revoke all on function public.record_crossing(text, jsonb, jsonb, jsonb, uuid[])
from public, anon, authenticated;
grant execute on function public.record_crossing(text, jsonb, jsonb, jsonb, uuid[])
to authenticated;
