\set ON_ERROR_STOP on

begin;

-- The isolated PostgreSQL harness stubs Supabase's auth schema, so reproduce
-- the grants that a hosted Supabase project provides to authenticated users.
grant usage on schema auth to authenticated;
grant execute on function auth.uid() to authenticated;

insert into auth.users (id, raw_user_meta_data)
values
  (
    '00000000-0000-4000-8000-000000000001',
    '{"name":"Brain receipt test"}'::jsonb
  ),
  (
    '00000000-0000-4000-8000-000000000002',
    '{"name":"Other Brain owner"}'::jsonb
  );

select set_config(
  'request.jwt.claim.sub',
  '00000000-0000-4000-8000-000000000001',
  true
);

-- This row is deliberately owned by another user. It is inserted before the
-- authenticated test role is assumed so the negative owner-isolation case can
-- prove the RPC fails without leaving a partial recommendation behind.
insert into public.sources (
  id,
  user_id,
  title,
  source_type,
  source_date,
  content
)
values (
  '10000000-0000-4000-8000-000000000002',
  '00000000-0000-4000-8000-000000000002',
  'Another person''s private journal',
  'journal',
  '2026-07-17',
  'This must never become context for the authenticated test user.'
);

set local role authenticated;

insert into public.sources (
  id,
  user_id,
  title,
  source_type,
  source_date,
  content
)
values (
  '10000000-0000-4000-8000-000000000001',
  auth.uid(),
  'A difficult conversation',
  'journal',
  '2026-07-17',
  'I avoided asking for clarity because I expected conflict.'
);

insert into public.memories (
  id,
  user_id,
  claim,
  detail,
  kind,
  status,
  temporal_scope,
  confidence,
  first_seen_at,
  last_confirmed_at,
  context
)
values (
  '20000000-0000-4000-8000-000000000001',
  auth.uid(),
  'I delay hard conversations when I predict conflict',
  'This is an approved working pattern, not a permanent identity.',
  'habit',
  'active',
  'situational',
  0.750,
  '2026-07-01',
  '2026-07-17',
  'Work conversations with unclear expectations'
);

insert into public.recommendations (
  id,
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
  '30000000-0000-4000-8000-000000000001',
  auth.uid(),
  'How can I prepare for the next conversation?',
  'baseline',
  'Prepare one clear request',
  'Write the one thing you need clarified before the meeting.',
  'Turn uncertainty into a specific request.',
  '["Write the request", "Choose a calm opening"]'::jsonb,
  '[]'::jsonb,
  'test',
  false
);

do $$
declare
  v_evidence jsonb;
  v_before_sources integer;
  v_before_memories integer;
  v_failed boolean := false;
begin
  select jsonb_agg(
    jsonb_build_object(
      'excerpt', 'Imported evidence ' || item::text,
      'observedAt', '2026-07-17',
      'relationship', 'supports'
    )
    order by item
  )
  into v_evidence
  from generate_series(1, 11) as item;

  select count(*) into v_before_sources
  from public.sources
  where user_id = auth.uid();

  select count(*) into v_before_memories
  from public.memories
  where user_id = auth.uid();

  begin
    perform 1
    from public.import_memory_batch(
      jsonb_build_object(
        'title', 'Oversized evidence import',
        'sourceType', 'conversation',
        'sourceDate', '2026-07-17'
      ),
      jsonb_build_array(
        jsonb_build_object(
          'claim', 'This import must roll back',
          'detail', 'Eleven evidence items exceed the bounded Brain contract.',
          'kind', 'habit',
          'temporalScope', 'situational',
          'confidence', 0.7,
          'firstSeenAt', '2026-07-17',
          'lastConfirmedAt', '2026-07-17',
          'reviewAt', null,
          'context', null,
          'evidence', v_evidence
        )
      )
    );
  exception when sqlstate '22023' then
    v_failed := true;
  end;

  if not v_failed then
    raise exception 'An import with eleven evidence items was accepted';
  end if;

  if (
    select count(*)
    from public.sources
    where user_id = auth.uid()
  ) <> v_before_sources
  or (
    select count(*)
    from public.memories
    where user_id = auth.uid()
  ) <> v_before_memories
  or exists (
    select 1
    from public.sources
    where user_id = auth.uid()
      and title = 'Oversized evidence import'
  ) then
    raise exception 'An oversized evidence import left partial source or memory rows';
  end if;
