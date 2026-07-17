create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  onboarding_completed boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.sources (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  source_type text not null default 'conversation',
  source_date date,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.memories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  claim text not null,
  detail text not null default '',
  kind text not null check (kind in ('preference','aversion','identity','constraint','habit','goal','relationship','context')),
  status text not null default 'active' check (status in ('active','contextualized','released','rewritten')),
  temporal_scope text not null default 'unknown' check (temporal_scope in ('enduring','seasonal','situational','unknown')),
  confidence numeric(4,3) not null default 0.5 check (confidence >= 0 and confidence <= 1),
  first_seen_at date,
  last_confirmed_at date,
  review_at date,
  context text,
  rewritten_from_id uuid references public.memories(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.memory_evidence (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  memory_id uuid not null references public.memories(id) on delete cascade,
  source_id uuid references public.sources(id) on delete set null,
  relationship text not null default 'supports' check (relationship in ('supports','contradicts','supersedes','contextualizes')),
  excerpt text not null,
  observed_at date,
  created_at timestamptz not null default now()
);

create table if not exists public.recommendations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  question text not null,
  profile_variant text not null check (profile_variant in ('baseline','mnemosyne','lethe')),
  title text not null,
  answer text not null,
  summary text not null,
  next_steps jsonb not null default '[]'::jsonb,
  uncertainties jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.recommendation_influences (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  recommendation_id uuid not null references public.recommendations(id) on delete cascade,
  memory_id uuid not null references public.memories(id) on delete cascade,
  direction text not null check (direction in ('toward','away','constraint')),
  importance numeric(4,3) not null check (importance >= 0 and importance <= 1),
  explanation text not null
);

create table if not exists public.crossings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  question text not null,
  kept_recommendation_id uuid references public.recommendations(id) on delete set null,
  released_recommendation_id uuid references public.recommendations(id) on delete set null,
  released_memory_ids uuid[] not null default '{}',
  sensitivity_score smallint not null check (sensitivity_score >= 0 and sensitivity_score <= 100),
  comparison jsonb not null,
  created_at timestamptz not null default now()
);

create table if not exists public.memory_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  memory_id uuid not null references public.memories(id) on delete cascade,
  action text not null check (action in ('created','active','contextualized','released','rewritten')),
  before_data jsonb,
  after_data jsonb,
  created_at timestamptz not null default now()
);

create index if not exists memories_user_status_idx on public.memories(user_id, status);
create index if not exists memories_review_idx on public.memories(user_id, review_at) where review_at is not null;
create index if not exists evidence_memory_idx on public.memory_evidence(memory_id);
create index if not exists sources_user_date_idx on public.sources(user_id, source_date desc);
create index if not exists recommendations_user_date_idx on public.recommendations(user_id, created_at desc);
create index if not exists crossings_user_date_idx on public.crossings(user_id, created_at desc);

create or replace function public.set_updated_at()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at before update on public.profiles
for each row execute function public.set_updated_at();

drop trigger if exists memories_set_updated_at on public.memories;
create trigger memories_set_updated_at before update on public.memories
for each row execute function public.set_updated_at();

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'name', 'Anonymous explorer'));
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
for each row execute function public.handle_new_user();

alter table public.profiles enable row level security;
alter table public.sources enable row level security;
alter table public.memories enable row level security;
alter table public.memory_evidence enable row level security;
alter table public.recommendations enable row level security;
alter table public.recommendation_influences enable row level security;
alter table public.crossings enable row level security;
alter table public.memory_events enable row level security;

create policy "profiles_own_rows" on public.profiles for all using (auth.uid() = id) with check (auth.uid() = id);
create policy "sources_own_rows" on public.sources for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "memories_own_rows" on public.memories for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "evidence_own_rows" on public.memory_evidence for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "recommendations_own_rows" on public.recommendations for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "influences_own_rows" on public.recommendation_influences for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "crossings_own_rows" on public.crossings for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "events_own_rows" on public.memory_events for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
