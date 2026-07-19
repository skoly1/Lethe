import { NextResponse } from "next/server";
import type {
  BrainContextReceipt,
  BrainRecommendation,
} from "@/lib/lethe/types";
import type { Json } from "@/lib/supabase/database.types";
import { brainReceiptExcerpt } from "@/lib/lethe/brain";
import { getVerifiedSupabaseUser } from "@/lib/supabase/auth";

export const runtime = "nodejs";

const PRIVATE_HEADERS = {
  "Cache-Control": "private, no-store, max-age=0",
  Vary: "Cookie",
};

type AdviceRow = {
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
  created_at: string;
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

function stringArray(value: Json): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

function historyItem(row: AdviceRow) {
  const influences = row.recommendation_influences.map((influence) => ({
    memoryId: influence.memory_id,
    direction: influence.direction as BrainRecommendation["influences"][number]["direction"],
    importance: Number(influence.importance),
    explanation: influence.explanation,
  }));
  const orderedContext = row.recommendation_context_items
    .slice()
    .sort((left, right) => left.position - right.position);
  const recommendation: BrainRecommendation = {
    title: row.title,
    summary: row.summary,
    recommendation: row.answer,
    nextSteps: stringArray(row.next_steps),
    uncertainties: stringArray(row.uncertainties),
    influences,
    contextInfluences: orderedContext.flatMap((item) => {
      if (item.item_type === "pattern") return [];
      const itemId = item.item_type === "journal"
        ? item.source_id
        : item.prior_recommendation_id;
      if (!itemId || !item.used || !item.effect || item.importance === null || !item.explanation) {
        return [];
      }
      return [{
        contextId: `${item.item_type}:${itemId}`,
        effect: item.effect,
        importance: Number(item.importance),
        explanation: item.explanation,
      }];
    }),
  };

  const contextItems: BrainContextReceipt["items"] = orderedContext
    .flatMap((item) => {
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
    id: row.id,
    question: row.question,
    recommendation,
    receipt: {
      enabled: row.brain_enabled,
      version: 1,
      personaVersion: row.persona_version ?? undefined,
      items: contextItems,
    } satisfies BrainContextReceipt,
    createdAt: row.created_at,
    requestId: row.client_request_id,
    generation: {
      provider: row.ai_provider,
      model: row.ai_model ?? "unknown",
      personaVersion: row.persona_version ?? "unknown",
    },
    persisted: true,
  };
}

export async function GET() {
  const auth = await getVerifiedSupabaseUser();
  if (!auth.ok) {
    return NextResponse.json(
      { error: auth.message, code: auth.code },
      { status: auth.status, headers: PRIVATE_HEADERS },
    );
  }

  const { data, error } = await auth.supabase
    .from("recommendations")
    .select("id, client_request_id, brain_enabled, question, title, answer, summary, next_steps, uncertainties, ai_provider, ai_model, persona_version, created_at, recommendation_influences(memory_id, direction, importance, explanation), recommendation_context_items!recommendation_context_items_recommendation_id_user_id_fkey(item_type, source_id, memory_id, prior_recommendation_id, snapshot_title, snapshot_excerpt, occurred_at, selection_reason, source_revision, used, effect, importance, explanation, position)")
    .eq("user_id", auth.user.id)
    .eq("profile_variant", "baseline")
    .order("created_at", { ascending: false })
    .limit(30);

  if (error) {
    console.error("Brain advice history lookup failed", error);
    return NextResponse.json(
      { error: "Past advice could not be loaded.", code: "advice_history_load_failed" },
      { status: 500, headers: PRIVATE_HEADERS },
    );
  }

  return NextResponse.json(
    { advice: (data ?? []).map((row) => historyItem(row as unknown as AdviceRow)) },
    { headers: PRIVATE_HEADERS },
  );
}
