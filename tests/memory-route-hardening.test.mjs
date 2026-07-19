import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const readSource = (path) => readFile(new URL(path, import.meta.url), "utf8");

test("memory routes fail closed behind verified account auth", async () => {
  const [collection, mutation] = await Promise.all([
    readSource("../app/api/memories/route.ts"),
    readSource("../app/api/memories/[id]/route.ts"),
  ]);

  for (const source of [collection, mutation]) {
    assert.match(source, /getVerifiedSupabaseUser/);
    assert.match(source, /if \(!auth\.ok\) return authFailure\(auth\)/);
    assert.match(source, /Cache-Control/);
    assert.match(source, /private, no-store/);
    assert.doesNotMatch(source, /error:\s*error\.message/);
    assert.doesNotMatch(source, /demoMemories/);
  }
});

test("memory import validates JSON, UUIDs, ISO dates, and bounded evidence", async () => {
  const source = await readSource("../app/api/memories/route.ts");

  assert.match(source, /request\.json\(\)\.catch\(\(\) => null\)/);
  assert.match(source, /sourceId:\s*z\.string\(\)\.uuid\(\)/);
  assert.match(source, /const IsoDateSchema = z\.iso\.date\(\)/);
  assert.match(source, /evidence:[\s\S]*\.min\(1\)[\s\S]*\.max\(10\)/);
  assert.match(source, /memories:\s*z\.array\(ImportedMemorySchema\)\.min\(1\)\.max\(40\)/);
  assert.match(source, /\.strict\(\)/);
});

test("memory reads use an explicit owner-scoped projection", async () => {
  const source = await readSource("../app/api/memories/route.ts");
  const getStart = source.indexOf("export async function GET");
  const getEnd = source.indexOf("export async function POST", getStart);
  const getRoute = source.slice(getStart, getEnd);

  assert.match(getRoute, /\.eq\("user_id", auth\.user\.id\)/);
  assert.match(getRoute, /memory_evidence\(id, excerpt, observed_at, relationship, source_id, sources\(title\)\)/);
  assert.doesNotMatch(getRoute, /\.select\("\*"/);
  assert.doesNotMatch(getRoute, /search_document|user_id,/);
});

test("memory mutation rejects malformed ids and returns a public projection", async () => {
  const source = await readSource("../app/api/memories/[id]/route.ts");

  assert.match(source, /const MemoryIdSchema = z\.string\(\)\.uuid\(\)/);
  assert.match(source, /request\.json\(\)\.catch\(\(\) => null\)/);
  assert.match(source, /Memory id is invalid/);
  assert.match(source, /function publicMemory/);
  assert.doesNotMatch(source, /memory:\s*updated/);
});
