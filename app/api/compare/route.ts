import { NextResponse } from "next/server";
import { zodTextFormat } from "openai/helpers/zod";
import { makeDemoCrossing } from "@/lib/lethe/demo";
import {
  CompareRequestSchema,
  CrossingReceiptSchema,
  LetheMemorySchema,
  RecommendationSchema,
} from "@/lib/lethe/schemas";
import type { LetheMemory, Recommendation } from "@/lib/lethe/types";
import { getOpenAIClient, getOpenAIModel } from "@/lib/openai";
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
  const openai = getOpenAIClient();
  if (!openai) throw new Error("OpenAI is not configured");

  const response = await openai.responses.parse({
    model: getOpenAIModel(),
    store: false,
    instructions: `You are generating the ${branch} branch of an identity counterfactual. Use only the supplied memories. Do not mention removed memories or assume why they were removed. Treat memories as fallible evidence. Make one concrete recommendation, 2-4 next steps, and name exact memory IDs that influenced the answer. Importance must be between 0 and 1.`,
    input: [
      {
        role: "user",
        content: [{ type: "input_text", text: JSON.stringify({ question, memories }) }],
      },
    ],
    text: { format: zodTextFormat(RecommendationSchema, `lethe_${branch}_branch`) },
  });
  if (!response.output_parsed) throw new Error(`No ${branch} branch returned`);
  return response.output_parsed;
}

async function generateCrossing(
  question: string,
  allMemories: LetheMemory[],
  releasedMemoryIds: string[],
): Promise<CrossingPayload> {
  const openai = getOpenAIClient();
  if (!openai) throw new Error("OpenAI is not configured");

  const activeMemories = allMemories.filter((memory) => memory.status !== "released");
  const releasedMemories = activeMemories.filter(
    (memory) => !releasedMemoryIds.includes(memory.id),
  );

  const [kept, released] = await Promise.all([
    generateBranch(question, activeMemories, "mnemosyne"),
    generateBranch(question, releasedMemories, "lethe"),
  ]);

  const receiptResponse = await openai.responses.parse({
    model: getOpenAIModel(),
    store: false,
    instructions: `Compare two recommendations produced from different memory profiles. Explain what changed and why without claiming causality beyond the supplied branches. Sensitivity is 0-100. The caveat must remind the user that releasing memory is a reversible counterfactual, not proof that the memory is false.`,
    input: [
      {
        role: "user",
        content: [
          {
            type: "input_text",
            text: JSON.stringify({
              question,
              releasedMemoryIds,
              kept: kept as Recommendation,
              released: released as Recommendation,
            }),
          },
        ],
      },
    ],
    text: { format: zodTextFormat(CrossingReceiptSchema, "lethe_crossing_receipt") },
  });
  if (!receiptResponse.output_parsed) throw new Error("No crossing receipt returned");

  return { kept, released, receipt: receiptResponse.output_parsed };
}

export async function POST(request: Request) {
  const parsed = CompareRequestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: "The crossing request is invalid. Choose either a demo or live memory profile." },
      { status: 400 },
    );
  }

  if (parsed.data.demo) {
    const demo = makeDemoCrossing(
      parsed.data.releasedMemoryIds,
      parsed.data.question,
    );
    return NextResponse.json({ ...demo, persisted: false, crossingId: null });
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

  if (!getOpenAIClient()) {
    return NextResponse.json(
      { error: "Live crossings are unavailable because OpenAI is not configured." },
      { status: 503 },
    );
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
    return NextResponse.json({ error: "The crossing could not be completed." }, { status: 502 });
  }
}
