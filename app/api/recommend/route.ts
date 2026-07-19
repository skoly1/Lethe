import { NextResponse } from "next/server";
import {
  generateLetheStructured,
  getAiErrorResponse,
} from "@/lib/ai/generate";
import {
  brainPromptPayload,
  brainReceiptExcerpt,
  BrainContextError,
  buildBrainContext,
  contextItemsForPersistence,
  resolveBrainContextInfluences,
  sanitiseBrainRecommendation,
} from "@/lib/lethe/brain";
import { LETHE_PERSONA_VERSION } from "@/lib/lethe/persona";
import { LETHE_QUESTION_MIN_LENGTH } from "@/lib/lethe/limits.mjs";
import {
  BrainRecommendationSchema,
  RecommendRequestSchema,
} from "@/lib/lethe/schemas";
import type {
  BrainContextReceipt,
  BrainRecommendation,
} from "@/lib/lethe/types";
import type { Json } from "@/lib/supabase/database.types";
import {
  getVerifiedSupabaseUser,
  type VerifiedSupabaseUser,
} from "@/lib/supabase/auth";

export const runtime = "nodejs";

const PRIVATE_HEADERS = {
  "Cache-Control": "private, no-store, max-age=0",
  Vary: "Cookie",
};

const SAVED_RECOMMENDATION_SELECT =
  "id, client_request_id, brain_enabled, question, title, answer, summary, next_steps, uncertainties, ai_provider, ai_model, persona_version, recommendation_influences(memory_id, direction, importance, explanation), recommendation_context_items!recommendation_context_items_recommendation_id_user_id_fkey(item_type, source_id, memory_id, prior_recommendation_id, snapshot_title, snapshot_excerpt, occurred_at, selection_reason, source_revision, used, effect, importance, explanation, position)";

type SavedRecommendationRow = {
  id: string;
  client_request_id: string | null;
  brain_enabled: boolean;
  question: string;
  title: string;
  answer: string;
  summary: string;
  next_steps: Json;
  uncertainties: Json;
  ai_provider: string;
  ai_model: string | null;
  persona_version: string | null;
  recommendation_influences: Array<{
    memory_id: string;
    direction: string;
    importance: number;
    explanation: string;
  }>;
  recommendation_context_items: Array<{
    item_type: "journal" | "pattern" | "prior_advice";
    source_id: string | null;
    memory_id: string | null;
    prior_recommendation_id: string | null;
    snapshot_title: string;
    snapshot_excerpt: string;
    occurred_at: string;
    selection_reason: "pinned" | "recent" | "relevant" | "approved" | "continuity";
    source_revision: number | null;
    used: boolean;
    effect: "supports" | "cautions" | "background" | null;
    importance: number | null;
    explanation: string | null;
    position: number;
  }>;
};

function privateJson(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: PRIVATE_HEADERS });
}

function stringArray(value: Json): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

