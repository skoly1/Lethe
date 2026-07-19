import { z } from "zod";
import {
  LETHE_IMPORT_MIN_LENGTH,
  LETHE_QUESTION_MIN_LENGTH,
} from "./limits.mjs";

export const MemoryKindSchema = z.enum([
  "preference",
  "aversion",
  "identity",
  "constraint",
  "habit",
  "goal",
  "relationship",
  "context",
]);

export const TemporalScopeSchema = z.enum([
  "enduring",
  "seasonal",
  "situational",
  "unknown",
]);

export const MemoryStatusSchema = z.enum([
  "active",
  "contextualized",
  "released",
  "rewritten",
]);

export const EvidenceSchema = z
  .object({
    id: z.string().min(1).max(200),
    excerpt: z.string().min(1).max(1_500),
    observedAt: z.string().nullable(),
    relationship: z.enum([
      "supports",
      "contradicts",
      "supersedes",
      "contextualizes",
    ]),
    sourceTitle: z.string().min(1).max(160),
  })
  .strict();

export const LetheMemorySchema = z
  .object({
    id: z.string().min(1).max(200),
    claim: z.string().min(1).max(600),
    detail: z.string().max(2_000),
    kind: MemoryKindSchema,
    status: MemoryStatusSchema,
    temporalScope: TemporalScopeSchema,
    confidence: z.number().min(0).max(1),
    firstSeenAt: z.string().nullable(),
    lastConfirmedAt: z.string().nullable(),
    reviewAt: z.string().nullable(),
    context: z.string().max(2_000).nullable(),
    evidence: z.array(EvidenceSchema).max(100),
  })
  .strict();

export const ExtractionSchema = z
  .object({
    memories: z
      .array(
        z
          .object({
            claim: z.string().min(1).max(600),
            detail: z.string().max(2_000),
            kind: MemoryKindSchema,
            temporalScope: TemporalScopeSchema,
            confidence: z.number().min(0).max(1),
            firstSeenAt: z.iso.date().nullable(),
            lastConfirmedAt: z.iso.date().nullable(),
            reviewAt: z.iso.date().nullable(),
            context: z.string().max(2_000).nullable(),
            evidence: z
              .array(
                z
                  .object({
                    excerpt: z.string().min(1).max(1_500),
                    observedAt: z.iso.date().nullable(),
                    relationship: z.enum([
                      "supports",
                      "contradicts",
                      "supersedes",
                      "contextualizes",
                    ]),
                  })
                  .strict(),
              )
              .min(1)
              .max(10),
          })
          .strict(),
      )
      .max(40),
    synopsis: z.string().max(2_000),
  })
  .strict();

export const JournalMemoryCandidateSchema = z
  .object({
    claim: z.string().min(1).max(600),
    detail: z.string().max(2_000),
    kind: MemoryKindSchema,
    temporalScope: TemporalScopeSchema,
    confidence: z.number().min(0).max(1),
    firstSeenAt: z.iso.date().nullable(),
    lastConfirmedAt: z.iso.date().nullable(),
    reviewAt: z.iso.date().nullable(),
    context: z.string().max(2_000).nullable(),
    evidence: z
      .array(
        z
          .object({
            excerpt: z.string().min(1).max(1_500),
            observedAt: z.iso.date().nullable(),
            relationship: z.enum([
              "supports",
              "contradicts",
              "supersedes",
              "contextualizes",
            ]),
          })
          .strict(),
      )
      .min(1)
      .max(10),
  })
  .strict();

export const JournalReflectionSchema = z
  .object({
    summary: z.string().min(1).max(600),
    observation: z.string().min(1).max(1_000),
    lesson: z.string().min(1).max(1_000),
    nextStep: z.string().min(1).max(500),
    contextInfluences: z
      .array(
        z
          .object({
            contextId: z.string().min(1).max(240),
            effect: z.enum(["supports", "cautions", "background"]),
            importance: z.number().min(0).max(1),
            explanation: z.string().min(1).max(600),
          })
          .strict(),
      )
      .max(12),
    memoryCandidate: JournalMemoryCandidateSchema.nullable(),
  })
  .strict();

// Structured-output schemas must keep every property required. Older stored
// reflections predate contextInfluences, so tolerate only that historical
// omission at the persistence boundary rather than weakening the AI contract.
export const StoredJournalReflectionSchema = z.preprocess((value) => {
  if (
    value
    && typeof value === "object"
    && !Array.isArray(value)
    && !("contextInfluences" in value)
  ) {
    return { ...value, contextInfluences: [] };
  }
  return value;
}, JournalReflectionSchema);

