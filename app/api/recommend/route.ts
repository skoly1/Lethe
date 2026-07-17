import { NextResponse } from "next/server";
import { zodTextFormat } from "openai/helpers/zod";
import { makeDemoRecommendation } from "@/lib/lethe/demo";
import { CompareRequestSchema, RecommendationSchema } from "@/lib/lethe/schemas";
import type { LetheMemory } from "@/lib/lethe/types";
import { getOpenAIClient, getOpenAIModel } from "@/lib/openai";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const parsed = CompareRequestSchema.safeParse({
    ...(await request.json()),
    releasedMemoryIds: [],
  });
  if (!parsed.success) {
    return NextResponse.json({ error: "Question or memory profile is invalid." }, { status: 400 });
  }

  const openai = getOpenAIClient();
  if (!openai) return NextResponse.json({ mode: "demo", recommendation: makeDemoRecommendation() });

  try {
    const memories = parsed.data.memories as LetheMemory[];
    const response = await openai.responses.parse({
      model: getOpenAIModel(),
      store: false,
      instructions: `Answer the user's decision question using only the supplied memory profile. Cite influence using the exact memoryId. Treat memories as fallible evidence, not truth. Surface uncertainty and never infer sensitive traits. Make a concrete recommendation and 2-4 reversible next steps. Importance must be between 0 and 1.`,
      input: [{ role: "user", content: [{ type: "input_text", text: JSON.stringify({ question: parsed.data.question, memories }) }] }],
      text: { format: zodTextFormat(RecommendationSchema, "lethe_recommendation") },
    });
    if (!response.output_parsed) throw new Error("No recommendation returned");
    return NextResponse.json({ mode: "live", recommendation: response.output_parsed });
  } catch (error) {
    console.error("Lethe recommendation failed", error);
    return NextResponse.json({ error: "The recommendation could not be generated." }, { status: 502 });
  }
}
