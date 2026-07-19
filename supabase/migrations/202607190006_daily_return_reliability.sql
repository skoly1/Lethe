-- Daily return ritual and reliability hardening.
--
-- A carry is an explicitly approved, AI-suggested next step. It remains
-- separate from raw journal evidence until the user writes what happened.

alter table public.sources
  add column if not exists client_request_id uuid,
  add column if not exists reflection_request_id uuid,
  add column if not exists reflection_started_at timestamptz;

alter table public.sources
  drop constraint if exists sources_reflection_claim_check;

alter table public.sources
  add constraint sources_reflection_claim_check
    check (
      (reflection_request_id is null and reflection_started_at is null)
      or (reflection_request_id is not null and reflection_started_at is not null)
    );

create unique index if not exists sources_user_client_request_idx
  on public.sources(user_id, client_request_id)
  where client_request_id is not null;

alter table public.recommendations
  add column if not exists client_request_id uuid,
  add column if not exists persona_version text,
  add column if not exists ai_model text;

alter table public.recommendations
  drop constraint if exists recommendations_persona_version_check,
  drop constraint if exists recommendations_ai_model_check;

alter table public.recommendations
  add constraint recommendations_persona_version_check
    check (
      persona_version is null
      or char_length(btrim(persona_version)) between 1 and 120
    ),
  add constraint recommendations_ai_model_check
    check (
      ai_model is null
      or char_length(btrim(ai_model)) between 1 and 120
    );

create unique index if not exists recommendations_user_client_request_idx
  on public.recommendations(user_id, client_request_id)
  where client_request_id is not null;

create table if not exists public.journal_carries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  source_id uuid not null,
  source_revision integer not null check (source_revision >= 1),
  step_text text not null check (char_length(btrim(step_text)) between 1 and 500),
  persona_version text not null
    check (char_length(btrim(persona_version)) between 1 and 120),
  due_on date not null,
  status text not null default 'open'
    check (status in ('open', 'answered', 'not_tried', 'released')),
  response_source_id uuid,
  resolution_request_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  resolved_at timestamptz,
  unique (id, user_id),
  unique (user_id, source_id, source_revision),
  foreign key (source_id, user_id)
    references public.sources(id, user_id) on delete cascade,
  foreign key (response_source_id, user_id)
    references public.sources(id, user_id) on delete cascade,
  check (response_source_id is null or response_source_id <> source_id),
  check (
    (
      status = 'open'
      and resolved_at is null
      and response_source_id is null
      and resolution_request_id is null
    )
    or (
      status = 'answered'
      and resolved_at is not null
      and response_source_id is not null
      and resolution_request_id is not null
    )
    or (
      status = 'not_tried'
      and resolved_at is not null
      and response_source_id is null
      and resolution_request_id is not null
    )
    or (
      status = 'released'
      and resolved_at is not null
      and response_source_id is null
    )
  )
);

create unique index if not exists journal_carries_one_open_per_user_idx
  on public.journal_carries(user_id)
  where status = 'open';

create unique index if not exists journal_carries_resolution_request_idx
  on public.journal_carries(user_id, resolution_request_id)
  where resolution_request_id is not null;

create index if not exists journal_carries_user_due_idx
  on public.journal_carries(user_id, due_on desc, created_at desc);

drop trigger if exists journal_carries_set_updated_at on public.journal_carries;
create trigger journal_carries_set_updated_at
before update on public.journal_carries
for each row execute function public.set_updated_at();

alter table public.journal_carries enable row level security;

drop policy if exists "journal_carries_own_rows" on public.journal_carries;
create policy "journal_carries_own_rows" on public.journal_carries
  for select to authenticated
  using ((select auth.uid()) = user_id);

revoke all on public.journal_carries from public, anon, authenticated;
grant select on public.journal_carries to authenticated;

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
      new.reflection_request_id := null;
      new.reflection_started_at := null;
    else
      new.content_revision := old.content_revision;
    end if;
  end if;

  return new;
end;
$$;

revoke execute on function public.prepare_journal_source_update()
from public, anon, authenticated;