end;
$$;

create temporary table saved_recommendation as
select public.record_brain_recommendation(
  'What should I do before tomorrow''s meeting?',
  jsonb_build_object(
    'brainEnabled', true,
    'title', 'Ask for one concrete clarification',
    'summary', 'Use the recurring avoidance pattern as a prompt to prepare, not as a label.',
    'recommendation', 'Write a neutral opening and ask for the decision you need.',
    'nextSteps', jsonb_build_array(
      'Write one neutral opening sentence',
      'Name the exact decision you need'
    ),
    'uncertainties', jsonb_build_array('The other person''s priorities are unknown.'),
    'influences', jsonb_build_array(
      jsonb_build_object(
        'memoryId', '20000000-0000-4000-8000-000000000001',
        'direction', 'constraint',
        'importance', 0.8,
        'explanation', 'The approved pattern suggests preparation will reduce avoidance.'
      )
    )
  ),
  jsonb_build_array(
    jsonb_build_object(
      'itemType', 'journal',
      'itemId', '10000000-0000-4000-8000-000000000001',
      'title', 'A difficult conversation',
      'excerpt', 'I avoided asking for clarity because I expected conflict.',
      'occurredAt', '2026-07-17T00:00:00Z',
      'sourceRevision', 1,
      'selectionReason', 'relevant',
      'score', 0.92,
      'used', true,
      'effect', 'supports',
      'importance', 0.8,
      'explanation', 'This journal moment directly supports preparing a clear request.'
    ),
    jsonb_build_object(
      'itemType', 'pattern',
      'itemId', '20000000-0000-4000-8000-000000000001',
      'title', 'Avoiding predicted conflict',
      'excerpt', 'I delay hard conversations when I predict conflict.',
      'occurredAt', '2026-07-17T00:00:00Z',
      'selectionReason', 'approved',
      'score', 0.78,
      'used', true,
      'effect', 'cautions',
      'importance', 0.8,
      'explanation', 'The approved pattern suggests preparation will reduce avoidance.'
    ),
    jsonb_build_object(
      'itemType', 'prior_advice',
      'itemId', '30000000-0000-4000-8000-000000000001',
      'title', 'Prepare one clear request',
      'excerpt', 'Write the one thing you need clarified before the meeting.',
      'occurredAt', '2026-07-18T00:00:00Z',
      'selectionReason', 'continuity',
      'score', 0.31,
      'used', false
    )
  ),
  'test'
) as id;

do $$
declare
  v_recommendation_id uuid := (select id from saved_recommendation);
begin
  if not exists (
    select 1
    from public.recommendations
    where id = v_recommendation_id
      and user_id = auth.uid()
      and brain_enabled
  ) then
    raise exception 'Brain recall mode was not preserved';
  end if;

  if (
    select count(*)
    from public.recommendation_context_items
    where recommendation_id = v_recommendation_id
  ) <> 3 then
    raise exception 'The complete three-item context receipt was not preserved';
  end if;

  if not exists (
    select 1
    from public.recommendation_context_items
    where recommendation_id = v_recommendation_id
      and item_type = 'journal'
      and snapshot_title = 'A difficult conversation'
      and snapshot_excerpt = 'I avoided asking for clarity because I expected conflict.'
      and used
      and effect = 'supports'
      and importance = 0.800
      and explanation = 'This journal moment directly supports preparing a clear request.'
  ) then
    raise exception 'Journal snapshot or material-use metadata was not preserved';
  end if;

  if not exists (
    select 1
    from public.recommendation_context_items
    where recommendation_id = v_recommendation_id
      and item_type = 'pattern'
      and memory_id = '20000000-0000-4000-8000-000000000001'
      and used
      and effect = 'cautions'
      and importance = 0.800
      and explanation = 'The approved pattern suggests preparation will reduce avoidance.'
  ) then
    raise exception 'Approved pattern receipt is inconsistent with its influence';
  end if;

  if not exists (
    select 1
    from public.recommendation_influences
    where recommendation_id = v_recommendation_id
      and memory_id = '20000000-0000-4000-8000-000000000001'
      and importance = 0.800
  ) then
    raise exception 'Approved pattern influence was not preserved';
  end if;
