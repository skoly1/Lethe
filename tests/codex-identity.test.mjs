import assert from "node:assert/strict";
import test from "node:test";
import { deriveCodexSessionId } from "../lib/codex/identity.ts";

const SECRET = "0123456789abcdef0123456789abcdef";

test("derives a stable opaque companion identity per Lethe user", async () => {
  const firstUser = "11111111-1111-4111-8111-111111111111";
  const secondUser = "22222222-2222-4222-8222-222222222222";
  const first = await deriveCodexSessionId(firstUser, SECRET);

  assert.equal(first, await deriveCodexSessionId(firstUser, SECRET));
  assert.notEqual(first, await deriveCodexSessionId(secondUser, SECRET));
  assert.doesNotMatch(first, /11111111|22222222/);
  assert.match(first, /^v1_[a-f0-9]{64}$/);
});

test("rotating the identity secret selects a different credential home", async () => {
  const userId = "11111111-1111-4111-8111-111111111111";
  const first = await deriveCodexSessionId(userId, SECRET);
  const rotated = await deriveCodexSessionId(
    userId,
    "fedcba9876543210fedcba9876543210",
  );
  assert.notEqual(first, rotated);
});
