-- Brain receipt integrity: preserve the exact bounded context pack, its recall
-- mode, and reflection provenance. Canonical journals and memories remain the
-- source of truth; deleting one cascades to any copied recommendation receipt.

alter table public.recommendations
  add column if not exists brain_enabled boolean not null default false;

alter table public.sources
  add column if not exists reflection_context jsonb;

alter table public.sources
  drop constraint if exists sources_reflection_context_check;

alter table public.sources
  add constraint sources_reflection_context_check
  check (reflection_context is null or jsonb_typeof(reflection_context) = 'object');

create or replace function public.prepare_journal_source_update()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if old.source_type = 'journal' and new.source_type = 'journal' then
    if new.content is distinct from old.content then
      new.content_revision := old.content_revision + 1;
      new.reflection := null;
      new.reflection_context := null;
      new.reflected_revision := null;
    else
      new.content_revision := old.content_revision;
    end if;
  end if;

  return new;
end;
$$;

revoke execute on function public.prepare_journal_source_update()
from public, anon, authenticated;

alter table public.recommendation_context_items
  add column if not exists memory_id uuid,
  add column if not exists used boolean not null default false,
  add column if not exists effect text,
  add column if not exists importance numeric(4,3),
  add column if not exists explanation text;

alter table public.recommendation_context_items
  drop constraint if exists recommendation_context_items_item_type_check,
  drop constraint if exists recommendation_context_items_selection_reason_check,
  drop constraint if exists recommendation_context_items_snapshot_title_check,
  drop constraint if exists recommendation_context_items_check,
  drop constraint if exists recommendation_context_items_effect_check,
  drop constraint if exists recommendation_context_items_importance_check,
  drop constraint if exists recommendation_context_items_explanation_check,
  drop constraint if exists recommendation_context_items_usage_check,
  drop constraint if exists recommendation_context_items_memory_id_user_id_fkey;

alter table public.recommendation_context_items
  add constraint recommendation_context_items_memory_id_user_id_fkey
    foreign key (memory_id, user_id)
    references public.memories(id, user_id) on delete cascade,
  add constraint recommendation_context_items_item_type_check
    check (item_type in ('journal', 'pattern', 'prior_advice')),
  add constraint recommendation_context_items_selection_reason_check
    check (selection_reason in ('pinned', 'recent', 'relevant', 'approved', 'continuity')),
  add constraint recommendation_context_items_snapshot_title_check
    check (char_length(btrim(snapshot_title)) between 1 and 600),
  add constraint recommendation_context_items_effect_check
    check (effect is null or effect in ('supports', 'cautions', 'background')),
  add constraint recommendation_context_items_importance_check
    check (importance is null or (importance >= 0 and importance <= 1)),
  add constraint recommendation_context_items_explanation_check
    check (explanation is null or char_length(btrim(explanation)) between 1 and 600),
  add constraint recommendation_context_items_usage_check
    check (
      (used and effect is not null and importance is not null and explanation is not null)
      or
      (not used and effect is null and importance is null and explanation is null)
    ),
  add constraint recommendation_context_items_check
    check (
      (
        item_type = 'journal'
        and source_id is not null
        and memory_id is null
        and prior_recommendation_id is null
        and source_revision is not null
        and source_revision >= 1
        and selection_reason in ('pinned', 'recent', 'relevant')
      )
      or
      (
        item_type = 'pattern'
        and source_id is null
        and memory_id is not null
        and prior_recommendation_id is null
        and source_revision is null
        and selection_reason = 'approved'
      )
      or
      (
        item_type = 'prior_advice'
        and source_id is null
        and memory_id is null
        and prior_recommendation_id is not null
        and source_revision is null
        and selection_reason in ('relevant', 'continuity')
      )
    );

create index if not exists recommendation_context_memory_owner_idx
  on public.recommendation_context_items(memory_id, user_id)
  where memory_id is not null;

drop policy if exists "recommendation_context_insert_own"
on public.recommendation_context_items;