create or replace function public.create_journal_entry(
  p_content text,
  p_source_date date,
  p_title text,
  p_client_request_id uuid
)
returns setof public.sources
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_existing public.sources%rowtype;
  v_created public.sources%rowtype;
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if p_client_request_id is null
    or p_source_date is null
    or char_length(btrim(coalesce(p_title, ''))) not between 1 and 160
    or char_length(btrim(coalesce(p_content, ''))) not between 1 and 50000 then
    raise exception 'Invalid journal payload' using errcode = '22023';
  end if;

  -- Serialize replays before checking for an existing row. The unique index is
  -- still the final guard, but this avoids a concurrent retry surfacing as an
  -- accidental conflict after the first request committed successfully.
  perform pg_advisory_xact_lock(
    hashtextextended(v_user_id::text || ':' || p_client_request_id::text, 0)
  );

  select *
  into v_existing
  from public.sources
  where user_id = v_user_id
    and client_request_id = p_client_request_id;

  if found then
    if v_existing.source_type <> 'journal'
      or v_existing.source_date is distinct from p_source_date
      or v_existing.title is distinct from p_title
      or v_existing.content is distinct from p_content then
      raise exception 'Journal request conflicts with an earlier save'
        using errcode = '23505';
    end if;

    return next v_existing;
    return;
  end if;

  begin
    insert into public.sources (
      user_id,
      title,
      source_type,
      source_date,
      content,
      metadata,
      content_revision,
      reflected_revision,
      reflection,
      reflection_context,
      client_request_id
    )
    values (
      v_user_id,
      p_title,
      'journal',
      p_source_date,
      p_content,
      '{}'::jsonb,
      1,
      null,
      null,
      null,
      p_client_request_id
    )
    returning * into v_created;
  exception when unique_violation then
    -- The advisory lock handles normal HTTP retry races. Keep a canonical-row
    -- recovery path as a final guard if a competing writer bypassed the RPC.
    select *
    into v_existing
    from public.sources
    where user_id = v_user_id
      and client_request_id = p_client_request_id;

    if not found then
      raise;
    end if;

    if v_existing.source_type <> 'journal'
      or v_existing.source_date is distinct from p_source_date
      or v_existing.title is distinct from p_title
      or v_existing.content is distinct from p_content then
      raise exception 'Journal request conflicts with an earlier save'
        using errcode = '23505';
    end if;

    v_created := v_existing;
  end;

  return next v_created;
end;
$$;

revoke all on function public.create_journal_entry(text, date, text, uuid)
from public, anon, authenticated;
grant execute on function public.create_journal_entry(text, date, text, uuid)
to authenticated;

create or replace function public.create_journal_carry(
  p_source_id uuid,
  p_source_revision integer,
  p_due_on date
)
returns setof public.journal_carries
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_source public.sources%rowtype;
  v_existing public.journal_carries%rowtype;
  v_created public.journal_carries%rowtype;
  v_step text;
  v_persona_version text;
  v_has_existing boolean := false;
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if p_source_id is null
    or p_source_revision is null
    or p_source_revision < 1
    or p_due_on is null
    or p_due_on < current_date - 1
    or p_due_on > current_date + 7 then
    raise exception 'Invalid carry request' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_user_id::text, 0));

  select *
  into v_source
  from public.sources
  where id = p_source_id
    and user_id = v_user_id
    and source_type = 'journal'
  for update;

  if not found then
    return;
  end if;

  if v_source.content_revision <> p_source_revision
    or v_source.reflected_revision is distinct from p_source_revision
    or jsonb_typeof(v_source.reflection) is distinct from 'object'
    or jsonb_typeof(v_source.reflection_context) is distinct from 'object' then
    raise exception 'Journal reflection is stale' using errcode = '40001';
  end if;

  v_step := btrim(v_source.reflection ->> 'nextStep');
  v_persona_version := coalesce(
    nullif(btrim(v_source.reflection_context ->> 'personaVersion'), ''),
    ''
  );

  if char_length(v_step) not between 1 and 500
    or char_length(v_persona_version) not between 1 and 120 then
    raise exception 'Journal reflection has no carryable next step'
      using errcode = '22023';
  end if;

  select *
  into v_existing
  from public.journal_carries
  where user_id = v_user_id
    and source_id = p_source_id
    and source_revision = p_source_revision
  for update;

  v_has_existing := found;

  if v_has_existing and v_existing.status in ('answered', 'not_tried') then
    return next v_existing;
    return;
  end if;

  update public.journal_carries
  set
    status = 'released',
    resolved_at = now(),
    resolution_request_id = null
  where user_id = v_user_id
    and status = 'open'
    and id is distinct from v_existing.id;

  if v_has_existing then
    update public.journal_carries
    set
      step_text = v_step,
      persona_version = v_persona_version,
      due_on = p_due_on,
      status = 'open',
      response_source_id = null,
      resolution_request_id = null,
      resolved_at = null
    where id = v_existing.id
      and user_id = v_user_id
    returning * into v_created;
  else
    insert into public.journal_carries (
      user_id,
      source_id,
      source_revision,
      step_text,
      persona_version,
      due_on
    )
    values (
      v_user_id,
      p_source_id,
      p_source_revision,
      v_step,
      v_persona_version,
      p_due_on
    )
    returning * into v_created;
  end if;

  return next v_created;
