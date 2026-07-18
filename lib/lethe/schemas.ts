import { z } from "zod";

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

export const ExtractionSchema = z.object({
  memories: z.array(
    z.object({
      claim: z.string(),
      detail: z.string(),
      kind: MemoryKindSchema,
      temporalScope: TemporalScopeSchema,
      confidence: z.number(),
      firstSeenAt: z.string().nullable(),
      lastConfirmedAt: z.string().nullable(),
      reviewAt: z.string().nullable(),
      context: z.string().nullable(),
      evidence: z.array(
        z.object({
          excerpt: z.string(),
          observedAt: z.string().nullable(),
          relationship: z.enum([
            "supports",
            "contradicts",
            "supersedes",
            "contextualizes",
          ]),
        }),
      ),
    }),
  ),
  synopsis: z.string(),
});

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
    memoryCandidate: JournalMemoryCandidateSchema.nullable(),
  })
  .strict();

export const InfluenceSchema = z.object({
  memoryId: z.string(),
  direction: z.enum(["toward", "away", "constraint"]),
  importance: z.number(),
  explanation: z.string(),
});

export const RecommendationSchema = z.object({
  title: z.string(),
  summary: z.string(),
  recommendation: z.string(),
  nextSteps: z.array(z.string()),
  uncertainties: z.array(z.string()),
  influences: z.array(InfluenceSchema),
});

export const CrossingReceiptSchema = z.object({
  summary: z.string(),
  sensitivityScore: z.number(),
  changedDimensions: z.array(z.string()),
  divergence: z.string(),
  caveat: z.string(),
});

export const ExtractRequestSchema = z.object({
  title: z.string().max(120).default("Conversation import"),
  text: z.string().min(30).max(50_000),
  sourceDate: z.string().nullable().default(null),
});

const QuestionSchema = z.string().min(8).max(1_000);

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
    question: QuestionSchema,
    memories: z.array(LetheMemorySchema).max(100).optional().default([]),
    journalContext: z.string().trim().min(1).max(20_000).optional(),
    releasedMemoryIds: z.array(z.string()).max(50).optional(),
  })
  .strict();
