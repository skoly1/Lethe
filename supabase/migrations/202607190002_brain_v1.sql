-- Lethe Brain v1 keeps canonical journal entries, approved patterns, and prior
-- advice separate. Search columns are derived indexes and can be rebuilt from
-- those canonical records; they are never a second source of truth.

alter table public.sources
  add column if not exists search_document tsvector
  generated always as (
    setweight(
      to_tsvector('english'::regconfig, coalesce(title, '')),
      'A'
    )
    || setweight(
      to_tsvector('english'::regconfig, coalesce(content, '')),
      'B'
    )
  ) stored;

alter table public.memories
  add column if not exists search_document tsvector
  generated always as (
    setweight(
      to_tsvector('english'::regconfig, coalesce(claim, '')),
      'A'
    )
    || setweight(
      to_tsvector('english'::regconfig, coalesce(detail, '')),
      'B'
    )
    || setweight(
      to_tsvector('english'::regconfig, coalesce(context, '')),
      'C'
    )
  ) stored;

alter table public.recommendations
  add column if not exists search_document tsvector
  generated always as (
    setweight(
      to_tsvector('english'::regconfig, coalesce(question, '')),
      'A'
    )
    || setweight(
      to_tsvector('english'::regconfig, coalesce(title, '')),
      'A'
    )
    || setweight(
      to_tsvector('english'::regconfig, coalesce(summary, '')),
      'B'
    )
    || setweight(
      to_tsvector('english'::regconfig, coalesce(answer, '')),
      'C'
    )
  ) stored,
  add column if not exists ai_provider text not null default 'legacy';

alter table public.recommendations
  drop constraint if exists recommendations_ai_provider_check;

alter table public.recommendations
  add constraint recommendations_ai_provider_check
  check (char_length(btrim(ai_provider)) between 1 and 80);

comment on column public.sources.search_document is
  'Rebuildable English full-text index over canonical journal title and content.';
comment on column public.memories.search_document is
  'Rebuildable English full-text index over an approved memory claim and context.';
comment on column public.recommendations.search_document is
  'Rebuildable English full-text index over a persisted recommendation.';
comment on column public.recommendations.ai_provider is
  'Provider route that generated this recommendation; legacy marks pre-Brain rows.';

create index if not exists journal_sources_search_idx
  on public.sources using gin (search_document)
  where source_type = 'journal';

create index if not exists usable_memories_search_idx
  on public.memories using gin (search_document)
  where status in ('active', 'contextualized');

-- profile_variant = baseline is the normal Brain advice path. The existing
-- mnemosyne and lethe variants remain reserved for counterfactual crossings.
create index if not exists baseline_recommendations_search_idx
  on public.recommendations using gin (search_document)
  where profile_variant = 'baseline';

create table if not exists public.recommendation_context_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  recommendation_id uuid not null,
  position smallint not null check (position between 1 and 64),
  item_type text not null check (item_type in ('journal', 'prior_advice')),
  source_id uuid,
  prior_recommendation_id uuid,
  snapshot_title text not null
    check (char_length(btrim(snapshot_title)) between 1 and 240),
  snapshot_excerpt text not null
    check (char_length(btrim(snapshot_excerpt)) between 1 and 6000),
  occurred_at timestamptz not null,
  selection_reason text not null
    check (selection_reason in ('pinned', 'recent', 'relevant', 'continuity')),
  score double precision not null check (score >= 0 and score <= 1000),
  source_revision integer,
  created_at timestamptz not null default now(),
  unique (recommendation_id, position),
  foreign key (recommendation_id, user_id)
    references public.recommendations(id, user_id) on delete cascade,
  foreign key (source_id, user_id)
    references public.sources(id, user_id) on delete cascade,
  foreign key (prior_recommendation_id, user_id)
    references public.recommendations(id, user_id)
    on delete cascade,
  check (
    (
      item_type = 'journal'
      and source_id is not null
      and prior_recommendation_id is null
      and source_revision is not null
      and source_revision >= 1
    )
    or
    (
      item_type = 'prior_advice'
      and source_id is null
      and prior_recommendation_id is not null
      and source_revision is null
    )
  )
);

