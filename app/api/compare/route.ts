import { NextResponse } from "next/server";
import { generateStructured, getAiErrorResponse } from "@/lib/ai/generate";
import { makeDemoCrossing } from "@/lib/lethe/demo";
import {
  CompareRequestSchema,
  CrossingReceiptSchema,
  LetheMemorySchema,
  RecommendationSchema,
} from "@/lib/lethe/schemas";
import type { LetheMemory, Recommendation } from "@/lib/lethe/types";
import type { Json } from "@/lib/supabase/database.types";
import { getSupabaseServerClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

type CrossingPayload = {
  kept: Recommendation;
  released: Recommendation;
  receipt: {
    summary: string;
    sensitivityScore: number;
    changedDimensions: string[];
    divergence: string;
    caveat: string;
  };
};

type PersistenceResult =
  | { persisted: true; crossingId: string }
  | { persisted: false; crossingId: null };

type AuthoritativeMemoryRow = {
  id: string;
  claim: string;
  detail: string;
  kind: string;
  status: string;
  temporal_scope: string;
  confidence: number;
  first_seen_at: string | null;
  last_confirmed_at: string | null;
  review_at: string | null;
  context: string | null;
  memory_evidence: Array<{
    id: string;
    excerpt: string;
    observed_at: string | null;
    relationship: string;
    sources: { title: string } | null;
  }>;
};

function normaliseAuthoritativeMemories(
  rows: AuthoritativeMemoryRow[],
  requestedIds: string[],
): LetheMemory[] {
  const memoriesById = new Map(
    rows.map((row) => {
      const memory = LetheMemorySchema.parse({
        id: row.id,
        claim: row.claim,
        detail: row.detail,
        kind: row.kind,
        status: row.status,
        temporalScope: row.temporal_scope,
        confidence: Number(row.confidence),
        firstSeenAt: row.first_seen_at,
        lastConfirmedAt: row.last_confirmed_at,
        reviewAt: row.review_at,
        context: row.context,
        evidence: row.memory_evidence.map((evidence) => ({
          id: evidence.id,
          excerpt: evidence.excerpt,
          observedAt: evidence.observed_at,
          relationship: evidence.relationship,
          sourceTitle: evidence.sources?.title ?? "Imported source",
        })),
      });
      return [memory.id, memory] as const;
    }),
  );

  return requestedIds.map((id) => memoriesById.get(id) as LetheMemory);
}

async function persistCrossing(
  question: string,
  result: CrossingPayload,
  releasedMemoryIds: string[],
): Promise<PersistenceResult> {
  try {
    const supabase = await getSupabaseServerClient();
    if (!supabase) return { persisted: false, crossingId: null };

    const { data: auth, error: authError } = await supabase.auth.getUser();
    if (authError || !auth.user) return { persisted: false, crossingId: null };

    const { data: crossingId, error } = await supabase.rpc("record_crossing", {
      p_question: question,
      p_kept: result.kept as unknown as Json,
      p_released: result.released as unknown as Json,
      p_receipt: result.receipt as unknown as Json,
      p_released_memory_ids: releasedMemoryIds,
    });
    if (error || !crossingId) {
      if (error) console.error("Crossing persistence failed", error);
      return { persisted: false, crossingId: null };
    }

    return { persisted: true, crossingId };
  } catch (error) {
    console.error("Crossing persistence failed", error);
    return { persisted: false, crossingId: null };
  }
}

async function generateBranch(
  question: string,
  memories: LetheMemory[],
  branch: "mnemosyne" | "lethe",
) {
  const response = await generateStructured({
    instructions: `You are generating the ${branch} branch of an identity counterfactual. Use only the supplied memories. Do not mention removed memories or assume why they were removed. Treat memories as fallible evidence. Make one concrete recommendation, 2-4 next steps, and name exact memory IDs that influenced the answer. Importance must be between 0 and 1.`,
    input: JSON.stringify({ question, memories }),
    schema: RecommendationSchema,
    schemaName: `lethe_${branch}_branch`,
  });
  return response.output;
}

async function generateCrossing(
  question: string,
  allMemories: LetheMemory[],
  releasedMemoryIds: string[],
): Promise<CrossingPayload> {
  const activeMemories = allMemories.filter((memory) => memory.status !== "released");
  const releasedMemories = activeMemories.filter(
    (memory) => !releasedMemoryIds.includes(memory.id),
  );

  const [kept, released] = await Promise.all([
    generateBranch(question, activeMemories, "mnemosyne"),
    generateBranch(question, releasedMemories, "lethe"),
  ]);

  const receiptResponse = await generateStructured({
    instructions: `Compare two recommendations produced from different memory profiles. Explain what changed and why without claiming causality beyond the supplied branches. Sensitivity is 0-100. The caveat must remind the user that releasing memory is a reversible counterfactual, not proof that the memory is false.`,
    input: JSON.stringify({
      question,
      releasedMemoryIds,
      kept: kept as Recommendation,
      released: released as Recommendation,
    }),
    schema: CrossingReceiptSchema,
    schemaName: "lethe_crossing_receipt",
  });

  return { kept, released, receipt: receiptResponse.output };
}

export async function POST(request: Request) {
  const parsed = CompareRequestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: "The crossing request is invalid. Choose either a demo or live memory profile." },
      { status: 400 },
    );
  }

  if (parsed.data.demo && !parsed.data.useAi) {
    const demo = makeDemoCrossing(
      parsed.data.releasedMemoryIds,
      parsed.data.question,
    );
    return NextResponse.json({ ...demo, persisted: false, crossingId: null });
  }

  if (parsed.data.demo) {
    try {
      const result = await generateCrossing(
        parsed.data.question,
        parsed.data.memories,
        parsed.data.releasedMemoryIds,
      );
      return NextResponse.json({ ...result, mode: "live", persisted: false, crossingId: null });
    } catch (error) {
      console.error("Lethe sample-profile crossing failed", error);
      const response = getAiErrorResponse(error, "The crossing could not be completed.");
      return NextResponse.json(response.body, { status: response.status });
    }
  }

  let memories: LetheMemory[];
  const supabase = await getSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json(
      { error: "Live crossings are unavailable because Supabase is not configured." },
      { status: 503 },
    );
  }

  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError || !auth.user) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  }

  const { data, error } = await supabase
    .from("memories")
    .select(
      "id, claim, detail, kind, status, temporal_scope, confidence, first_seen_at, last_confirmed_at, review_at, context, memory_evidence(id, excerpt, observed_at, relationship, sources(title))",
    )
    .eq("user_id", auth.user.id)
    .in("id", parsed.data.memoryIds);

  if (error) {
    console.error("Authoritative memory lookup failed", error);
    return NextResponse.json({ error: "The memory profile could not be loaded." }, { status: 502 });
  }
  if (!data || data.length !== parsed.data.memoryIds.length) {
    return NextResponse.json(
      { error: "One or more memories are missing or are not available to this account." },
      { status: 404 },
    );
  }

  try {
    memories = normaliseAuthoritativeMemories(
      data as unknown as AuthoritativeMemoryRow[],
      parsed.data.memoryIds,
    );
  } catch (error) {
    console.error("Authoritative memory validation failed", error);
    return NextResponse.json({ error: "The saved memory profile is invalid." }, { status: 502 });
  }

  try {
    const result = await generateCrossing(
      parsed.data.question,
      memories,
      parsed.data.releasedMemoryIds,
    );
    const persistence = await persistCrossing(
      parsed.data.question,
      result,
      parsed.data.releasedMemoryIds,
    );

    return NextResponse.json({
      ...result,
      mode: "live",
      ...persistence,
    });
  } catch (error) {
    console.error("Lethe crossing failed", error);
    const response = getAiErrorResponse(error, "The crossing could not be completed.");
    return NextResponse.json(response.body, { status: response.status });
  }
}
