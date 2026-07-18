-- Bound imported evidence before any durable memory can be committed.
--
-- The application and Brain use at most a small evidence set per pattern.
-- Enforcing the same 1..10 bound transactionally prevents oversized imports
-- from creating unbounded nested recall payloads.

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

  if jsonb_typeof(p_source) is distinct from 'object'
    or jsonb_typeof(p_memories) is distinct from 'array'
    or jsonb_array_length(p_memories) > 100 then
    raise exception 'Invalid memory import payload' using errcode = '22023';
  end if;

  if jsonb_typeof(p_source -> 'title') is distinct from 'string'
    or (
      p_source ? 'sourceType'
      and jsonb_typeof(p_source -> 'sourceType') is distinct from 'string'
    )
    or length(coalesce(p_source ->> 'title', '')) not between 1 and 160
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
    if jsonb_typeof(v_memory) is distinct from 'object'
      or jsonb_typeof(v_memory -> 'claim') is distinct from 'string'
      or jsonb_typeof(v_memory -> 'detail') is distinct from 'string'
      or jsonb_typeof(v_memory -> 'kind') is distinct from 'string'
      or jsonb_typeof(v_memory -> 'temporalScope') is distinct from 'string'
      or jsonb_typeof(v_memory -> 'confidence') is distinct from 'number'
      or length(coalesce(v_memory ->> 'claim', '')) not between 1 and 600
      or length(coalesce(v_memory ->> 'detail', '')) > 2000
      or length(coalesce(v_memory ->> 'context', '')) > 2000
      or jsonb_typeof(v_memory -> 'evidence') is distinct from 'array'
      or jsonb_array_length(v_memory -> 'evidence') not between 1 and 10 then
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
      from jsonb_array_elements(v_memory -> 'evidence')
    loop
      if jsonb_typeof(v_evidence) is distinct from 'object'
        or jsonb_typeof(v_evidence -> 'excerpt') is distinct from 'string'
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

comment on function public.import_memory_batch(jsonb, jsonb) is
  'Atomically imports up to 100 memories, each with 1..10 bounded evidence items.';

revoke all on function public.import_memory_batch(jsonb, jsonb)
from public, anon, authenticated;
grant execute on function public.import_memory_batch(jsonb, jsonb)
to authenticated;
