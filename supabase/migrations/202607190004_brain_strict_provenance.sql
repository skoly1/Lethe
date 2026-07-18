-- Strict Brain provenance and temporal forgetting.
--
-- This migration intentionally replaces functions introduced by 002/003 rather
-- than editing already-applied history. A recommendation now saves all of its
-- supplied provenance or none of it, and released premises cannot re-enter the
-- context pack indirectly through old assistant advice.

create or replace function public.recall_brain_context(
  p_query text,
  p_pinned_source_ids uuid[] default '{}',
  p_journal_limit integer default 6,
  p_advice_limit integer default 2
)
returns table (
  context_id text,
  authority text,
  item_type text,
  item_id uuid,
  title text,
  excerpt text,
  occurred_at timestamptz,
  selection_reason text,
  score double precision,
  source_revision integer
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if char_length(btrim(coalesce(p_query, ''))) not between 1 and 1000
    or cardinality(coalesce(p_pinned_source_ids, '{}'::uuid[])) > 12
    or p_journal_limit is null
    or p_journal_limit not between 0 and 20
    or p_advice_limit is null
    or p_advice_limit not between 0 and 10 then
    raise exception 'Invalid Brain recall request' using errcode = '22023';
  end if;

  return query
  with search_query as (
    select websearch_to_tsquery(
      'english'::regconfig,
      btrim(p_query)
    ) as value
  ),
  pinned_journals as (
    select
      'journal:' || owned_source.id::text as context_id,
      'raw_experience'::text as authority,
      'journal'::text as item_type,
      owned_source.id as item_id,
      owned_source.title,
      left(
        regexp_replace(btrim(owned_source.content), '[[:space:]]+', ' ', 'g'),
        2200
      ) as excerpt,
      coalesce(
        owned_source.source_date::timestamp at time zone 'UTC',
        owned_source.created_at
      ) as occurred_at,
      'pinned'::text as selection_reason,
      (
        100::double precision
        + (1::double precision / pin.position::double precision)
      ) as score,
      owned_source.content_revision as source_revision
    from unnest(coalesce(p_pinned_source_ids, '{}'::uuid[]))
      with ordinality as pin(source_id, position)
    join public.sources as owned_source
      on owned_source.id = pin.source_id
      and owned_source.user_id = v_user_id
      and owned_source.source_type = 'journal'
  ),
  relevant_journals as (
    select
      'journal:' || owned_source.id::text as context_id,
      'raw_experience'::text as authority,
      'journal'::text as item_type,
      owned_source.id as item_id,
      owned_source.title,
      left(
        replace(
          replace(
            ts_headline(
              'english'::regconfig,
              owned_source.content,
              search_query.value,
              'MaxWords=90, MinWords=30, ShortWord=3, HighlightAll=false'
            ),
            '<b>',
            ''
          ),
          '</b>',
          ''
        ),
        2200
      ) as excerpt,
      coalesce(
        owned_source.source_date::timestamp at time zone 'UTC',
        owned_source.created_at
      ) as occurred_at,
      'relevant'::text as selection_reason,
      (
        10::double precision
        + least(
          20::double precision,
          10::double precision
            * ts_rank_cd(owned_source.search_document, search_query.value)::double precision
        )
        + (
          1::double precision
          / (
            1::double precision
            + greatest(
              0,
              current_date - owned_source.source_date
            )::double precision / 30::double precision
          )
        )
      ) as score,
      owned_source.content_revision as source_revision
    from public.sources as owned_source
    cross join search_query
    where owned_source.user_id = v_user_id
      and owned_source.source_type = 'journal'
      and owned_source.search_document @@ search_query.value
    order by
      ts_rank_cd(owned_source.search_document, search_query.value) desc,
      owned_source.source_date desc,
      owned_source.id
    limit greatest(p_journal_limit * 4, 20)
  ),
  recent_journals as (
    select
      'journal:' || owned_source.id::text as context_id,
      'raw_experience'::text as authority,
      'journal'::text as item_type,
      owned_source.id as item_id,
      owned_source.title,
      left(
        regexp_replace(btrim(owned_source.content), '[[:space:]]+', ' ', 'g'),
        2200
      ) as excerpt,
      coalesce(
        owned_source.source_date::timestamp at time zone 'UTC',
        owned_source.created_at
      ) as occurred_at,
      'recent'::text as selection_reason,
      (
        1::double precision
        / (
          1::double precision
          + greatest(
            0,
            current_date - owned_source.source_date
          )::double precision / 30::double precision
        )
      ) as score,
      owned_source.content_revision as source_revision
    from public.sources as owned_source
    where owned_source.user_id = v_user_id
      and owned_source.source_type = 'journal'
    order by owned_source.source_date desc, owned_source.created_at desc, owned_source.id
    limit greatest(p_journal_limit * 3, 12)
  ),
  ranked_pins as (
    select
      pinned.*,
      row_number() over (
        partition by pinned.item_id
        order by pinned.score desc, pinned.occurred_at desc
      ) as duplicate_rank
    from pinned_journals as pinned
  ),
  selected_pins as (
    select
      ranked.context_id,
      ranked.authority,
      ranked.item_type,
      ranked.item_id,
      ranked.title,
      ranked.excerpt,
      ranked.occurred_at,
      ranked.selection_reason,
      ranked.score,
      ranked.source_revision
    from ranked_pins as ranked
    where ranked.duplicate_rank = 1
    order by ranked.score desc, ranked.occurred_at desc, ranked.item_id
    limit p_journal_limit
  ),
  -- Keep up to two newest non-pinned experiences independently of full-text
  -- rank. This prevents many lexical matches from erasing the user's current
  -- life context. Pinned entries always consume capacity first.
  selected_recent_journals as (
    select recent.*
    from recent_journals as recent
    where not exists (
      select 1
      from selected_pins as pinned
      where pinned.item_id = recent.item_id
    )
    order by recent.occurred_at desc, recent.item_id
    limit least(
      2,
      greatest(
        p_journal_limit - (select count(*)::integer from selected_pins),
        0
      )
    )
  ),
  selected_relevant_journals as (
    select relevant.*
    from relevant_journals as relevant
    where not exists (
      select 1
      from selected_pins as pinned
      where pinned.item_id = relevant.item_id
    )
      and not exists (
        select 1
        from selected_recent_journals as recent
        where recent.item_id = relevant.item_id
      )
    order by relevant.score desc, relevant.occurred_at desc, relevant.item_id
    limit greatest(
      p_journal_limit
        - (select count(*)::integer from selected_pins)
        - (select count(*)::integer from selected_recent_journals),
      0
    )
  ),
  selected_journals as (
    select * from selected_pins
    union all
    select * from selected_recent_journals
    union all
    select * from selected_relevant_journals
  ),
  relevant_advice as (
    select
      'prior_advice:' || owned_advice.id::text as context_id,
      'assistant_history'::text as authority,
      'prior_advice'::text as item_type,
      owned_advice.id as item_id,
      owned_advice.title,
      left(
        'Question: '
        || regexp_replace(btrim(owned_advice.question), '[[:space:]]+', ' ', 'g')
        || ' Advice: '
        || replace(
          replace(
            ts_headline(
              'english'::regconfig,
              owned_advice.summary || E'\n' || owned_advice.answer,
              search_query.value,
              'MaxWords=80, MinWords=25, ShortWord=3, HighlightAll=false'
            ),
            '<b>',
            ''
          ),
          '</b>',
          ''
        ),
        1800
      ) as excerpt,
      owned_advice.created_at as occurred_at,
      'relevant'::text as selection_reason,
      (
        10::double precision
        + least(
          20::double precision,
          10::double precision
            * ts_rank_cd(owned_advice.search_document, search_query.value)::double precision
        )
        + (
          1::double precision
          / (
            1::double precision
            + greatest(
              0::double precision,
              extract(epoch from (now() - owned_advice.created_at))
                / 86400::double precision
            ) / 30::double precision
          )
        )
      ) as score,
      null::integer as source_revision
    from public.recommendations as owned_advice
    cross join search_query
    where owned_advice.user_id = v_user_id
      and owned_advice.profile_variant = 'baseline'
      and owned_advice.search_document @@ search_query.value
      and not exists (
        select 1
        from public.recommendation_influences as stale_influence
        join public.memories as stale_memory
          on stale_memory.id = stale_influence.memory_id
          and stale_memory.user_id = stale_influence.user_id
        where stale_influence.recommendation_id = owned_advice.id
          and stale_influence.user_id = v_user_id
          and stale_memory.status in ('released', 'rewritten')
      )
      and not exists (
        select 1
        from public.recommendation_context_items as stale_context
        join public.memories as stale_context_memory
          on stale_context_memory.id = stale_context.memory_id
          and stale_context_memory.user_id = stale_context.user_id
        where stale_context.recommendation_id = owned_advice.id
          and stale_context.user_id = v_user_id
          and stale_context.item_type = 'pattern'
          and stale_context.used
          and stale_context_memory.status in ('released', 'rewritten')
      )
    order by
      ts_rank_cd(owned_advice.search_document, search_query.value) desc,
      owned_advice.created_at desc,
      owned_advice.id
    limit greatest(p_advice_limit * 4, 12)
  ),
  continuity_advice as (
    select
      'prior_advice:' || owned_advice.id::text as context_id,
      'assistant_history'::text as authority,
      'prior_advice'::text as item_type,
      owned_advice.id as item_id,
      owned_advice.title,
      left(
        'Question: '
        || regexp_replace(btrim(owned_advice.question), '[[:space:]]+', ' ', 'g')
        || ' Advice: '
        || regexp_replace(
          btrim(owned_advice.summary || ' ' || owned_advice.answer),
          '[[:space:]]+',
          ' ',
          'g'
        ),
        1800
      ) as excerpt,
      owned_advice.created_at as occurred_at,
      'continuity'::text as selection_reason,
      (
        1::double precision
        / (
          1::double precision
          + greatest(
            0::double precision,
            extract(epoch from (now() - owned_advice.created_at))
              / 86400::double precision
          ) / 30::double precision
        )
      ) as score,
      null::integer as source_revision
    from public.recommendations as owned_advice
    where owned_advice.user_id = v_user_id
      and owned_advice.profile_variant = 'baseline'
      and not exists (
        select 1
        from public.recommendation_influences as stale_influence
        join public.memories as stale_memory
          on stale_memory.id = stale_influence.memory_id
          and stale_memory.user_id = stale_influence.user_id
        where stale_influence.recommendation_id = owned_advice.id
          and stale_influence.user_id = v_user_id
          and stale_memory.status in ('released', 'rewritten')
      )
      and not exists (
        select 1
        from public.recommendation_context_items as stale_context
        join public.memories as stale_context_memory
          on stale_context_memory.id = stale_context.memory_id
          and stale_context_memory.user_id = stale_context.user_id
        where stale_context.recommendation_id = owned_advice.id
          and stale_context.user_id = v_user_id
          and stale_context.item_type = 'pattern'
          and stale_context.used
          and stale_context_memory.status in ('released', 'rewritten')
      )
    order by owned_advice.created_at desc, owned_advice.id
    limit greatest(p_advice_limit * 3, 6)
  ),
  -- Reserve one slot for the newest prior answer so the assistant can continue
  -- rather than accidentally contradict its immediately preceding guidance.
  selected_continuity_advice as (
    select continuity.*
    from continuity_advice as continuity
    order by continuity.occurred_at desc, continuity.item_id
    limit least(1, p_advice_limit)
  ),
  selected_relevant_advice as (
    select relevant.*
    from relevant_advice as relevant
    where not exists (
      select 1
      from selected_continuity_advice as continuity
      where continuity.item_id = relevant.item_id
    )
    order by relevant.score desc, relevant.occurred_at desc, relevant.item_id
    limit greatest(
      p_advice_limit
        - (select count(*)::integer from selected_continuity_advice),
      0
    )
  ),
  selected_continuity_fill as (
    select continuity.*
    from continuity_advice as continuity
    where not exists (
      select 1
      from selected_continuity_advice as selected_continuity
      where selected_continuity.item_id = continuity.item_id
    )
      and not exists (
        select 1
        from selected_relevant_advice as relevant
        where relevant.item_id = continuity.item_id
      )
    order by continuity.occurred_at desc, continuity.item_id
    limit greatest(
      p_advice_limit
        - (select count(*)::integer from selected_continuity_advice)
        - (select count(*)::integer from selected_relevant_advice),
      0
    )
  ),
  selected_advice as (
    select * from selected_continuity_advice
    union all
    select * from selected_relevant_advice
    union all
    select * from selected_continuity_fill
  ),
  selected_context as (
    select * from selected_journals
    union all
    select * from selected_advice
  )
  select
    selected.context_id,
    selected.authority,
    selected.item_type,
    selected.item_id,
    selected.title,
    selected.excerpt,
    selected.occurred_at,
    selected.selection_reason,
    selected.score,
    selected.source_revision
  from selected_context as selected
  order by selected.score desc, selected.occurred_at desc, selected.item_id;
end;
$$;

comment on function public.recall_brain_context(text, uuid[], integer, integer) is
  'Returns a bounded, owner-scoped context pack. Prior advice whose material pattern premise is now released or rewritten is excluded from automatic recall.';

revoke all on function public.recall_brain_context(text, uuid[], integer, integer)
from public, anon, authenticated;
grant execute on function public.recall_brain_context(text, uuid[], integer, integer)
to authenticated;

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
  v_input_position bigint;
  v_influence_count integer := 0;
  v_context_count integer := 0;
  v_seen_memory_ids uuid[] := '{}';
  v_seen_context_memory_ids uuid[] := '{}';
  v_seen_source_ids uuid[] := '{}';
  v_seen_advice_ids uuid[] := '{}';
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if p_recommendation is null
    or jsonb_typeof(p_recommendation) is distinct from 'object' then
    raise exception 'Invalid Brain recommendation object' using errcode = '22023';
  end if;

  if p_context_items is null
    or jsonb_typeof(p_context_items) is distinct from 'array'
    or jsonb_array_length(p_context_items) > 32 then
    raise exception 'Invalid Brain context array' using errcode = '22023';
  end if;

  if jsonb_typeof(p_recommendation -> 'brainEnabled') is distinct from 'boolean'
    or jsonb_typeof(p_recommendation -> 'title') is distinct from 'string'
    or jsonb_typeof(p_recommendation -> 'summary') is distinct from 'string'
    or jsonb_typeof(p_recommendation -> 'recommendation') is distinct from 'string'
    or jsonb_typeof(p_recommendation -> 'nextSteps') is distinct from 'array'
    or jsonb_typeof(p_recommendation -> 'uncertainties') is distinct from 'array'
    or jsonb_typeof(p_recommendation -> 'influences') is distinct from 'array' then
    raise exception 'Invalid Brain recommendation field types' using errcode = '22023';
  end if;

  v_brain_enabled := (p_recommendation ->> 'brainEnabled')::boolean;

  if char_length(btrim(coalesce(p_question, ''))) not between 8 and 1000
    or char_length(btrim(coalesce(p_ai_provider, ''))) not between 1 and 80
    or char_length(btrim(p_recommendation ->> 'title')) not between 1 and 240
    or char_length(btrim(p_recommendation ->> 'summary')) not between 1 and 3000
    or char_length(btrim(p_recommendation ->> 'recommendation')) not between 1 and 20000
    or jsonb_array_length(p_recommendation -> 'nextSteps') not between 2 and 4
    or jsonb_array_length(p_recommendation -> 'uncertainties') > 10
    or jsonb_array_length(p_recommendation -> 'influences') > 100 then
    raise exception 'Invalid Brain recommendation payload' using errcode = '22023';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_recommendation -> 'nextSteps') as item(value)
    where jsonb_typeof(item.value) is distinct from 'string'
      or char_length(btrim(item.value #>> '{}')) not between 1 and 2000
  )
  or exists (
    select 1
    from jsonb_array_elements(p_recommendation -> 'uncertainties') as item(value)
    where jsonb_typeof(item.value) is distinct from 'string'
      or char_length(btrim(item.value #>> '{}')) not between 1 and 2000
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
    p_recommendation -> 'uncertainties',
    btrim(p_ai_provider),
    v_brain_enabled
  )
  returning id into v_recommendation_id;

  for v_influence in
    select item.value
    from jsonb_array_elements(p_recommendation -> 'influences') as item(value)
  loop
    if jsonb_typeof(v_influence) is distinct from 'object'
      or jsonb_typeof(v_influence -> 'memoryId') is distinct from 'string'
      or jsonb_typeof(v_influence -> 'direction') is distinct from 'string'
      or jsonb_typeof(v_influence -> 'importance') is distinct from 'number'
      or jsonb_typeof(v_influence -> 'explanation') is distinct from 'string'
      or (v_influence ->> 'direction') not in ('toward', 'away', 'constraint')
      or char_length(btrim(v_influence ->> 'explanation')) not between 1 and 600 then
      raise exception 'Invalid Brain pattern influence' using errcode = '22023';
    end if;

    if not v_brain_enabled then
      raise exception 'Brain-off answers cannot use pattern influences'
        using errcode = '22023';
    end if;

    begin
      v_memory_id := (v_influence ->> 'memoryId')::uuid;
      v_importance := (v_influence ->> 'importance')::numeric;
    exception
      when invalid_text_representation or numeric_value_out_of_range then
        raise exception 'Invalid Brain pattern influence values'
          using errcode = '22023';
    end;

    if v_importance < 0
      or v_importance > 1
      or v_memory_id = any(v_seen_memory_ids) then
      raise exception 'Invalid or duplicate Brain pattern influence'
        using errcode = '22023';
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

    if not found then
      raise exception 'Brain pattern influence is not an available owned pattern'
        using errcode = '22023';
    end if;

    v_seen_memory_ids := array_append(v_seen_memory_ids, v_memory_id);
    v_influence_count := v_influence_count + 1;
  end loop;

  if v_influence_count <> jsonb_array_length(p_recommendation -> 'influences') then
    raise exception 'Brain pattern influence count mismatch' using errcode = '22023';
  end if;

  for v_context, v_input_position in
    select item.value, item.position
    from jsonb_array_elements(p_context_items)
      with ordinality as item(value, position)
    order by item.position
  loop
    if jsonb_typeof(v_context) is distinct from 'object'
      or jsonb_typeof(coalesce(v_context -> 'itemType', v_context -> 'item_type'))
        is distinct from 'string'
      or jsonb_typeof(coalesce(v_context -> 'itemId', v_context -> 'item_id'))
        is distinct from 'string'
      or jsonb_typeof(
        coalesce(v_context -> 'selectionReason', v_context -> 'selection_reason')
      ) is distinct from 'string'
      or jsonb_typeof(v_context -> 'title') is distinct from 'string'
      or jsonb_typeof(v_context -> 'excerpt') is distinct from 'string'
      or jsonb_typeof(v_context -> 'score') is distinct from 'number'
      or jsonb_typeof(v_context -> 'used') is distinct from 'boolean' then
      raise exception 'Invalid Brain context item field types'
        using errcode = '22023';
    end if;

    v_item_type := coalesce(v_context ->> 'itemType', v_context ->> 'item_type');
    v_selection_reason := coalesce(
      v_context ->> 'selectionReason',
      v_context ->> 'selection_reason'
    );
    v_snapshot_title := btrim(v_context ->> 'title');
    v_snapshot_excerpt := btrim(v_context ->> 'excerpt');
    v_used := (v_context ->> 'used')::boolean;

    if v_item_type not in ('journal', 'pattern', 'prior_advice')
      or v_selection_reason not in ('pinned', 'recent', 'relevant', 'approved', 'continuity')
      or char_length(v_snapshot_title) not between 1 and 600
      or char_length(v_snapshot_excerpt) not between 1 and 6000 then
      raise exception 'Invalid Brain context item' using errcode = '22023';
    end if;

    if not v_brain_enabled
      and (v_item_type <> 'journal' or v_selection_reason <> 'pinned') then
      raise exception 'Brain-off answers may persist only pinned journal context'
        using errcode = '22023';
    end if;

    if coalesce(v_context -> 'occurredAt', v_context -> 'occurred_at') is not null
      and jsonb_typeof(
        coalesce(v_context -> 'occurredAt', v_context -> 'occurred_at')
      ) not in ('string', 'null') then
      raise exception 'Invalid Brain context occurrence date type'
        using errcode = '22023';
    end if;

    if v_used then
      if jsonb_typeof(v_context -> 'effect') is distinct from 'string'
        or jsonb_typeof(v_context -> 'importance') is distinct from 'number'
        or jsonb_typeof(v_context -> 'explanation') is distinct from 'string' then
        raise exception 'Used Brain context requires material-use metadata'
          using errcode = '22023';
      end if;
    elsif coalesce(v_context -> 'effect', 'null'::jsonb) <> 'null'::jsonb
      or coalesce(v_context -> 'importance', 'null'::jsonb) <> 'null'::jsonb
      or coalesce(v_context -> 'explanation', 'null'::jsonb) <> 'null'::jsonb then
      raise exception 'Unused Brain context cannot carry material-use metadata'
        using errcode = '22023';
    end if;

    begin
      v_item_id := coalesce(v_context ->> 'itemId', v_context ->> 'item_id')::uuid;
      v_score := (v_context ->> 'score')::double precision;
      v_occurred_at := nullif(
        btrim(coalesce(v_context ->> 'occurredAt', v_context ->> 'occurred_at', '')),
        ''
      )::timestamptz;

      if v_used then
        v_context_importance := (v_context ->> 'importance')::numeric;
        v_effect := btrim(v_context ->> 'effect');
        v_explanation := btrim(v_context ->> 'explanation');
      else
        v_context_importance := null;
        v_effect := null;
        v_explanation := null;
      end if;
    exception
      when invalid_text_representation
        or numeric_value_out_of_range
        or datetime_field_overflow then
        raise exception 'Invalid Brain context item values'
          using errcode = '22023';
    end;

    if v_score < 0 or v_score > 1000 then
      raise exception 'Invalid Brain context score' using errcode = '22023';
    end if;

    if v_used and (
      v_effect not in ('supports', 'cautions', 'background')
      or v_context_importance < 0
      or v_context_importance > 1
      or char_length(v_explanation) not between 1 and 600
    ) then
      raise exception 'Invalid Brain material-use metadata'
        using errcode = '22023';
    end if;

    v_source_revision := null;
    v_target_occurred_at := null;

    if v_item_type = 'journal' then
      if v_selection_reason not in ('pinned', 'recent', 'relevant')
        or jsonb_typeof(
          coalesce(v_context -> 'sourceRevision', v_context -> 'source_revision')
        ) is distinct from 'number'
        or v_item_id = any(v_seen_source_ids) then
        raise exception 'Invalid or duplicate Brain journal context'
          using errcode = '22023';
      end if;

      begin
        v_source_revision := coalesce(
          v_context ->> 'sourceRevision',
          v_context ->> 'source_revision'
        )::integer;
      exception
        when invalid_text_representation or numeric_value_out_of_range then
          raise exception 'Invalid Brain journal revision'
            using errcode = '22023';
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
        and v_source_revision = owned_source.content_revision;

      if not found then
        raise exception 'Brain journal context is not an available owned revision'
          using errcode = '22023';
      end if;
    elsif v_item_type = 'pattern' then
      if v_selection_reason <> 'approved'
        or coalesce(
          v_context -> 'sourceRevision',
          v_context -> 'source_revision',
          'null'::jsonb
        ) <> 'null'::jsonb
        or v_item_id = any(v_seen_context_memory_ids) then
        raise exception 'Invalid or duplicate Brain pattern context'
          using errcode = '22023';
      end if;

      select coalesce(
        owned_memory.last_confirmed_at::timestamp at time zone 'UTC',
        owned_memory.first_seen_at::timestamp at time zone 'UTC',
        owned_memory.created_at
      )
      into v_target_occurred_at
      from public.memories as owned_memory
      where owned_memory.id = v_item_id
        and owned_memory.user_id = v_user_id
        and owned_memory.status in ('active', 'contextualized');

      if not found then
        raise exception 'Brain pattern context is not an owned pattern'
          using errcode = '22023';
      end if;
    else
      if v_selection_reason not in ('relevant', 'continuity')
        or coalesce(
          v_context -> 'sourceRevision',
          v_context -> 'source_revision',
          'null'::jsonb
        ) <> 'null'::jsonb
        or v_item_id = any(v_seen_advice_ids)
        or v_item_id = v_recommendation_id then
        raise exception 'Invalid or duplicate Brain prior-advice context'
          using errcode = '22023';
      end if;

      select owned_advice.created_at
      into v_target_occurred_at
      from public.recommendations as owned_advice
      where owned_advice.id = v_item_id
        and owned_advice.user_id = v_user_id
        and owned_advice.profile_variant = 'baseline'
        and not exists (
          select 1
          from public.recommendation_influences as stale_influence
          join public.memories as stale_memory
            on stale_memory.id = stale_influence.memory_id
            and stale_memory.user_id = stale_influence.user_id
          where stale_influence.recommendation_id = owned_advice.id
            and stale_influence.user_id = v_user_id
            and stale_memory.status in ('released', 'rewritten')
        )
        and not exists (
          select 1
          from public.recommendation_context_items as stale_context
          join public.memories as stale_context_memory
            on stale_context_memory.id = stale_context.memory_id
            and stale_context_memory.user_id = stale_context.user_id
          where stale_context.recommendation_id = owned_advice.id
            and stale_context.user_id = v_user_id
            and stale_context.item_type = 'pattern'
            and stale_context.used
            and stale_context_memory.status in ('released', 'rewritten')
        );

      if not found then
        raise exception 'Brain prior-advice context is not owned baseline advice'
          using errcode = '22023';
      end if;
    end if;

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
      v_input_position::integer,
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

    v_context_count := v_context_count + 1;
  end loop;

  if v_context_count <> jsonb_array_length(p_context_items) then
    raise exception 'Brain context item count mismatch' using errcode = '22023';
  end if;

  if exists (
    select 1
    from public.recommendation_influences as saved_influence
    left join public.recommendation_context_items as saved_context
      on saved_context.recommendation_id = saved_influence.recommendation_id
      and saved_context.user_id = saved_influence.user_id
      and saved_context.memory_id = saved_influence.memory_id
      and saved_context.item_type = 'pattern'
      and saved_context.used
    where saved_influence.recommendation_id = v_recommendation_id
      and saved_influence.user_id = v_user_id
      and (
        saved_context.id is null
        or saved_context.importance is distinct from saved_influence.importance
        or btrim(saved_context.explanation)
          is distinct from btrim(saved_influence.explanation)
        or saved_context.effect is distinct from case
          when saved_influence.direction = 'toward' then 'supports'
          else 'cautions'
        end
      )
  ) then
    raise exception 'Brain pattern influence and context receipt disagree'
      using errcode = '22023';
  end if;

  if exists (
    select 1
    from public.recommendation_context_items as saved_context
    left join public.recommendation_influences as saved_influence
      on saved_influence.recommendation_id = saved_context.recommendation_id
      and saved_influence.user_id = saved_context.user_id
      and saved_influence.memory_id = saved_context.memory_id
    where saved_context.recommendation_id = v_recommendation_id
      and saved_context.user_id = v_user_id
      and saved_context.item_type = 'pattern'
      and saved_context.used
      and saved_influence.id is null
  ) then
    raise exception 'Used Brain pattern context lacks a canonical influence'
      using errcode = '22023';
  end if;

  return v_recommendation_id;
end;
$$;

comment on function public.record_brain_recommendation(text, jsonb, jsonb, text) is
  'Atomically persists a normal answer only when every supplied influence and context item is owner-valid, complete, and internally consistent.';

revoke all on function public.record_brain_recommendation(text, jsonb, jsonb, text)
from public, anon, authenticated;
grant execute on function public.record_brain_recommendation(text, jsonb, jsonb, text)
to authenticated;