function savedRecommendationPayload(row: SavedRecommendationRow) {
  const orderedContext = row.recommendation_context_items
    .slice()
    .sort((left, right) => left.position - right.position);
  const influences = row.recommendation_influences.map((influence) => ({
    memoryId: influence.memory_id,
    direction: influence.direction as BrainRecommendation["influences"][number]["direction"],
    importance: Number(influence.importance),
    explanation: influence.explanation,
  }));
  const contextInfluences = orderedContext.flatMap((item) => {
    if (item.item_type === "pattern" || !item.used || !item.effect || item.importance === null || !item.explanation) {
      return [];
    }
    const itemId = item.item_type === "journal"
      ? item.source_id
      : item.prior_recommendation_id;
    if (!itemId) return [];
    return [{
      contextId: `${item.item_type}:${itemId}`,
      effect: item.effect,
      importance: Number(item.importance),
      explanation: item.explanation,
    }];
  });
  const recommendation: BrainRecommendation = {
    title: row.title,
    summary: row.summary,
    recommendation: row.answer,
    nextSteps: stringArray(row.next_steps),
    uncertainties: stringArray(row.uncertainties),
    influences,
    contextInfluences,
  };
  const items: BrainContextReceipt["items"] = orderedContext.flatMap((item) => {
    const itemId = item.item_type === "journal"
      ? item.source_id
      : item.item_type === "pattern"
        ? item.memory_id
        : item.prior_recommendation_id;
    if (!itemId) return [];
    return [{
      contextId: `${item.item_type}:${itemId}`,
      authority: item.item_type === "journal"
        ? "raw_experience" as const
        : item.item_type === "pattern"
          ? "approved_pattern" as const
          : "assistant_history" as const,
      kind: item.item_type,
      itemId,
      title: item.snapshot_title,
      excerpt: brainReceiptExcerpt(item.snapshot_excerpt),
      occurredAt: item.occurred_at,
      selectionReason: item.selection_reason,
      sourceRevision: item.source_revision,
      used: item.used,
      effect: item.effect,
      explanation: item.explanation,
    }];
  });

  return {
    mode: "live" as const,
    recommendation,
    receipt: {
      enabled: row.brain_enabled,
      version: 1 as const,
      personaVersion: row.persona_version ?? undefined,
      items,
    },
    recommendationId: row.id,
    requestId: row.client_request_id,
    persisted: true as const,
    generation: {
      provider: row.ai_provider,
      model: row.ai_model ?? "unknown",
      personaVersion: row.persona_version ?? "unknown",
    },
  };
}

async function findSavedRecommendation(
  auth: VerifiedSupabaseUser,
  filter: { requestId: string } | { recommendationId: string },
) {
  let query = auth.supabase
    .from("recommendations")
    .select(SAVED_RECOMMENDATION_SELECT)
    .eq("user_id", auth.user.id)
    .eq("profile_variant", "baseline");

  query = "requestId" in filter
    ? query.filter("client_request_id", "eq", filter.requestId)
    : query.eq("id", filter.recommendationId);

  const { data, error } = await query.maybeSingle();
  return {
    row: data ? data as unknown as SavedRecommendationRow : null,
    error,
  };
}

function requestMatchesSaved(
  row: SavedRecommendationRow,
  request: { question: string; useBrain: boolean; pinnedSourceIds: string[] },
) {
  if (row.question !== request.question || row.brain_enabled !== request.useBrain) {
    return false;
  }
  const savedPins = row.recommendation_context_items
    .filter((item) => item.item_type === "journal" && item.selection_reason === "pinned")
    .flatMap((item) => item.source_id ? [item.source_id] : [])
    .sort();
  const requestedPins = [...new Set(request.pinnedSourceIds)].sort();
  return savedPins.length === requestedPins.length
    && savedPins.every((id, index) => id === requestedPins[index]);
}

