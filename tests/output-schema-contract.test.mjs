import assert from "node:assert/strict";
import test from "node:test";

import { z } from "zod";

import { parseGenerateRequest } from "../codex-gateway/src/validation.mjs";
import {
  contextItemsForPersistence,
  resolveBrainContextInfluences,
  sanitiseBrainRecommendation,
} from "../lib/lethe/brain.ts";
import {
  BrainRecommendationSchema,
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
    name: "brain recommendation",
    schema: BrainRecommendationSchema,
    valid: {
      title: "A reversible next step",
      summary: "Try a small experiment.",
      recommendation: "Run it for one week.",
      nextSteps: ["Choose a start date", "Review the result"],
      uncertainties: [],
      influences: [],
      contextInfluences: [
        {
          contextId: "journal:8e0c0d7d-4c47-4d20-aeb0-cbdf7d677f5e",
          effect: "background",
          importance: 0.4,
          explanation: "A similar recent moment provides context.",
        },
      ],
    },
    invalid: {
      title: "A reversible next step",
      summary: "Try a small experiment.",
      recommendation: "Run it for one week.",
      nextSteps: ["Choose a start date", "Review the result"],
      uncertainties: [],
      influences: [],
      contextInfluences: [{ contextId: "invented", effect: "certain", importance: 2 }],
    },
  },
  {
    name: "journal reflection",
    schema: JournalReflectionSchema,
    valid: {
      summary: "You paused before taking on a visible responsibility.",
      observation: "The public commitment felt harder than the work itself.",
      lesson: "Your hesitation may be about exposure rather than leadership.",
      nextStep: "Try leading one small meeting and notice what feels difficult.",
      contextInfluences: [],
      memoryCandidate: null,
    },
    invalid: {
      summary: "You paused before taking on a visible responsibility.",
      observation: "The public commitment felt harder than the work itself.",
      lesson: "Your hesitation may be about exposure rather than leadership.",
      nextStep: "Try leading one small meeting.",
      contextInfluences: [],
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
      nextSteps: ["Choose a start date", "Review the result"],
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

test("a recommendation asks the server brain for context instead of trusting browser data", () => {
  const request = RecommendRequestSchema.parse({
    requestId: "11111111-1111-4111-8111-111111111111",
    question: "What small step should I take next?",
    pinnedSourceIds: ["8e0c0d7d-4c47-4d20-aeb0-cbdf7d677f5e"],
  });

  assert.deepEqual(request.pinnedSourceIds, [
    "8e0c0d7d-4c47-4d20-aeb0-cbdf7d677f5e",
  ]);
  assert.equal(request.useBrain, true);
  assert.throws(
    () => RecommendRequestSchema.parse({
      question: "What small step should I take next?",
      memories: [],
      journalContext: "Browser-supplied private context must not be trusted.",
    }),
  );
});

test("approved pattern influence and visible provenance use one canonical signal", () => {
  const pack = {
    enabled: true,
    items: [
      {
        contextId: "pattern:8e0c0d7d-4c47-4d20-aeb0-cbdf7d677f5e",
        authority: "approved_pattern",
        kind: "pattern",
        itemId: "8e0c0d7d-4c47-4d20-aeb0-cbdf7d677f5e",
        title: "I protect time for focused work",
        text: "I protect time for focused work.",
        occurredAt: "2026-07-19T00:00:00Z",
        selectionReason: "approved",
        score: 0.8,
        sourceRevision: null,
      },
      {
        contextId: "journal:9e0c0d7d-4c47-4d20-aeb0-cbdf7d677f5e",
        authority: "raw_experience",
        kind: "journal",
        itemId: "9e0c0d7d-4c47-4d20-aeb0-cbdf7d677f5e",
        title: "A focused morning",
        text: "I finished the hard part before noon.",
        occurredAt: "2026-07-19T00:00:00Z",
        selectionReason: "relevant",
        score: 0.7,
        sourceRevision: 1,
      },
    ],
  };
  const recommendation = sanitiseBrainRecommendation({
    title: "Protect one morning",
    summary: "Use a small trial.",
    recommendation: "Reserve one focused morning.",
    nextSteps: ["Choose a morning", "Review the result"],
    uncertainties: [],
    influences: [{
      memoryId: "8e0c0d7d-4c47-4d20-aeb0-cbdf7d677f5e",
      direction: "toward",
      importance: 0.8,
      explanation: "The approved pattern supports a protected trial.",
    }],
    contextInfluences: [
      {
        contextId: "pattern:8e0c0d7d-4c47-4d20-aeb0-cbdf7d677f5e",
        effect: "background",
        importance: 0.1,
        explanation: "This contradictory duplicate must be discarded.",
      },
      {
        contextId: "journal:9e0c0d7d-4c47-4d20-aeb0-cbdf7d677f5e",
        effect: "supports",
        importance: 0.7,
        explanation: "The journal moment shows the trial has worked once.",
      },
    ],
  }, pack);

  assert.deepEqual(
    recommendation.contextInfluences.map((item) => item.contextId),
    ["journal:9e0c0d7d-4c47-4d20-aeb0-cbdf7d677f5e"],
  );

  const resolved = resolveBrainContextInfluences(recommendation);
  const persisted = contextItemsForPersistence(pack, resolved);
  const pattern = persisted.find((item) => item.itemType === "pattern");
  assert.equal(pattern?.used, true);
  assert.equal(pattern?.effect, "supports");
  assert.equal(pattern?.importance, 0.8);
  assert.equal(pattern?.explanation, "The approved pattern supports a protected trial.");
});