create policy "recommendation_context_insert_own"
on public.recommendation_context_items
for insert to authenticated
with check (
  (select auth.uid()) = user_id
  and exists (
    select 1
    from public.recommendations as owned_recommendation
    where owned_recommendation.id = recommendation_id
      and owned_recommendation.user_id = user_id
  )
  and (
    (
      item_type = 'journal'
      and source_id is not null
      and memory_id is null
      and prior_recommendation_id is null
      and exists (
        select 1
        from public.sources as owned_source
        where owned_source.id = source_id
          and owned_source.user_id = user_id
          and owned_source.source_type = 'journal'
      )
    )
    or
    (
      item_type = 'pattern'
      and source_id is null
      and memory_id is not null
      and prior_recommendation_id is null
      and exists (
        select 1
        from public.memories as owned_memory
        where owned_memory.id = memory_id
          and owned_memory.user_id = user_id
      )
    )
    or
    (
      item_type = 'prior_advice'
      and source_id is null
      and memory_id is null
      and prior_recommendation_id is not null
      and prior_recommendation_id <> recommendation_id
      and exists (
        select 1
        from public.recommendations as owned_prior_recommendation
        where owned_prior_recommendation.id = prior_recommendation_id
          and owned_prior_recommendation.user_id = user_id
          and owned_prior_recommendation.profile_variant = 'baseline'
      )
    )
  )
);

