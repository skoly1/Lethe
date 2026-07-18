import assert from "node:assert/strict";
import test from "node:test";

import { z } from "zod";

import { parseGenerateRequest } from "../codex-gateway/src/validation.mjs";
import {
  CrossingReceiptSchema,
  ExtractionSchema,
  JournalReflectionSchema,
  RecommendRequestSchema,
  RecommendationSchema,
} from "../lib/lethe/schemas.ts";

const cases = [
  {
    name: "extraction",
    schema: ExtractionSchema,
    valid: { memories: [], synopsis: "No durable memories found." },
    invalid: { memories: [], synopsis: 42 },
  },
  {
    name: "journal reflection",
    schema: JournalReflectionSchema,
    valid: {
      summary: "You paused before taking on a visible responsibility.",
      observation: "The public commitment felt harder than the work itself.",
      lesson: "Your hesitation may be about exposure rather than leadership.",
      nextStep: "Try leading one small meeting and notice what feels difficult.",
      memoryCandidate: null,
    },
    invalid: {
      summary: "You paused before taking on a visible responsibility.",
      observation: "The public commitment felt harder than the work itself.",
      lesson: "Your hesitation may be about exposure rather than leadership.",
      nextStep: "Try leading one small meeting.",
      memoryCandidate: null,
      diagnosis: "Fear of leadership",
    },
  },
  {
    name: "recommendation",
    schema: RecommendationSchema,
    valid: {
      title: "A reversible next step",
      summary: "Try a small experiment.",
      recommendation: "Run it for one week.",
      nextSteps: ["Choose a start date"],
      uncertainties: [],
      influences: [],
    },
    invalid: {
      title: "A reversible next step",
      summary: "Try a small experiment.",
      recommendation: "Run it for one week.",
      nextSteps: "Choose a start date",
      uncertainties: [],
      influences: [],
    },
  },
  {
    name: "crossing receipt",
    schema: CrossingReceiptSchema,
    valid: {
      summary: "The recommendation changed slightly.",
      sensitivityScore: 0.35,
      changedDimensions: ["pace"],
      divergence: "The released preference no longer constrains the pace.",
      caveat: "This is a counterfactual, not a prediction.",
    },
    invalid: {
      summary: "The recommendation changed slightly.",
      sensitivityScore: "high",
      changedDimensions: ["pace"],
      divergence: "The released preference no longer constrains the pace.",
      caveat: "This is a counterfactual, not a prediction.",
    },
  },
];

test("the gateway accepts every Zod schema Lethe sends to Codex", () => {
  for (const contract of cases) {
    const outputSchema = z.toJSONSchema(contract.schema);
    assert.equal(
      outputSchema.$schema,
      "https://json-schema.org/draft/2020-12/schema",
      `${contract.name} should exercise Zod's current schema dialect`,
    );

    const request = parseGenerateRequest({
      instructions: "Return only structured JSON.",
      input: "A representative Lethe request.",
      outputSchema,
    });

    assert.equal(request.validateOutput(contract.valid), true, contract.name);
    assert.equal(request.validateOutput(contract.invalid), false, contract.name);
  }
});

test("a recommendation can use journal context before any memory is approved", () => {
  const request = RecommendRequestSchema.parse({
    question: "What small step should I take next?",
    journalContext: "I felt energized after helping a teammate solve a problem.",
  });

  assert.deepEqual(request.memories, []);
  assert.equal(
    request.journalContext,
    "I felt energized after helping a teammate solve a problem.",
  );
});
