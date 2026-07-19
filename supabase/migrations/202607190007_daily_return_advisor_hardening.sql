begin;

-- Cover both owner-safe composite foreign keys. These indexes keep source
-- deletion and carry-resolution integrity checks from scanning every carry.
create index if not exists journal_carries_source_owner_idx
  on public.journal_carries(source_id, user_id);

create index if not exists journal_carries_response_source_owner_idx
  on public.journal_carries(response_source_id, user_id)
  where response_source_id is not null;

commit;