end;
$$;

revoke all on function public.create_journal_carry(uuid, integer, date)
from public, anon, authenticated;
grant execute on function public.create_journal_carry(uuid, integer, date)
to authenticated;

create or replace function public.resolve_journal_carry(
  p_carry_id uuid,
  p_action text,
  p_response text,
  p_source_date date,
  p_client_request_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_carry public.journal_carries%rowtype;
  v_conflicting_carry_id uuid;
  v_existing_source public.sources%rowtype;
  v_created_source public.sources%rowtype;
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if p_carry_id is null
    or p_client_request_id is null
    or p_action not in ('answered', 'not_tried', 'released')
    or (p_action = 'answered' and (
      p_source_date is null
      or char_length(btrim(coalesce(p_response, ''))) not between 1 and 50000
    ))
    or (p_action <> 'answered' and (
      p_response is not null
      or p_source_date is not null
    )) then
    raise exception 'Invalid carry resolution' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(
    hashtextextended(v_user_id::text || ':' || p_client_request_id::text, 0)
  );

  select id
  into v_conflicting_carry_id
  from public.journal_carries
  where user_id = v_user_id
    and resolution_request_id = p_client_request_id
    and id <> p_carry_id;

  if found then
    raise exception 'Carry request conflicts with an earlier resolution'
      using errcode = '23505';
  end if;

  select *
  into v_carry
  from public.journal_carries
  where id = p_carry_id
    and user_id = v_user_id
  for update;

  if not found then
    return null;
  end if;

  if v_carry.resolution_request_id = p_client_request_id then
    if v_carry.response_source_id is not null then
      select * into v_existing_source
      from public.sources
      where id = v_carry.response_source_id
        and user_id = v_user_id;
    end if;

    if v_carry.status is distinct from p_action
      or (
        p_action = 'answered'
        and (
          v_existing_source.id is null
          or v_existing_source.metadata ->> 'carryId' is distinct from p_carry_id::text
          or v_existing_source.content is distinct from p_response
          or v_existing_source.source_date is distinct from p_source_date
        )
      ) then
      raise exception 'Carry request conflicts with an earlier resolution'
        using errcode = '23505';
    end if;

    return jsonb_build_object(
      'carry', to_jsonb(v_carry),
      'entry', case when v_existing_source.id is null then null else to_jsonb(v_existing_source) end
    );
  end if;

  if v_carry.status <> 'open' then
    raise exception 'Carry has already been resolved' using errcode = '40001';
  end if;

  if p_action = 'answered' then
    select *
    into v_existing_source
    from public.sources
    where user_id = v_user_id
      and client_request_id = p_client_request_id;

    if found then
      if v_existing_source.metadata ->> 'carryId' is distinct from p_carry_id::text
        or v_existing_source.content is distinct from p_response
        or v_existing_source.source_date is distinct from p_source_date then
        raise exception 'Carry request conflicts with an earlier save'
          using errcode = '23505';
      end if;
      v_created_source := v_existing_source;
    else
      insert into public.sources (
        user_id,
        title,
        source_type,
        source_date,
        content,
        metadata,
        content_revision,
        reflected_revision,
        reflection,
        reflection_context,
        client_request_id
      )
      values (
        v_user_id,
        'Return / ' || p_source_date::text,
        'journal',
        p_source_date,
        p_response,
        jsonb_build_object(
          'kind', 'carry_outcome',
          'carryId', p_carry_id,
          'originSourceId', v_carry.source_id
        ),
        1,
        null,
        null,
        null,
        p_client_request_id
      )
      returning * into v_created_source;
    end if;

    update public.journal_carries
    set
      status = 'answered',
      response_source_id = v_created_source.id,
      resolution_request_id = p_client_request_id,
      resolved_at = now()
    where id = p_carry_id
      and user_id = v_user_id
    returning * into v_carry;
  else
    update public.journal_carries
    set
      status = p_action,
      resolution_request_id = p_client_request_id,
      resolved_at = now()
    where id = p_carry_id
      and user_id = v_user_id
    returning * into v_carry;
  end if;

  return jsonb_build_object(
    'carry', to_jsonb(v_carry),
    'entry', case when v_created_source.id is null then null else to_jsonb(v_created_source) end
  );
end;
$$;

revoke all on function public.resolve_journal_carry(uuid, text, text, date, uuid)
from public, anon, authenticated;
grant execute on function public.resolve_journal_carry(uuid, text, text, date, uuid)
to authenticated;

create or replace function public.claim_journal_reflection(
  p_source_id uuid,
  p_source_revision integer,
  p_request_id uuid
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_source public.sources%rowtype;
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if p_request_id is null or p_source_revision is null or p_source_revision < 1 then
    raise exception 'Invalid reflection claim' using errcode = '22023';
  end if;

  select *
  into v_source
  from public.sources
  where id = p_source_id
    and user_id = v_user_id
    and source_type = 'journal'
  for update;

  if not found then
    return 'missing';
  end if;

  if v_source.content_revision <> p_source_revision then
    return 'stale';
  end if;

  if v_source.reflection_request_id is not null
    and v_source.reflection_started_at > now() - interval '2 minutes' then
    return 'busy';
  end if;

  update public.sources
  set
    reflection_request_id = p_request_id,
    reflection_started_at = now()
  where id = p_source_id
    and user_id = v_user_id;

  return 'claimed';
end;
$$;

revoke all on function public.claim_journal_reflection(uuid, integer, uuid)
from public, anon, authenticated;
grant execute on function public.claim_journal_reflection(uuid, integer, uuid)
to authenticated;

create or replace function public.release_journal_reflection_claim(
  p_source_id uuid,
  p_request_id uuid
)
returns boolean
language sql
security definer
set search_path = ''
as $$
  with released as (
    update public.sources
    set
      reflection_request_id = null,
      reflection_started_at = null
    where id = p_source_id
      and user_id = auth.uid()
      and source_type = 'journal'
      and reflection_request_id = p_request_id
    returning id
  )
  select exists(select 1 from released);
$$;

revoke all on function public.release_journal_reflection_claim(uuid, uuid)
from public, anon, authenticated;
grant execute on function public.release_journal_reflection_claim(uuid, uuid)
to authenticated;

create or replace function public.record_brain_recommendation_idempotent(
  p_request_id uuid,
  p_question text,
  p_recommendation jsonb,
  p_context_items jsonb,
  p_ai_provider text,
  p_ai_model text,
  p_persona_version text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_recommendation_id uuid;
  v_existing_question text;
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if p_request_id is null
    or char_length(btrim(coalesce(p_ai_model, ''))) not between 1 and 120
    or char_length(btrim(coalesce(p_persona_version, ''))) not between 1 and 120 then
    raise exception 'Invalid recommendation request' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(
    hashtextextended(v_user_id::text || ':' || p_request_id::text, 0)
  );

  select id, question
  into v_recommendation_id, v_existing_question
  from public.recommendations
  where user_id = v_user_id
    and client_request_id = p_request_id;

  if found then
    if v_existing_question is distinct from p_question then
      raise exception 'Recommendation request conflicts with an earlier question'
        using errcode = '23505';
    end if;
    return v_recommendation_id;
  end if;

  v_recommendation_id := public.record_brain_recommendation(
    p_question,
    p_recommendation,
    p_context_items,
    p_ai_provider
  );

  update public.recommendations
  set
    client_request_id = p_request_id,
    ai_model = btrim(p_ai_model),
    persona_version = btrim(p_persona_version)
  where id = v_recommendation_id
    and user_id = v_user_id;

  return v_recommendation_id;
end;
$$;

revoke all on function public.record_brain_recommendation_idempotent(
  uuid, text, jsonb, jsonb, text, text, text
)
from public, anon, authenticated;
grant execute on function public.record_brain_recommendation_idempotent(
  uuid, text, jsonb, jsonb, text, text, text
)
to authenticated;

comment on table public.journal_carries is
  'One explicitly approved next step that may return on a later day; AI-authored step text is not raw journal evidence.';

comment on function public.create_journal_carry(uuid, integer, date) is
  'Creates one owner-scoped carry from the exact saved reflection revision and replaces any older open carry.';

comment on function public.resolve_journal_carry(uuid, text, text, date, uuid) is
  'Idempotently resolves a carry; only an answered carry creates a linked raw journal source.';