comment on table public.recommendation_context_items is
  'Receipt of the journal and prior-advice excerpts supplied to one normal Brain answer. Deleting a referenced journal or prior answer also deletes its duplicated snapshot excerpt.';

create index if not exists recommendation_context_owner_idx
  on public.recommendation_context_items(recommendation_id, user_id);
create index if not exists recommendation_context_source_owner_idx
  on public.recommendation_context_items(source_id, user_id)
  where source_id is not null;
create index if not exists recommendation_context_prior_owner_idx
  on public.recommendation_context_items(prior_recommendation_id, user_id)
  where prior_recommendation_id is not null;
create index if not exists recommendation_context_user_date_idx
  on public.recommendation_context_items(user_id, created_at desc);

alter table public.recommendation_context_items enable row level security;

create policy "recommendation_context_select_own"
on public.recommendation_context_items
for select to authenticated
using ((select auth.uid()) = user_id);

-- New receipts must reference a live owned target. Composite foreign keys stop
-- cross-user provenance, and cascading deletion honors explicit forgetting.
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
      item_type = 'prior_advice'
      and source_id is null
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

revoke all on table public.recommendation_context_items
from anon, authenticated;
grant select, insert on table public.recommendation_context_items
to authenticated;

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
  'Returns a bounded, owner-scoped context pack: pinned/relevant/recent journals plus relevant/recent normal advice. Approved patterns are loaded separately by the application.';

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
  v_importance numeric;
  v_position integer := 0;
  v_seen_memory_ids uuid[] := '{}';
  v_seen_source_ids uuid[] := '{}';
  v_seen_advice_ids uuid[] := '{}';
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if char_length(btrim(coalesce(p_question, ''))) not between 8 and 1000
    or jsonb_typeof(p_recommendation) <> 'object'
    or jsonb_typeof(p_context_items) <> 'array'
    or jsonb_array_length(p_context_items) > 32
    or char_length(btrim(coalesce(p_ai_provider, ''))) not between 1 and 80
    or char_length(btrim(coalesce(p_recommendation ->> 'title', ''))) not between 1 and 240
    or char_length(btrim(coalesce(p_recommendation ->> 'summary', ''))) not between 1 and 3000
    or char_length(btrim(coalesce(p_recommendation ->> 'recommendation', ''))) not between 1 and 20000
    or jsonb_typeof(coalesce(p_recommendation -> 'nextSteps', '[]'::jsonb)) <> 'array'
    or jsonb_array_length(coalesce(p_recommendation -> 'nextSteps', '[]'::jsonb)) > 10
    or jsonb_typeof(coalesce(p_recommendation -> 'uncertainties', '[]'::jsonb)) <> 'array'
    or jsonb_array_length(coalesce(p_recommendation -> 'uncertainties', '[]'::jsonb)) > 10
    or jsonb_typeof(coalesce(p_recommendation -> 'influences', '[]'::jsonb)) <> 'array'
    or jsonb_array_length(coalesce(p_recommendation -> 'influences', '[]'::jsonb)) > 100 then
    raise exception 'Invalid Brain recommendation payload' using errcode = '22023';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(coalesce(p_recommendation -> 'nextSteps', '[]'::jsonb)) as item(value)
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
    ai_provider
  )
  values (
    v_user_id,
    btrim(p_question),
    'baseline',
    btrim(p_recommendation ->> 'title'),
    btrim(p_recommendation ->> 'recommendation'),
    btrim(p_recommendation ->> 'summary'),
    coalesce(p_recommendation -> 'nextSteps', '[]'::jsonb),
    coalesce(p_recommendation -> 'uncertainties', '[]'::jsonb),
    btrim(p_ai_provider)
  )
  returning id into v_recommendation_id;

  -- Memory influences are accepted only when they reference a currently usable,
  -- owned pattern. Invalid model-provided influence entries are ignored.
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

  -- Context JSON may use the RPC's snake_case keys or the application's
  -- camelCase equivalents. The referenced row supplies authoritative ownership,
  -- title, date, and current revision; the excerpt remains an immutable snapshot
  -- of exactly what was sent to the model.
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

    if v_item_type not in ('journal', 'prior_advice')
      or v_selection_reason not in ('pinned', 'recent', 'relevant', 'continuity') then
      continue;
    end if;

    begin
      v_item_id := coalesce(
        v_context ->> 'item_id',
        v_context ->> 'itemId'
      )::uuid;
      v_score := coalesce(v_context ->> 'score', '0')::double precision;
    exception
      when invalid_text_representation or numeric_value_out_of_range then
        continue;
    end;

    if v_score < 0 or v_score > 1000 then
      continue;
    end if;

    v_snapshot_excerpt := btrim(coalesce(v_context ->> 'excerpt', ''));
    if char_length(v_snapshot_excerpt) not between 1 and 6000 then
      continue;
    end if;

    if v_item_type = 'journal' then
      if v_item_id = any(v_seen_source_ids) then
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

      select
        owned_source.title,
        coalesce(
          owned_source.source_date::timestamp at time zone 'UTC',
          owned_source.created_at
        )
      into v_snapshot_title, v_occurred_at
      from public.sources as owned_source
      where owned_source.id = v_item_id
        and owned_source.user_id = v_user_id
        and owned_source.source_type = 'journal'
        and v_source_revision between 1 and owned_source.content_revision;

      if not found then
        continue;
      end if;

      v_position := v_position + 1;
      insert into public.recommendation_context_items (
        user_id,
        recommendation_id,
        position,
        item_type,
        source_id,
        snapshot_title,
        snapshot_excerpt,
        occurred_at,
        selection_reason,
        score,
        source_revision
      )
      values (
        v_user_id,
        v_recommendation_id,
        v_position,
        'journal',
        v_item_id,
        v_snapshot_title,
        v_snapshot_excerpt,
        v_occurred_at,
        v_selection_reason,
        v_score,
        v_source_revision
      );

      v_seen_source_ids := array_append(v_seen_source_ids, v_item_id);
    else
      if v_item_id = any(v_seen_advice_ids)
        or v_item_id = v_recommendation_id then
        continue;
      end if;

      select
        owned_advice.title,
        owned_advice.created_at
      into v_snapshot_title, v_occurred_at
      from public.recommendations as owned_advice
      where owned_advice.id = v_item_id
        and owned_advice.user_id = v_user_id
        and owned_advice.profile_variant = 'baseline';

      if not found then
        continue;
      end if;

      v_position := v_position + 1;
      insert into public.recommendation_context_items (
        user_id,
        recommendation_id,
        position,
        item_type,
        prior_recommendation_id,
        snapshot_title,
        snapshot_excerpt,
        occurred_at,
        selection_reason,
        score
      )
      values (
        v_user_id,
        v_recommendation_id,
        v_position,
        'prior_advice',
        v_item_id,
        v_snapshot_title,
        v_snapshot_excerpt,
        v_occurred_at,
        v_selection_reason,
        v_score
      );

      v_seen_advice_ids := array_append(v_seen_advice_ids, v_item_id);
    end if;
  end loop;

  return v_recommendation_id;
end;
$$;

comment on function public.record_brain_recommendation(text, jsonb, jsonb, text) is
  'Atomically persists one normal Brain answer, valid owned usable-memory influences, and a provenance snapshot for every valid recalled context item.';

revoke all on function public.record_brain_recommendation(text, jsonb, jsonb, text)
from public, anon, authenticated;
grant execute on function public.record_brain_recommendation(text, jsonb, jsonb, text)
to authenticated;
