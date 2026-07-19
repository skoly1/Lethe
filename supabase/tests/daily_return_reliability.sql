\set ON_ERROR_STOP on

begin;

-- The isolated PostgreSQL harness stubs Supabase's auth schema, so reproduce
-- the grants that a hosted project provides to authenticated users.
grant usage on schema auth to authenticated;
grant execute on function auth.uid() to authenticated;

insert into auth.users (id, raw_user_meta_data)
values
  (
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    '{"name":"Daily return test"}'::jsonb
  ),
  (
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    '{"name":"Other daily return owner"}'::jsonb
  );

select set_config(
  'request.jwt.claim.sub',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  true
);

-- Seed another owner's reflected journal before assuming the authenticated
-- role so the owner-isolation assertion can exercise the RPC boundary.
insert into public.sources (
  id,
  user_id,
  title,
  source_type,
  source_date,
  content,
  reflection,
  reflection_context,
  content_revision,
  reflected_revision
)
values (
  'bbbbbbbb-0000-4000-8000-000000000001',
  'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  'Private reflected moment',
  'journal',
  current_date,
  'This belongs only to the other account.',
  jsonb_build_object(
    'tension', 'private',
    'lesson', 'private',
    'nextStep', 'Private step'
  ),
  jsonb_build_object('personaVersion', 'test-persona-v1'),
  1,
  1
);

set local role authenticated;

do $$
declare
  v_journal_a uuid;
  v_journal_a_replay uuid;
  v_journal_b uuid;
  v_journal_c uuid;
  v_carry_a uuid;
  v_carry_a_replay uuid;
  v_carry_b uuid;
  v_carry_c uuid;
  v_answer_result jsonb;
  v_answer_replay jsonb;
  v_answer_entry uuid;
  v_failed boolean;
  v_claim text;
