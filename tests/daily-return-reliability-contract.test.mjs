import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const readSource = (path) => readFile(new URL(path, import.meta.url), "utf8");

test("journal, reflection, recommendation, and carry resolution retries use UUID request ids", async () => {
  const [journal, reflection, recommendation, resolveCarry] = await Promise.all([
    readSource("../app/api/journal/route.ts"),
    readSource("../app/api/journal/[id]/reflect/route.ts"),
    readSource("../app/api/recommend/route.ts"),
    readSource("../app/api/journal/carries/[id]/resolve/route.ts"),
  ]);

  assert.match(journal, /requestId:\s*z\.string\(\)\.uuid\(\)/);
  assert.match(journal, /p_client_request_id:\s*parsed\.data\.requestId/);
  assert.match(reflection, /requestId:\s*z\.string\(\)\.uuid\(\)/);
  assert.match(reflection, /p_request_id:\s*reflectionRequest\.data\.requestId/);
  assert.match(recommendation, /requestId:\s*recommendationRequest\.requestId/);
  assert.match(recommendation, /client_request_id/);
  assert.match(resolveCarry, /requestId:\s*z\.string\(\)\.uuid\(\)/);
  assert.match(resolveCarry, /p_client_request_id:\s*parsed\.data\.requestId/);
});

test("the database serializes idempotent writes and rejects request-id reuse", async () => {
  const migration = await readSource(
    "../supabase/migrations/202607190006_daily_return_reliability.sql",
  );

  assert.match(migration, /sources_user_client_request_idx[\s\S]*user_id, client_request_id/);
  assert.match(migration, /recommendations_user_client_request_idx[\s\S]*user_id, client_request_id/);
  assert.match(migration, /pg_advisory_xact_lock\([\s\S]*p_client_request_id::text/);
  assert.match(migration, /pg_advisory_xact_lock\([\s\S]*p_request_id::text/);
  assert.match(migration, /Journal request conflicts with an earlier save[\s\S]*errcode = '23505'/);
  assert.match(migration, /Recommendation request conflicts with an earlier question[\s\S]*errcode = '23505'/);
});

test("reflection claims prevent parallel generations and stale writers", async () => {
  const [migration, route] = await Promise.all([
    readSource("../supabase/migrations/202607190006_daily_return_reliability.sql"),
    readSource("../app/api/journal/[id]/reflect/route.ts"),
  ]);

  assert.match(migration, /create or replace function public\.claim_journal_reflection/);
  assert.match(migration, /reflection_started_at > now\(\) - interval '2 minutes'/);
  assert.match(migration, /return 'busy'/);
  const activeClaimStart = migration.indexOf(
    "if v_source.reflection_request_id is not null",
  );
  const activeClaimEnd = migration.indexOf(
    "update public.sources",
    activeClaimStart,
  );
  const activeClaim = migration.slice(activeClaimStart, activeClaimEnd);
  assert.doesNotMatch(
    activeClaim,
    /p_request_id/,
    "a duplicate in-flight request must not acquire the same claim concurrently",
  );
  assert.match(route, /claim\.data === "busy"/);
  assert.match(route, /Retry-After/);
  assert.match(route, /filter\("reflection_request_id", "eq", reflectionRequest\.data\.requestId\)/);
  assert.match(route, /release_journal_reflection_claim/);
});

test("the carry lifecycle is owner-scoped, singular, and durable", async () => {
  const migration = await readSource(
    "../supabase/migrations/202607190006_daily_return_reliability.sql",
  );

  assert.match(migration, /create table if not exists public\.journal_carries/);
  assert.match(migration, /journal_carries_one_open_per_user_idx[\s\S]*where status = 'open'/);
  assert.match(migration, /foreign key \(source_id, user_id\)[\s\S]*references public\.sources\(id, user_id\)/);
  assert.match(migration, /foreign key \(response_source_id, user_id\)[\s\S]*references public\.sources\(id, user_id\)/);
  assert.match(migration, /where id = p_source_id[\s\S]*and user_id = v_user_id[\s\S]*and source_type = 'journal'/);
  assert.match(migration, /v_source\.reflection ->> 'nextStep'/);
  assert.match(migration, /v_source\.reflection_context ->> 'personaVersion'/);
  assert.match(migration, /revoke all on public\.journal_carries from public, anon, authenticated/);
  assert.match(migration, /grant select on public\.journal_carries to authenticated/);
});

test("carry resolution replays one canonical result and only answers create journal evidence", async () => {
  const migration = await readSource(
    "../supabase/migrations/202607190006_daily_return_reliability.sql",
  );

  assert.match(migration, /journal_carries_resolution_request_idx/);
  assert.match(migration, /for update/);
  assert.match(migration, /v_carry\.resolution_request_id = p_client_request_id/);
  assert.match(migration, /v_carry\.status is distinct from p_action/);
  assert.match(migration, /Carry request conflicts with an earlier resolution[\s\S]*errcode = '23505'/);
  assert.match(migration, /if p_action = 'answered' then[\s\S]*insert into public\.sources/);
  assert.match(migration, /'kind', 'carry_outcome'/);
  assert.match(migration, /'carryId', p_carry_id/);
  assert.match(migration, /'originSourceId', v_carry\.source_id/);

  const nonAnswerBranch = migration.slice(
    migration.indexOf("else\n    update public.journal_carries", migration.indexOf("if p_action = 'answered'")),
    migration.indexOf("return jsonb_build_object", migration.indexOf("if p_action = 'answered'")),
  );
  assert.doesNotMatch(nonAnswerBranch, /insert into public\.sources/);
});

test("the return ritual is gentle and avoids shame-based gamification", async () => {
  const app = await readSource("../components/lethe-app.tsx");

  assert.match(app, /Bring this back tomorrow/);
  assert.match(app, /Carried from yesterday/);
  assert.match(app, /What happened matters more than whether you completed it\./);
  assert.match(app, /I didn’t try it/);
  assert.match(app, /Set it down/);
  assert.doesNotMatch(app, /\b(?:streak|overdue|badge|points?|missed day|failure count)\b/i);
});

test("the client preserves retry intent and loads core journal data independently", async () => {
  const app = await readSource("../components/lethe-app.tsx");
  const refreshStart = app.indexOf("const refreshProfile = useCallback");
  const refreshEnd = app.indexOf("useEffect(() =>", refreshStart);
  const refreshProfile = app.slice(refreshStart, refreshEnd);

  assert.match(app, /journalDraftStorageKey/);
  assert.match(app, /window\.sessionStorage\.setItem/);
  assert.match(app, /journalOperationRef/);
  assert.match(app, /Try this question again/);
  assert.match(app, /onRetry/);
  assert.match(refreshProfile, /Promise\.allSettled/);
  assert.doesNotMatch(
    refreshProfile,
    /catch[\s\S]*setJournalEntries\(\[\]\)/,
    "a supplementary profile or pattern failure must not erase a healthy journal",
  );
});

test("suggested questions fill the Ask composer without sending", async () => {
  const app = await readSource("../components/lethe-app.tsx");
  const startersStart = app.indexOf('<div className="ask-starter-list">');
  const startersEnd = app.indexOf("</div>", startersStart);
  const starters = app.slice(startersStart, startersEnd);

  assert.match(app, /const fillAskStarter = \(prompt: string\) => \{[\s\S]*setAskDraft\(prompt\)/);
  assert.match(starters, /onClick=\{\(\) => fillAskStarter\(prompt\)\}/);
  assert.doesNotMatch(starters, /askLethe\(/);
});