export const InfluenceSchema = z.object({
  memoryId: z.string().min(1).max(200),
  direction: z.enum(["toward", "away", "constraint"]),
  importance: z.number().min(0).max(1),
  explanation: z.string().min(1).max(600),
}).strict();

export const RecommendationSchema = z.object({
  title: z.string().min(1).max(240),
  summary: z.string().min(1).max(3_000),
  recommendation: z.string().min(1).max(20_000),
  nextSteps: z.array(z.string().min(1).max(2_000)).min(2).max(4),
  uncertainties: z.array(z.string().min(1).max(2_000)).max(10),
  influences: z.array(InfluenceSchema).max(100),
}).strict();

export const BrainContextInfluenceSchema = z
  .object({
    contextId: z.string().min(1).max(240),
    effect: z.enum(["supports", "cautions", "background"]),
    importance: z.number().min(0).max(1),
    explanation: z.string().min(1).max(600),
  })
  .strict();

export const BrainRecommendationSchema = RecommendationSchema.extend({
  contextInfluences: z.array(BrainContextInfluenceSchema).max(12),
}).strict();

export const BrainReceiptItemSchema = z
  .object({
    contextId: z.string().min(1).max(240),
    authority: z.enum(["raw_experience", "approved_pattern", "assistant_history"]),
    kind: z.enum(["journal", "pattern", "prior_advice"]),
    itemId: z.string().uuid(),
    title: z.string().min(1).max(600),
    excerpt: z.string().min(1).max(6_000),
    occurredAt: z.string().nullable(),
    selectionReason: z.enum(["pinned", "recent", "relevant", "approved", "continuity"]),
    sourceRevision: z.number().int().positive().nullable(),
    used: z.boolean().optional().default(false),
    effect: z.enum(["supports", "cautions", "background"]).nullable(),
    explanation: z.string().max(600).nullable(),
  })
  .strict();

export const BrainContextReceiptSchema = z
  .object({
    enabled: z.boolean(),
    version: z.literal(1),
    personaVersion: z.string().min(1).max(80).optional(),
    items: z.array(BrainReceiptItemSchema).max(32),
  })
  .strict();

export const CrossingReceiptSchema = z.object({
  summary: z.string(),
  sensitivityScore: z.number(),
  changedDimensions: z.array(z.string()),
  divergence: z.string(),
  caveat: z.string(),
});

export const ExtractRequestSchema = z.object({
  title: z.string().max(120).default("Conversation import"),
  text: z.string().min(LETHE_IMPORT_MIN_LENGTH).max(50_000),
  sourceDate: z.string().nullable().default(null),
});

const QuestionSchema = z.string().min(LETHE_QUESTION_MIN_LENGTH).max(1_000);

const DemoCompareRequestSchema = z
  .object({
    demo: z.literal(true),
    useAi: z.boolean().optional().default(false),
    question: QuestionSchema,
    memories: z.array(LetheMemorySchema).min(1).max(100),
    releasedMemoryIds: z.array(z.string().min(1).max(200)).max(50),
  })
  .strict()
  .superRefine((value, context) => {
    const memoryIds = new Set(value.memories.map((memory) => memory.id));
    if (memoryIds.size !== value.memories.length) {
      context.addIssue({
        code: "custom",
        message: "Memory IDs must be unique.",
        path: ["memories"],
      });
    }
    if (value.releasedMemoryIds.some((id) => !memoryIds.has(id))) {
      context.addIssue({
        code: "custom",
        message: "Released memories must be part of the supplied demo profile.",
        path: ["releasedMemoryIds"],
      });
    }
  });

const LiveCompareRequestSchema = z
  .object({
    demo: z.literal(false),
    question: QuestionSchema,
    memoryIds: z.array(z.string().uuid()).min(1).max(100),
    releasedMemoryIds: z.array(z.string().uuid()).max(50),
  })
  .strict()
  .superRefine((value, context) => {
    const memoryIds = new Set(value.memoryIds);
    if (memoryIds.size !== value.memoryIds.length) {
      context.addIssue({
        code: "custom",
        message: "Memory IDs must be unique.",
        path: ["memoryIds"],
      });
    }
    if (value.releasedMemoryIds.some((id) => !memoryIds.has(id))) {
      context.addIssue({
        code: "custom",
        message: "Released memories must be part of the active profile.",
        path: ["releasedMemoryIds"],
      });
    }
  });

export const CompareRequestSchema = z.discriminatedUnion("demo", [
  DemoCompareRequestSchema,
  LiveCompareRequestSchema,
]);

export const RecommendRequestSchema = z
  .object({
    requestId: z.string().uuid(),
    question: QuestionSchema,
    pinnedSourceIds: z.array(z.string().uuid()).max(3).optional().default([]),
    useBrain: z.boolean().optional().default(true),
  })
  .strict();
