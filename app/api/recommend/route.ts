import { NextResponse } from "next/server";
import {
  generateStructured,
  getAiErrorResponse,
} from "@/lib/ai/generate";
import { RecommendationSchema, RecommendRequestSchema } from "@/lib/lethe/schemas";
import type { LetheMemory } from "@/lib/lethe/types";
import { getVerifiedSupabaseUser } from "@/lib/supabase/auth";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const auth = await getVerifiedSupabaseUser();
  if (!auth.ok) {
    return NextResponse.json(
      { error: auth.message, code: auth.code },
      { status: auth.status },
    );
  }

  const parsed = RecommendRequestSchema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json({ error: "Question or memory profile is invalid." }, { status: 400 });
  }

  try {
    const memories = parsed.data.memories as LetheMemory[];
    const response = await generateStructured({
      instructions: `Answer the user's decision question using only the supplied memory profile and optional recent journal context. Cite memory influence using the exact memoryId. Treat both memories and journal context as fallible evidence, not truth. A recent journal entry is an experience, not automatically an enduring trait. Surface uncertainty and never infer sensitive traits. Make a concrete recommendation and 2-4 reversible next steps. Importance must be between 0 and 1. If no personal context is supplied, be transparent that the recommendation uses general reasoning and return no memory influences.`,
      input: JSON.stringify({
        question: parsed.data.question,
        memories,
        journalContext: parsed.data.journalContext ?? null,
      }),
      schema: RecommendationSchema,
      schemaName: "lethe_recommendation",
      userId: auth.user.id,
    });
    return NextResponse.json({ mode: "live", recommendation: response.output });
  } catch (error) {
    console.error("Lethe recommendation failed", error);
    const response = getAiErrorResponse(error, "The recommendation could not be generated.");
    return NextResponse.json(response.body, { status: response.status });
  }
}