end;
$$;

-- PL/pgSQL exception blocks are subtransactions. Each intentionally invalid
-- call must raise 22023 and roll back the recommendation row inserted before
-- the offending provenance item was discovered.
do $$
declare
  v_base_recommendation jsonb;
  v_valid_journal jsonb;
  v_pattern_influence jsonb;
  v_pattern_context jsonb;
  v_before_recommendations integer;
  v_failed boolean;
begin
  v_base_recommendation := jsonb_build_object(
    'brainEnabled', true,
    'title', 'Strict provenance test',
    'summary', 'This answer exists only inside a rollback test.',
    'recommendation', 'Use one reversible next step.',
    'nextSteps', jsonb_build_array('Write one sentence', 'Review it tomorrow'),
    'uncertainties', '[]'::jsonb,
    'influences', '[]'::jsonb
  );

  v_valid_journal := jsonb_build_object(
    'itemType', 'journal',
    'itemId', '10000000-0000-4000-8000-000000000001',
    'title', 'A difficult conversation',
    'excerpt', 'I avoided asking for clarity because I expected conflict.',
    'occurredAt', '2026-07-17T00:00:00Z',
    'sourceRevision', 1,
    'selectionReason', 'relevant',
    'score', 0.5,
    'used', false
  );

  v_pattern_influence := jsonb_build_object(
    'memoryId', '20000000-0000-4000-8000-000000000001',
    'direction', 'constraint',
    'importance', 0.8,
    'explanation', 'The approved pattern suggests preparation will reduce avoidance.'
  );

  v_pattern_context := jsonb_build_object(
    'itemType', 'pattern',
    'itemId', '20000000-0000-4000-8000-000000000001',
    'title', 'Avoiding predicted conflict',
    'excerpt', 'I delay hard conversations when I predict conflict.',
    'occurredAt', '2026-07-17T00:00:00Z',
    'selectionReason', 'approved',
    'score', 0.78,
    'used', true,
    'effect', 'cautions',
    'importance', 0.8,
    'explanation', 'The approved pattern suggests preparation will reduce avoidance.'
  );

  select count(*) into v_before_recommendations
  from public.recommendations
  where user_id = auth.uid();

  v_failed := false;
  begin
    perform public.record_brain_recommendation(
      'Will a SQL-null recommendation fail closed?',
      null::jsonb,
      '[]'::jsonb,
      'test'
    );
  exception when sqlstate '22023' then
    v_failed := true;
  end;
  if not v_failed then
    raise exception 'A SQL-null recommendation was accepted';
  end if;

  v_failed := false;
  begin
    perform public.record_brain_recommendation(
      'Will SQL-null context fail closed?',
      v_base_recommendation,
      null::jsonb,
      'test'
    );
  exception when sqlstate '22023' then
    v_failed := true;
  end;
  if not v_failed then
    raise exception 'SQL-null context was accepted';
  end if;

  v_failed := false;
  begin
    perform public.record_brain_recommendation(
      'Will malformed context roll back safely?',
      v_base_recommendation,
      jsonb_build_array(v_valid_journal || jsonb_build_object('score', 'not-a-number')),
      'test'
    );
  exception when sqlstate '22023' then
    v_failed := true;
  end;
  if not v_failed then
    raise exception 'Malformed context did not fail closed';
  end if;

  v_failed := false;
  begin
    perform public.record_brain_recommendation(
      'Will foreign context roll back safely?',
      v_base_recommendation,
      jsonb_build_array(
        v_valid_journal || jsonb_build_object(
          'itemId', '10000000-0000-4000-8000-000000000002'
        )
      ),
      'test'
    );
  exception when sqlstate '22023' then
    v_failed := true;
  end;
  if not v_failed then
    raise exception 'Another owner''s context did not fail closed';
  end if;

  v_failed := false;
  begin
    perform public.record_brain_recommendation(
      'Will automatic context fail when Brain is off?',
      v_base_recommendation || jsonb_build_object('brainEnabled', false),
      jsonb_build_array(
        v_valid_journal || jsonb_build_object('selectionReason', 'recent')
      ),
      'test'
    );
  exception when sqlstate '22023' then
    v_failed := true;
  end;
  if not v_failed then
    raise exception 'Brain-off automatic context did not fail closed';
  end if;

  v_failed := false;
  begin
    perform public.record_brain_recommendation(
      'Will a pattern influence fail when Brain is off?',
      v_base_recommendation || jsonb_build_object(
        'brainEnabled', false,
        'influences', jsonb_build_array(v_pattern_influence)
      ),
      '[]'::jsonb,
      'test'
    );
  exception when sqlstate '22023' then
    v_failed := true;
  end;
  if not v_failed then
    raise exception 'Brain-off pattern influence did not fail closed';
  end if;

  v_failed := false;
  begin
    perform public.record_brain_recommendation(
      'Will inconsistent pattern provenance roll back?',
      v_base_recommendation || jsonb_build_object(
        'influences', jsonb_build_array(v_pattern_influence)
      ),
      jsonb_build_array(
        v_pattern_context || jsonb_build_object('importance', 0.7)
      ),
      'test'
    );
  exception when sqlstate '22023' then
    v_failed := true;
  end;
  if not v_failed then
    raise exception 'Mismatched pattern provenance did not fail closed';
  end if;

  if (
    select count(*)
    from public.recommendations
    where user_id = auth.uid()
  ) <> v_before_recommendations then
    raise exception 'A failed provenance call left a partial recommendation';
  end if;
