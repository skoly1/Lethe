import { NextResponse } from "next/server";
import { zodTextFormat } from "openai/helpers/zod";
import { makeDemoCrossing } from "@/lib/lethe/demo";
import {
  CompareRequestSchema,
  CrossingReceiptSchema,
  RecommendationSchema,
} from "@/lib/lethe/schemas";
import type { LetheMemory, Recommendation } from "@/lib/lethe/types";
import { getOpenAIClient, getOpenAIModel } from "@/lib/openai";
import { getSupabaseServerClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function persistCrossing(
  question: string,
  result: { kept: Recommendation; released: Recommendation; receipt: Record<string, unknown> },
  releasedMemoryIds: string[],
) {
  try {
    const supabase = await getSupabaseServerClient();
    if (!supabase) return;
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) return;

    const saveRecommendation = async (
      recommendation: Recommendation,
      variant: "mnemosyne" | "lethe",
    ) => {
      const { data, error } = await supabase
        .from("recommendations")
        .insert({
          user_id: auth.user.id,
          question,
          profile_variant: variant,
          title: recommendation.title,
          answer: recommendation.recommendation,
          summary: recommendation.summary,
          next_steps: recommendation.nextSteps,
          uncertainties: recommendation.uncertainties,
        })
        .select("id")
        .single();
      if (error) throw error;

      const influences = recommendation.influences.filter((item) =>
        uuidPattern.test(item.memoryId),
      );
      if (influences.length) {
        const { error: influenceError } = await supabase
          .from("recommendation_influences")
          .insert(
            influences.map((item) => ({
              user_id: auth.user!.id,
              recommendation_id: data.id,
              memory_id: item.memoryId,
              direction: item.direction,
              importance: item.importance,
              explanation: item.explanation,
            })),
          );
        if (influenceError) throw influenceError;
      }
      return data.id as string;
    };

    const [keptId, releasedId] = await Promise.all([
      saveRecommendation(result.kept, "mnemosyne"),
      saveRecommendation(result.released, "lethe"),
    ]);

    const { error } = await supabase.from("crossings").insert({
      user_id: auth.user.id,
      question,
      kept_recommendation_id: keptId,
      released_recommendation_id: releasedId,
      released_memory_ids: releasedMemoryIds.filter((id) => uuidPattern.test(id)),
      sensitivity_score: Number(result.receipt.sensitivityScore || 0),
      comparison: result.receipt,
    });
    if (error) throw error;
  } catch (error) {
    console.error("Crossing persistence failed", error);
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
    input: [{ role: "user", content: [{ type: "input_text", text: JSON.stringify({ question, memories }) }] }],
    text: { format: zodTextFormat(RecommendationSchema, `lethe_${branch}_branch`) },
  });
  if (!response.output_parsed) throw new Error(`No ${branch} branch returned`);
  return response.output_parsed;
}

export async function POST(request: Request) {
  const parsed = CompareRequestSchema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json({ error: "Question or crossing profile is invalid." }, { status: 400 });
  }

  const openai = getOpenAIClient();
  if (!openai) {
    const demo = makeDemoCrossing(parsed.data.releasedMemoryIds);
    await persistCrossing(
      parsed.data.question,
      { kept: demo.kept, released: demo.released, receipt: demo.receipt },
      parsed.data.releasedMemoryIds,
    );
    return NextResponse.json(demo);
  }

  const allMemories = parsed.data.memories as LetheMemory[];
  const activeMemories = allMemories.filter((memory) => memory.status !== "released");
  const releasedMemories = activeMemories.filter(
    (memory) => !parsed.data.releasedMemoryIds.includes(memory.id),
  );

  try {
    const [kept, released] = await Promise.all([
      generateBranch(parsed.data.question, activeMemories, "mnemosyne"),
      generateBranch(parsed.data.question, releasedMemories, "lethe"),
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
                question: parsed.data.question,
                releasedMemoryIds: parsed.data.releasedMemoryIds,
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

    await persistCrossing(
      parsed.data.question,
      { kept, released, receipt: receiptResponse.output_parsed },
      parsed.data.releasedMemoryIds,
    );
    return NextResponse.json({ kept, released, receipt: receiptResponse.output_parsed, mode: "live" });
  } catch (error) {
    console.error("Lethe crossing failed", error);
    return NextResponse.json({ error: "The crossing could not be completed." }, { status: 502 });
  }
}