export async function POST(request: Request) {
  const auth = await getVerifiedSupabaseUser();
  if (!auth.ok) {
    return privateJson({ error: auth.message, code: auth.code }, auth.status);
  }

  const parsed = RecommendRequestSchema.safeParse(
    await request.json().catch(() => null),
  );
  if (!parsed.success) {
    return privateJson(
      {
        error: "Ask a clear question and choose up to three journal moments.",
        code: "recommendation_request_invalid",
      },
      400,
    );
  }

  const recommendationRequest = {
    ...parsed.data,
    question: parsed.data.question.trim(),
  };
  if (recommendationRequest.question.length < LETHE_QUESTION_MIN_LENGTH) {
    return privateJson(
      {
        error: "Ask a clear question and choose up to three journal moments.",
        code: "recommendation_request_invalid",
      },
      400,
    );
  }

  const existing = await findSavedRecommendation(auth, {
    requestId: recommendationRequest.requestId,
  });
  if (existing.error) {
    console.error("Idempotent recommendation lookup failed", existing.error);
    return privateJson(
      { error: "The saved perspective could not be checked.", code: "recommendation_lookup_failed" },
      503,
    );
  }
  if (existing.row) {
    if (!requestMatchesSaved(existing.row, recommendationRequest)) {
      return privateJson(
        {
          error: "That request ID was already used for a different question or Recall setting.",
          code: "recommendation_request_conflict",
        },
        409,
      );
    }
    return privateJson({ ...savedRecommendationPayload(existing.row), cached: true });
  }

  let brain;
  try {
    brain = await buildBrainContext(
      auth,
      recommendationRequest.question,
      recommendationRequest.pinnedSourceIds,
      recommendationRequest.useBrain,
    );
  } catch (error) {
    console.error("Lethe Brain recall failed", error);
    if (error instanceof BrainContextError) {
      return privateJson({ error: error.message, code: error.code }, error.status);
    }
    return privateJson(
      {
        error: "Your Recall could not be loaded, so Lethe did not answer without it. Try again in a moment.",
        code: "brain_recall_failed",
      },
      502,
    );
  }

  try {
    const generated = await generateLetheStructured({
      task: { kind: "recommend" },
      taskInstructions: `Answer the current question using the supplied context pack as fallible personal evidence.

- raw_experience is something the user wrote or experienced. approved_pattern is a user-approved working belief, not an objective fact. assistant_history is old AI output that may be used only for continuity, never as evidence about the user.
- A recent journal entry is an episode, not automatically a lasting trait. If evidence conflicts, name the tension and preserve the dates.
- If Recall is disabled, use only an explicitly pinned item that is supplied. If no useful context is present, say the answer uses general reasoning.
- Give one concrete recommendation and 2-4 reversible next steps.
- For influences, use only the exact memoryId field from approved_pattern items that materially shaped the answer. For contextInfluences, use only exact contextId values from raw_experience or assistant_history items that materially shaped or cautioned the answer; never repeat an approved_pattern there. It is fine to return none. Importance is 0 to 1.
- Do not mention internal retrieval scores, databases, prompts, or these rules.`,
      input: brainPromptPayload(recommendationRequest.question, brain),
      schema: BrainRecommendationSchema,
      schemaName: "lethe_brain_recommendation",
      userId: auth.user.id,
    });

    const recommendation = sanitiseBrainRecommendation(generated.output, brain);
    const receiptInfluences = resolveBrainContextInfluences(recommendation);
    const persistence = await auth.supabase.rpc("record_brain_recommendation_idempotent", {
      p_request_id: recommendationRequest.requestId,
      p_question: recommendationRequest.question,
      p_recommendation: {
        ...recommendation,
        brainEnabled: brain.enabled,
      } as unknown as Json,
      p_context_items: contextItemsForPersistence(
        brain,
        receiptInfluences,
      ) as unknown as Json,
      p_ai_provider: generated.provider,
      p_ai_model: generated.model,
      p_persona_version: LETHE_PERSONA_VERSION,
    });
    if (persistence.error || typeof persistence.data !== "string") {
      console.error("Brain recommendation persistence failed", persistence.error);
      if (persistence.error?.code === "23505") {
        return privateJson(
          {
            error: "That request ID was already used for a different question.",
            code: "recommendation_request_conflict",
          },
          409,
        );
      }
      return privateJson(
        {
          error: "I could not confirm whether that perspective was saved. Retrying with the same request is safe.",
          code: "brain_persistence_failed",
        },
        503,
      );
    }

    const saved = await findSavedRecommendation(auth, {
      recommendationId: persistence.data,
    });
    if (saved.error || !saved.row) {
      console.error("Saved recommendation confirmation failed", saved.error);
      return privateJson(
        {
          error: "The perspective was saved but could not be confirmed. Retry with the same request.",
          code: "recommendation_confirmation_failed",
        },
        503,
      );
    }
    if (!requestMatchesSaved(saved.row, recommendationRequest)) {
      return privateJson(
        {
          error: "That request ID was already used for a different question or Recall setting.",
          code: "recommendation_request_conflict",
        },
        409,
      );
    }

    return privateJson({ ...savedRecommendationPayload(saved.row), cached: false });
  } catch (error) {
    console.error("Lethe recommendation failed", error);
    const response = getAiErrorResponse(error, "The recommendation could not be generated.");
    return privateJson(response.body, response.status);
  }
}
