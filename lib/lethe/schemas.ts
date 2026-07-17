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

export const CompareRequestSchema = z.object({
  question: z.string().min(8).max(1_000),
  memories: z.array(z.unknown()).min(1).max(100),
  releasedMemoryIds: z.array(z.string()).max(50),
});
