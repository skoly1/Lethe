import { NextResponse } from "next/server";
import { zodTextFormat } from "openai/helpers/zod";
import { demoMemories } from "@/lib/lethe/demo";
import { ExtractRequestSchema, ExtractionSchema } from "@/lib/lethe/schemas";
import { getOpenAIClient, getOpenAIModel } from "@/lib/openai";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const parsed = ExtractRequestSchema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Add at least a short conversation before extracting memories." },
      { status: 400 },
    );
  }

  const openai = getOpenAIClient();
  if (!openai) {
    return NextResponse.json({
      mode: "demo",
      synopsis: "A demo identity profile with two memories ready for review.",
      memories: demoMemories.slice(0, 2),
    });
  }

  try {
    const response = await openai.responses.parse({
      model: getOpenAIModel(),
      store: false,
      instructions: `You are Lethe, an identity-memory analyst. Extract only claims the speaker makes about their own preferences, aversions, identity, constraints, habits, goals, relationships, or context. Preserve uncertainty. Distinguish enduring identity from temporary circumstance. Evidence excerpts must be short, exact fragments from the supplied text. Dates must be ISO-8601 when known, otherwise null. Set reviewAt when a claim is old, situational, contradicted, or likely to expire. Confidence must be between 0 and 1. Never diagnose the person.`,
      input: [
        {
          role: "user",
          content: [
            {
              type: "input_text",
              text: `Source title: ${parsed.data.title}\nSource date: ${parsed.data.sourceDate ?? "unknown"}\n\n${parsed.data.text}`,
            },
          ],
        },
      ],
      text: {
        format: zodTextFormat(ExtractionSchema, "lethe_memory_extraction"),
      },
    });

    if (!response.output_parsed) throw new Error("No parsed extraction returned");
    return NextResponse.json({ mode: "live", ...response.output_parsed });
  } catch (error) {
    console.error("Lethe extraction failed", error);
    return NextResponse.json(
      { error: "The memory pass could not finish. Try a smaller conversation." },
      { status: 502 },
    );
  }
}
