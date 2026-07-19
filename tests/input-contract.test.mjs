import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  LETHE_IMPORT_MIN_LENGTH,
  LETHE_QUESTION_MIN_LENGTH,
} from "../lib/lethe/limits.mjs";
import {
  ExtractRequestSchema,
  RecommendRequestSchema,
} from "../lib/lethe/schemas.ts";

const REQUEST_ID = "11111111-1111-4111-8111-111111111111";

test("client and API share one minimum length for Lethe questions", () => {
  assert.equal(LETHE_QUESTION_MIN_LENGTH, 8);
  assert.equal(
    RecommendRequestSchema.safeParse({
      requestId: REQUEST_ID,
      question: "x".repeat(LETHE_QUESTION_MIN_LENGTH - 1),
    }).success,
    false,
  );
  assert.equal(
    RecommendRequestSchema.safeParse({
      requestId: REQUEST_ID,
      question: "x".repeat(LETHE_QUESTION_MIN_LENGTH),
    }).success,
    true,
  );
});

test("recommendation retries require a UUID operation id", () => {
  assert.equal(
    RecommendRequestSchema.safeParse({
      question: "What should I try next?",
    }).success,
    false,
  );
  assert.equal(
    RecommendRequestSchema.safeParse({
      requestId: "not-a-uuid",
      question: "What should I try next?",
    }).success,
    false,
  );
  assert.equal(
    RecommendRequestSchema.safeParse({
      requestId: REQUEST_ID,
      question: "What should I try next?",
    }).success,
    true,
  );
});

test("client and API share one minimum length for imported notes", () => {
  assert.equal(LETHE_IMPORT_MIN_LENGTH, 30);
  assert.equal(
    ExtractRequestSchema.safeParse({
      text: "x".repeat(LETHE_IMPORT_MIN_LENGTH - 1),
    }).success,
    false,
  );
  assert.equal(
    ExtractRequestSchema.safeParse({
      text: "x".repeat(LETHE_IMPORT_MIN_LENGTH),
    }).success,
    true,
  );
});

test("browser controls use the shared limits and named dialogs", async () => {
  const source = await readFile(
    new URL("../components/lethe-app.tsx", import.meta.url),
    "utf8",
  );

  assert.match(source, /question\.length < LETHE_QUESTION_MIN_LENGTH/);
  assert.match(source, /text\.trim\(\)\.length < LETHE_IMPORT_MIN_LENGTH/);
  assert.match(source, /aria-labelledby="import-dialog-title"/);
  assert.match(source, /aria-labelledby="ai-connection-title"/);
});
