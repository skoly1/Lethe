alter table public.sources
  add column if not exists content text,
  add column if not exists reflection jsonb,
  add column if not exists content_revision integer not null default 1,
  add column if not exists reflected_revision integer,
  add column if not exists updated_at timestamptz not null default now();

alter table public.sources
  drop constraint if exists sources_journal_content_check,
  drop constraint if exists sources_reflection_check,
  drop constraint if exists sources_revision_check;

alter table public.sources
  add constraint sources_journal_content_check
    check (
      source_type <> 'journal'
      or (
        source_date is not null
        and content is not null
        and char_length(btrim(content)) between 1 and 50000
      )
    ),
  add constraint sources_reflection_check
    check (reflection is null or jsonb_typeof(reflection) = 'object'),
  add constraint sources_revision_check
    check (
      content_revision >= 1
      and (
        (reflection is null and reflected_revision is null)
        or (
          reflection is not null
          and reflected_revision is not null
          and reflected_revision between 1 and content_revision
        )
      )
    );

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

drop trigger if exists sources_prepare_journal_update on public.sources;
create trigger sources_prepare_journal_update
before update on public.sources
for each row execute function public.prepare_journal_source_update();

drop trigger if exists sources_set_updated_at on public.sources;
create trigger sources_set_updated_at
before update on public.sources
for each row execute function public.set_updated_at();

create index if not exists journal_sources_user_date_idx
  on public.sources(user_id, source_date desc, created_at desc)
  where source_type = 'journal';

create or replace function public.attach_memory_batch(
  p_source_id uuid,
  p_source_revision integer,
  p_memories jsonb
)
returns uuid[]
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_source public.sources%rowtype;
  v_memory_ids uuid[] := '{}';
  v_existing_ids uuid[] := '{}';
  v_memory jsonb;
  v_memory_id uuid;
  v_evidence jsonb;
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if p_source_revision is null
    or p_source_revision < 1
    or jsonb_typeof(p_memories) <> 'array'
    or jsonb_array_length(p_memories) <> 1 then
    raise exception 'Invalid journal memory payload' using errcode = '22023';
  end if;

  select *
  into v_source
  from public.sources
  where id = p_source_id
    and user_id = v_user_id
    and source_type = 'journal'
  for update;

  if not found then
    return null;
  end if;

  if v_source.content_revision <> p_source_revision
    or v_source.reflected_revision is distinct from p_source_revision then
    raise exception 'Journal reflection is stale' using errcode = '40001';
  end if;

  if jsonb_typeof(v_source.reflection -> 'memoryCandidate') <> 'object'
    or (v_source.reflection -> 'memoryCandidate') is distinct from (p_memories -> 0) then
    raise exception 'Journal memory does not match the approved candidate'
      using errcode = '22023';
  end if;

  select coalesce(array_agg(distinct owned_evidence.memory_id), '{}')
  into v_existing_ids
  from public.memory_evidence as owned_evidence
  where owned_evidence.user_id = v_user_id
    and owned_evidence.source_id = p_source_id;

  -- Retrying approval for the same journal revision is idempotent.
  if cardinality(v_existing_ids) > 0 then
    return v_existing_ids;
  end if;

  for v_memory in
    select value from jsonb_array_elements(p_memories)
  loop
    if jsonb_typeof(v_memory) <> 'object'
      or length(coalesce(v_memory ->> 'claim', '')) not between 1 and 600
      or length(coalesce(v_memory ->> 'detail', '')) > 2000
      or length(coalesce(v_memory ->> 'context', '')) > 2000
      or jsonb_typeof(coalesce(v_memory -> 'evidence', '[]'::jsonb)) <> 'array'
      or jsonb_array_length(coalesce(v_memory -> 'evidence', '[]'::jsonb)) < 1
      or jsonb_array_length(coalesce(v_memory -> 'evidence', '[]'::jsonb)) > 10 then
      raise exception 'Invalid memory in journal payload' using errcode = '22023';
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
        or length(coalesce(v_evidence ->> 'excerpt', '')) not between 1 and 1500
        or position((v_evidence ->> 'excerpt') in v_source.content) = 0 then
        raise exception 'Invalid evidence in journal payload' using errcode = '22023';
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
        p_source_id,
        v_evidence ->> 'excerpt',
        coalesce(
          nullif(v_evidence ->> 'observedAt', '')::date,
          v_source.source_date
        ),
        coalesce(nullif(v_evidence ->> 'relationship', ''), 'supports')
      );
    end loop;
  end loop;

  return v_memory_ids;
end;
$$;

revoke all on function public.attach_memory_batch(uuid, integer, jsonb)
from public, anon, authenticated;
grant execute on function public.attach_memory_batch(uuid, integer, jsonb)
to authenticated;