begin
  if to_regclass('public.journal_carries_source_owner_idx') is null
    or to_regclass('public.journal_carries_response_source_owner_idx') is null then
    raise exception 'Carry composite foreign keys are missing covering indexes';
  end if;

  -- A retry with the same request id and exact payload returns one canonical
  -- journal row; reusing it for a different payload is a 23505 conflict.
  select id into v_journal_a
  from public.create_journal_entry(
    'I paused before replying and the conversation stayed calmer.',
    current_date,
    'Journal A',
    '11111111-1111-4111-8111-111111111111'
  );

  select id into v_journal_a_replay
  from public.create_journal_entry(
    'I paused before replying and the conversation stayed calmer.',
    current_date,
    'Journal A',
    '11111111-1111-4111-8111-111111111111'
  );

  if v_journal_a_replay is distinct from v_journal_a
    or (
      select count(*)
      from public.sources
      where user_id = auth.uid()
        and client_request_id = '11111111-1111-4111-8111-111111111111'
    ) <> 1 then
    raise exception 'Same journal request did not return one canonical source';
  end if;

  v_failed := false;
  begin
    perform 1
    from public.create_journal_entry(
      'A different payload must not replace the first save.',
      current_date,
      'Journal A',
      '11111111-1111-4111-8111-111111111111'
    );
  exception when unique_violation then
    v_failed := true;
  end;

  if not v_failed then
    raise exception 'A reused journal request id accepted a different payload';
  end if;

  update public.sources
  set
    reflection = jsonb_build_object(
      'tension', 'I wanted speed and calm at the same time.',
      'lesson', 'A short pause made room for a better response.',
      'nextStep', 'Pause for one breath before the next difficult reply.'
    ),
    reflection_context = jsonb_build_object('personaVersion', 'test-persona-v1'),
    reflected_revision = content_revision
  where id = v_journal_a
    and user_id = auth.uid();

  select id into v_journal_b
  from public.create_journal_entry(
    'Today I asked one clarifying question before making an assumption.',
    current_date,
    'Journal B',
    '22222222-2222-4222-8222-222222222222'
  );

  update public.sources
  set
    reflection = jsonb_build_object(
      'tension', 'Uncertainty invited a quick assumption.',
      'lesson', 'One question exposed a simpler path.',
      'nextStep', 'Ask one clarifying question before deciding tomorrow.'
    ),
    reflection_context = jsonb_build_object('personaVersion', 'test-persona-v1'),
    reflected_revision = content_revision
  where id = v_journal_b
    and user_id = auth.uid();

  select id into v_carry_a
  from public.create_journal_carry(v_journal_a, 1, current_date + 1);

  select id into v_carry_a_replay
  from public.create_journal_carry(v_journal_a, 1, current_date + 1);

  if v_carry_a_replay is distinct from v_carry_a then
    raise exception 'The same reflected revision created a second carry';
  end if;

  select id into v_carry_b
  from public.create_journal_carry(v_journal_b, 1, current_date + 1);

  if (
    select count(*)
    from public.journal_carries
    where user_id = auth.uid()
      and status = 'open'
  ) <> 1
  or not exists (
    select 1
    from public.journal_carries
    where id = v_carry_a
      and user_id = auth.uid()
      and status = 'released'
  )
  or not exists (
    select 1
    from public.journal_carries
    where id = v_carry_b
      and user_id = auth.uid()
      and status = 'open'
  ) then
    raise exception 'Creating a new carry did not leave exactly one open carry';
  end if;

  if exists (
    select 1
    from public.create_journal_carry(
      'bbbbbbbb-0000-4000-8000-000000000001',
      1,
      current_date + 1
    )
  ) then
    raise exception 'A carry was created from another owner''s journal';
  end if;

  -- Only an answered carry creates raw journal evidence, and replaying the
  -- exact resolution returns the same carry and response source.
  v_answer_result := public.resolve_journal_carry(
    v_carry_b,
    'answered',
    'I asked first; the missing detail changed the decision.',
    current_date + 1,
    '44444444-4444-4444-8444-444444444444'
  );
  v_answer_entry := (v_answer_result -> 'entry' ->> 'id')::uuid;

  v_answer_replay := public.resolve_journal_carry(
    v_carry_b,
    'answered',
    'I asked first; the missing detail changed the decision.',
    current_date + 1,
    '44444444-4444-4444-8444-444444444444'
  );

  if (v_answer_replay -> 'entry' ->> 'id')::uuid is distinct from v_answer_entry
    or (v_answer_replay -> 'carry' ->> 'id')::uuid is distinct from v_carry_b
    or (
      select count(*)
      from public.sources
      where user_id = auth.uid()
        and client_request_id = '44444444-4444-4444-8444-444444444444'
    ) <> 1
    or (
      select count(*)
      from public.journal_carries as carry
      join public.sources as response
        on response.id = carry.response_source_id
       and response.user_id = carry.user_id
      where carry.id = v_carry_b
        and carry.user_id = auth.uid()
        and carry.status = 'answered'
        and response.id = v_answer_entry
    ) <> 1 then
    raise exception 'Answered carry did not preserve exactly one linked source';
  end if;

  v_failed := false;
  begin
    perform public.resolve_journal_carry(
      v_carry_b,
      'answered',
      'A different answer must conflict with the canonical resolution.',
      current_date + 1,
      '44444444-4444-4444-8444-444444444444'
    );
  exception when unique_violation then
    v_failed := true;
  end;

  if not v_failed then
    raise exception 'A carry resolution request id accepted a different payload';
  end if;

  -- Re-approving the earlier released reflection gives it a new open turn.
  -- not_tried records only the carry decision and never fabricates evidence.
  select id into v_carry_a
  from public.create_journal_carry(v_journal_a, 1, current_date + 1);

  perform public.resolve_journal_carry(
    v_carry_a,
    'not_tried',
    null,
    null,
    '55555555-5555-4555-8555-555555555555'
  );

  if exists (
    select 1
    from public.sources
    where user_id = auth.uid()
      and client_request_id = '55555555-5555-4555-8555-555555555555'
  )
  or not exists (
    select 1
    from public.journal_carries
    where id = v_carry_a
      and user_id = auth.uid()
      and status = 'not_tried'
      and response_source_id is null
  ) then
    raise exception 'not_tried created evidence or failed to resolve the carry';
  end if;

  select id into v_journal_c
  from public.create_journal_entry(
    'I chose to let an experiment go when it no longer fit the day.',
    current_date,
    'Journal C',
    '33333333-3333-4333-8333-333333333333'
  );

  update public.sources
  set
    reflection = jsonb_build_object(
      'tension', 'The plan and the day moved in different directions.',
      'lesson', 'Releasing a plan can be an honest observation.',
      'nextStep', 'Notice whether this plan still fits tomorrow.'
    ),
    reflection_context = jsonb_build_object('personaVersion', 'test-persona-v1'),
    reflected_revision = content_revision
  where id = v_journal_c
    and user_id = auth.uid();

  select id into v_carry_c
  from public.create_journal_carry(v_journal_c, 1, current_date + 1);

  perform public.resolve_journal_carry(
    v_carry_c,
    'released',
    null,
    null,
    '66666666-6666-4666-8666-666666666666'
  );

  if exists (
    select 1
    from public.sources
    where user_id = auth.uid()
      and client_request_id = '66666666-6666-4666-8666-666666666666'
  )
  or not exists (
    select 1
    from public.journal_carries
    where id = v_carry_c
      and user_id = auth.uid()
      and status = 'released'
      and response_source_id is null
  ) then
    raise exception 'released created evidence or failed to resolve the carry';
  end if;

  -- A fresh duplicate claim, including the same request id, is always busy.
  v_claim := public.claim_journal_reflection(
    v_answer_entry,
    1,
    '77777777-7777-4777-8777-777777777777'
  );
  if v_claim <> 'claimed' then
    raise exception 'The initial reflection claim was not acquired';
  end if;

  v_claim := public.claim_journal_reflection(
    v_answer_entry,
    1,
    '77777777-7777-4777-8777-777777777777'
  );
  if v_claim <> 'busy' then
    raise exception 'A duplicate in-flight reflection claim was not busy';
  end if;

  update public.sources
  set reflection_started_at = now() - interval '3 minutes'
  where id = v_answer_entry
    and user_id = auth.uid();

  v_claim := public.claim_journal_reflection(
    v_answer_entry,
    1,
    '88888888-8888-4888-8888-888888888888'
  );
  if v_claim <> 'claimed' then
    raise exception 'A stale reflection claim could not be reclaimed';
  end if;

  if not public.release_journal_reflection_claim(
    v_answer_entry,
    '88888888-8888-4888-8888-888888888888'
  ) then
    raise exception 'The active reflection claim could not be released';
  end if;
end;
$$;

rollback;