end;
$$;

do $$
declare
  v_recommendation_id uuid := (select id from saved_recommendation);
begin
  if not exists (
    select 1
    from public.recall_brain_context(
      'What should I do before tomorrow''s meeting?',
      '{}'::uuid[],
      0,
      10
    )
    where item_id = v_recommendation_id
      and item_type = 'prior_advice'
  ) then
    raise exception 'Current-premise advice was not available for continuity';
  end if;
end;
$$;

update public.memories
set status = 'released'
where id = '20000000-0000-4000-8000-000000000001';

do $$
declare
  v_recommendation_id uuid := (select id from saved_recommendation);
  v_base_recommendation jsonb := jsonb_build_object(
    'brainEnabled', true,
    'title', 'Stale target test',
    'summary', 'This row must be rolled back.',
    'recommendation', 'Do not persist this answer.',
    'nextSteps', jsonb_build_array('Stop', 'Verify rollback'),
    'uncertainties', '[]'::jsonb,
    'influences', '[]'::jsonb
  );
  v_before_recommendations integer;
  v_failed boolean;
begin
  if exists (
    select 1
    from public.recall_brain_context(
      'What should I do before tomorrow''s meeting?',
      '{}'::uuid[],
      0,
      10
    )
    where item_id = v_recommendation_id
  ) then
    raise exception 'Advice with a released material premise remained recallable';
  end if;

  if not exists (
    select 1
    from public.recall_brain_context(
      'What should I do before tomorrow''s meeting?',
      '{}'::uuid[],
      0,
      10
    )
    where item_id = '30000000-0000-4000-8000-000000000001'
  ) then
    raise exception 'Releasing one premise hid unrelated prior advice';
  end if;

  select count(*) into v_before_recommendations
  from public.recommendations
  where user_id = auth.uid();

  v_failed := false;
  begin
    perform public.record_brain_recommendation(
      'Can released pattern context be persisted?',
      v_base_recommendation,
      jsonb_build_array(
        jsonb_build_object(
          'itemType', 'pattern',
          'itemId', '20000000-0000-4000-8000-000000000001',
          'title', 'Avoiding predicted conflict',
          'excerpt', 'I delay hard conversations when I predict conflict.',
          'occurredAt', '2026-07-17T00:00:00Z',
          'selectionReason', 'approved',
          'score', 0.5,
          'used', false
        )
      ),
      'test'
    );
  exception when sqlstate '22023' then
    v_failed := true;
  end;
  if not v_failed then
    raise exception 'Released pattern context was persisted';
  end if;

  v_failed := false;
  begin
    perform public.record_brain_recommendation(
      'Can stale prior advice be persisted as continuity?',
      v_base_recommendation,
      jsonb_build_array(
        jsonb_build_object(
          'itemType', 'prior_advice',
          'itemId', v_recommendation_id,
          'title', 'Ask for one concrete clarification',
          'excerpt', 'Write a neutral opening and ask for the decision you need.',
          'occurredAt', '2026-07-19T00:00:00Z',
          'selectionReason', 'continuity',
          'score', 0.5,
          'used', false
        )
      ),
      'test'
    );
  exception when sqlstate '22023' then
    v_failed := true;
  end;
  if not v_failed then
    raise exception 'Prior advice with a released premise was persisted';
  end if;

  if (
    select count(*)
    from public.recommendations
    where user_id = auth.uid()
  ) <> v_before_recommendations then
    raise exception 'A stale target failure left a partial recommendation';
  end if;
