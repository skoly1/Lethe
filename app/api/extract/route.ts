import { NextResponse } from "next/server";
import { generateStructured, getAiErrorResponse } from "@/lib/ai/generate";
import { ExtractRequestSchema, ExtractionSchema } from "@/lib/lethe/schemas";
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

  const parsed = ExtractRequestSchema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Add at least a short conversation before extracting memories." },
      { status: 400 },
    );
  }

  try {
    const response = await generateStructured({
      instructions: `You are Lethe, an identity-memory analyst. Extract only claims the speaker makes about their own preferences, aversions, identity, constraints, habits, goals, relationships, or context. Preserve uncertainty. Distinguish enduring identity from temporary circumstance. Evidence excerpts must be short, exact fragments from the supplied text. Dates must be ISO-8601 when known, otherwise null. Set reviewAt when a claim is old, situational, contradicted, or likely to expire. Confidence must be between 0 and 1. Never diagnose the person.`,
      input: `Source title: ${parsed.data.title}\nSource date: ${parsed.data.sourceDate ?? "unknown"}\n\n${parsed.data.text}`,
      schema: ExtractionSchema,
      schemaName: "lethe_memory_extraction",
      userId: auth.user.id,
    });

    return NextResponse.json({ mode: "live", ...response.output });
  } catch (error) {
    console.error("Lethe extraction failed", error);
    const response = getAiErrorResponse(error, "The memory pass could not finish. Try a smaller conversation.");
    return NextResponse.json(response.body, { status: response.status });
  }
}