create or replace function public.record_brain_recommendation(
  p_question text,
  p_recommendation jsonb,
  p_context_items jsonb,
  p_ai_provider text
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_recommendation_id uuid;
  v_brain_enabled boolean;
  v_influence jsonb;
  v_context jsonb;
  v_memory_id uuid;
  v_item_id uuid;
  v_item_type text;
  v_selection_reason text;
  v_score double precision;
  v_source_revision integer;
  v_snapshot_title text;
  v_snapshot_excerpt text;
  v_occurred_at timestamptz;
  v_target_occurred_at timestamptz;
  v_importance numeric;
  v_context_importance numeric;
  v_used boolean;
  v_effect text;
  v_explanation text;
  v_position integer := 0;
  v_seen_memory_ids uuid[] := '{}';
  v_seen_context_memory_ids uuid[] := '{}';
  v_seen_source_ids uuid[] := '{}';
  v_seen_advice_ids uuid[] := '{}';
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  begin
    v_brain_enabled := coalesce((p_recommendation ->> 'brainEnabled')::boolean, false);
  exception when invalid_text_representation then
    raise exception 'Invalid Brain recall mode' using errcode = '22023';
  end;

  if char_length(btrim(coalesce(p_question, ''))) not between 8 and 1000
    or jsonb_typeof(p_recommendation) <> 'object'
    or jsonb_typeof(p_context_items) <> 'array'
    or jsonb_array_length(p_context_items) > 32
    or char_length(btrim(coalesce(p_ai_provider, ''))) not between 1 and 80
    or char_length(btrim(coalesce(p_recommendation ->> 'title', ''))) not between 1 and 240
    or char_length(btrim(coalesce(p_recommendation ->> 'summary', ''))) not between 1 and 3000
    or char_length(btrim(coalesce(p_recommendation ->> 'recommendation', ''))) not between 1 and 20000
    or jsonb_typeof(coalesce(p_recommendation -> 'nextSteps', '[]'::jsonb)) <> 'array'
    or jsonb_array_length(coalesce(p_recommendation -> 'nextSteps', '[]'::jsonb)) not between 2 and 4
    or jsonb_typeof(coalesce(p_recommendation -> 'uncertainties', '[]'::jsonb)) <> 'array'
    or jsonb_array_length(coalesce(p_recommendation -> 'uncertainties', '[]'::jsonb)) > 10
    or jsonb_typeof(coalesce(p_recommendation -> 'influences', '[]'::jsonb)) <> 'array'
    or jsonb_array_length(coalesce(p_recommendation -> 'influences', '[]'::jsonb)) > 100 then
    raise exception 'Invalid Brain recommendation payload' using errcode = '22023';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_recommendation -> 'nextSteps') as item(value)
    where jsonb_typeof(item.value) <> 'string'
      or char_length(item.value #>> '{}') not between 1 and 2000
  )
  or exists (
    select 1
    from jsonb_array_elements(coalesce(p_recommendation -> 'uncertainties', '[]'::jsonb)) as item(value)
    where jsonb_typeof(item.value) <> 'string'
      or char_length(item.value #>> '{}') not between 1 and 2000
  ) then
    raise exception 'Invalid Brain recommendation lists' using errcode = '22023';
  end if;

  insert into public.recommendations (
    user_id,
    question,
    profile_variant,
    title,
    answer,
    summary,
    next_steps,
    uncertainties,
    ai_provider,
    brain_enabled
  )
  values (
    v_user_id,
    btrim(p_question),
    'baseline',
    btrim(p_recommendation ->> 'title'),
    btrim(p_recommendation ->> 'recommendation'),
    btrim(p_recommendation ->> 'summary'),
    p_recommendation -> 'nextSteps',
    coalesce(p_recommendation -> 'uncertainties', '[]'::jsonb),
    btrim(p_ai_provider),
    v_brain_enabled
  )
  returning id into v_recommendation_id;

  for v_influence in
    select item.value
    from jsonb_array_elements(
      coalesce(p_recommendation -> 'influences', '[]'::jsonb)
    ) as item(value)
  loop
    if jsonb_typeof(v_influence) <> 'object'
      or coalesce(v_influence ->> 'direction', '')
        not in ('toward', 'away', 'constraint')
      or char_length(btrim(coalesce(v_influence ->> 'explanation', '')))
        not between 1 and 3000 then
      continue;
    end if;

    begin
      v_memory_id := (v_influence ->> 'memoryId')::uuid;
      v_importance := (v_influence ->> 'importance')::numeric;
    exception
      when invalid_text_representation or numeric_value_out_of_range then
        continue;
    end;

    if v_importance < 0
      or v_importance > 1
      or v_memory_id = any(v_seen_memory_ids) then
      continue;
    end if;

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
      v_recommendation_id,
      owned_memory.id,
      v_influence ->> 'direction',
      v_importance,
      btrim(v_influence ->> 'explanation')
    from public.memories as owned_memory
    where owned_memory.id = v_memory_id
      and owned_memory.user_id = v_user_id
      and owned_memory.status in ('active', 'contextualized');

    if found then
      v_seen_memory_ids := array_append(v_seen_memory_ids, v_memory_id);
    end if;
  end loop;

  for v_context in
    select item.value
    from jsonb_array_elements(p_context_items) with ordinality as item(value, position)
    order by item.position
  loop
    if jsonb_typeof(v_context) <> 'object' then
      continue;
    end if;

    v_item_type := coalesce(v_context ->> 'item_type', v_context ->> 'itemType');
    v_selection_reason := coalesce(
      v_context ->> 'selection_reason',
      v_context ->> 'selectionReason'
    );
    v_snapshot_title := btrim(coalesce(v_context ->> 'title', ''));
    v_snapshot_excerpt := btrim(coalesce(v_context ->> 'excerpt', ''));
    v_effect := nullif(btrim(coalesce(v_context ->> 'effect', '')), '');
    v_explanation := nullif(btrim(coalesce(v_context ->> 'explanation', '')), '');

    if v_item_type not in ('journal', 'pattern', 'prior_advice')
      or v_selection_reason not in ('pinned', 'recent', 'relevant', 'approved', 'continuity')
      or char_length(v_snapshot_title) not between 1 and 600
      or char_length(v_snapshot_excerpt) not between 1 and 6000 then
      continue;
    end if;

    begin
      v_item_id := coalesce(v_context ->> 'item_id', v_context ->> 'itemId')::uuid;
      v_score := coalesce(v_context ->> 'score', '0')::double precision;
      v_used := coalesce((v_context ->> 'used')::boolean, false);
      v_context_importance := nullif(v_context ->> 'importance', '')::numeric;
      v_occurred_at := nullif(
        coalesce(v_context ->> 'occurred_at', v_context ->> 'occurredAt'),
        ''
      )::timestamptz;
    exception
      when invalid_text_representation or numeric_value_out_of_range then
        continue;
    end;

    if v_score < 0 or v_score > 1000 then
      continue;
    end if;

    if v_used then
      if v_effect not in ('supports', 'cautions', 'background')
        or v_context_importance is null
        or v_context_importance < 0
        or v_context_importance > 1
        or char_length(coalesce(v_explanation, '')) not between 1 and 600 then
        continue;
      end if;
    else
      v_effect := null;
      v_context_importance := null;
      v_explanation := null;
    end if;

    v_source_revision := null;
    v_target_occurred_at := null;

    if v_item_type = 'journal' then
      if v_selection_reason not in ('pinned', 'recent', 'relevant')
        or v_item_id = any(v_seen_source_ids) then
        continue;
      end if;

      begin
        v_source_revision := coalesce(
          v_context ->> 'source_revision',
          v_context ->> 'sourceRevision'
        )::integer;
      exception
        when invalid_text_representation or numeric_value_out_of_range then
          continue;
      end;

      select coalesce(
        owned_source.source_date::timestamp at time zone 'UTC',
        owned_source.created_at
      )
      into v_target_occurred_at
      from public.sources as owned_source
      where owned_source.id = v_item_id
        and owned_source.user_id = v_user_id
        and owned_source.source_type = 'journal'
        and v_source_revision between 1 and owned_source.content_revision;

      if not found then
        continue;
      end if;
    elsif v_item_type = 'pattern' then
      if v_selection_reason <> 'approved'
        or v_item_id = any(v_seen_context_memory_ids) then
        continue;
      end if;

      select coalesce(
        owned_memory.last_confirmed_at::timestamp at time zone 'UTC',
        owned_memory.first_seen_at::timestamp at time zone 'UTC',
        owned_memory.created_at
      )
      into v_target_occurred_at
      from public.memories as owned_memory
      where owned_memory.id = v_item_id
        and owned_memory.user_id = v_user_id;

      if not found then
        continue;
      end if;
    else
      if v_selection_reason not in ('relevant', 'continuity')
        or v_item_id = any(v_seen_advice_ids)
        or v_item_id = v_recommendation_id then
        continue;
      end if;

      select owned_advice.created_at
      into v_target_occurred_at
      from public.recommendations as owned_advice
      where owned_advice.id = v_item_id
        and owned_advice.user_id = v_user_id
        and owned_advice.profile_variant = 'baseline';

      if not found then
        continue;
      end if;
    end if;

    v_position := v_position + 1;
    insert into public.recommendation_context_items (
      user_id,
      recommendation_id,
      position,
      item_type,
      source_id,
      memory_id,
      prior_recommendation_id,
      snapshot_title,
      snapshot_excerpt,
      occurred_at,
      selection_reason,
      score,
      source_revision,
      used,
      effect,
      importance,
      explanation
    )
    values (
      v_user_id,
      v_recommendation_id,
      v_position,
      v_item_type,
      case when v_item_type = 'journal' then v_item_id else null end,
      case when v_item_type = 'pattern' then v_item_id else null end,
      case when v_item_type = 'prior_advice' then v_item_id else null end,
      v_snapshot_title,
      v_snapshot_excerpt,
      coalesce(v_occurred_at, v_target_occurred_at, now()),
      v_selection_reason,
      v_score,
      v_source_revision,
      v_used,
      v_effect,
      v_context_importance,
      v_explanation
    );

    if v_item_type = 'journal' then
      v_seen_source_ids := array_append(v_seen_source_ids, v_item_id);
    elsif v_item_type = 'pattern' then
      v_seen_context_memory_ids := array_append(v_seen_context_memory_ids, v_item_id);
    else
      v_seen_advice_ids := array_append(v_seen_advice_ids, v_item_id);
    end if;
  end loop;

  return v_recommendation_id;
end;
$$;

comment on function public.record_brain_recommendation(text, jsonb, jsonb, text) is
  'Atomically persists one normal answer, its recall mode, valid pattern influences, and an exact owner-checked snapshot of every supplied context item.';

revoke all on function public.record_brain_recommendation(text, jsonb, jsonb, text)
from public, anon, authenticated;
grant execute on function public.record_brain_recommendation(text, jsonb, jsonb, text)
to authenticated;