end;
$$;

update public.sources
set
  reflection = '{"summary":"A reflection"}'::jsonb,
  reflection_context = '{"enabled":true,"version":1,"items":[]}'::jsonb,
  reflected_revision = 1
where id = '10000000-0000-4000-8000-000000000001';

update public.sources
set content = 'I asked for clarity and learned that the conflict I expected did not happen.'
where id = '10000000-0000-4000-8000-000000000001';

do $$
declare
  v_failed boolean := false;
  v_before_recommendations integer;
begin
  if not exists (
    select 1
    from public.sources
    where id = '10000000-0000-4000-8000-000000000001'
      and content_revision = 2
      and reflection is null
      and reflection_context is null
      and reflected_revision is null
  ) then
    raise exception 'Editing a journal did not invalidate its reflection and receipt';
  end if;

  select count(*) into v_before_recommendations
  from public.recommendations
  where user_id = auth.uid();

  begin
    perform public.record_brain_recommendation(
      'Can an unversioned old journal snapshot be persisted?',
      jsonb_build_object(
        'brainEnabled', true,
        'title', 'Stale journal revision test',
        'summary', 'This row must be rolled back.',
        'recommendation', 'Do not persist this answer.',
        'nextSteps', jsonb_build_array('Stop', 'Verify rollback'),
        'uncertainties', '[]'::jsonb,
        'influences', '[]'::jsonb
      ),
      jsonb_build_array(
        jsonb_build_object(
          'itemType', 'journal',
          'itemId', '10000000-0000-4000-8000-000000000001',
          'title', 'A difficult conversation',
          'excerpt', 'I avoided asking for clarity because I expected conflict.',
          'occurredAt', '2026-07-17T00:00:00Z',
          'sourceRevision', 1,
          'selectionReason', 'relevant',
          'score', 0.5,
          'used', false
        )
      ),
      'test'
    );
  exception when sqlstate '22023' then
    v_failed := true;
  end;

  if not v_failed then
    raise exception 'A stale unversioned journal snapshot was persisted';
  end if;

  if (
    select count(*)
    from public.recommendations
    where user_id = auth.uid()
  ) <> v_before_recommendations then
    raise exception 'A stale journal failure left a partial recommendation';
  end if;
end;
$$;

delete from public.memories
where id = '20000000-0000-4000-8000-000000000001';

do $$
declare
  v_recommendation_id uuid := (select id from saved_recommendation);
begin
  if exists (
    select 1
    from public.recommendation_context_items
    where recommendation_id = v_recommendation_id
      and item_type = 'pattern'
  ) then
    raise exception 'Deleting a pattern did not cascade to its copied receipt';
  end if;

  if (
    select count(*)
    from public.recommendation_context_items
    where recommendation_id = v_recommendation_id
  ) <> 2 then
    raise exception 'Deleting a pattern removed unrelated receipt items';
  end if;

  if not exists (
    select 1
    from public.recommendations
    where id = v_recommendation_id
  ) then
    raise exception 'Deleting a recalled item removed the recommendation itself';
  end if;
end;
$$;

rollback;
