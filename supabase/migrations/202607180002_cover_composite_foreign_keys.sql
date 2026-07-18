drop index if exists public.evidence_memory_idx;
drop index if exists public.evidence_source_idx;
drop index if exists public.influences_recommendation_idx;
drop index if exists public.influences_memory_idx;
drop index if exists public.crossings_kept_idx;
drop index if exists public.crossings_released_idx;
drop index if exists public.events_memory_idx;

create index if not exists evidence_memory_owner_idx
  on public.memory_evidence(memory_id, user_id);
create index if not exists evidence_source_owner_idx
  on public.memory_evidence(source_id, user_id)
  where source_id is not null;
create index if not exists evidence_user_idx
  on public.memory_evidence(user_id);

create index if not exists influences_recommendation_owner_idx
  on public.recommendation_influences(recommendation_id, user_id);
create index if not exists influences_memory_owner_idx
  on public.recommendation_influences(memory_id, user_id);
create index if not exists influences_user_idx
  on public.recommendation_influences(user_id);

create index if not exists crossings_kept_owner_idx
  on public.crossings(kept_recommendation_id, user_id)
  where kept_recommendation_id is not null;
create index if not exists crossings_released_owner_idx
  on public.crossings(released_recommendation_id, user_id)
  where released_recommendation_id is not null;

create index if not exists memories_rewritten_owner_idx
  on public.memories(rewritten_from_id, user_id)
  where rewritten_from_id is not null;

create index if not exists events_memory_owner_idx
  on public.memory_events(memory_id, user_id);
create index if not exists events_user_idx
  on public.memory_events(user_id);
