import { NextResponse } from "next/server";
import { z } from "zod";
import { generateStructured, getAiErrorResponse } from "@/lib/ai/generate";
import {
  JOURNAL_SOURCE_SELECT,
  normaliseJournalEntry,
  type JournalSourceRow,
} from "@/lib/lethe/journal";
import { JournalReflectionSchema } from "@/lib/lethe/schemas";
import type { Json } from "@/lib/supabase/database.types";
import { getVerifiedSupabaseUser } from "@/lib/supabase/auth";

export const runtime = "nodejs";

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const entryId = z.string().uuid().safeParse((await params).id);
  if (!entryId.success) {
    return NextResponse.json({ error: "Journal entry is invalid." }, { status: 400 });
  }

  const auth = await getVerifiedSupabaseUser();
  if (!auth.ok) {
    return NextResponse.json(
      { error: auth.message, code: auth.code },
      { status: auth.status, headers: { "Cache-Control": "no-store" } },
    );
  }

  const { data: source, error: sourceError } = await auth.supabase
    .from("sources")
    .select(JOURNAL_SOURCE_SELECT)
    .eq("id", entryId.data)
    .eq("user_id", auth.user.id)
    .eq("source_type", "journal")
    .maybeSingle();

  if (sourceError) {
    console.error("Journal reflection lookup failed", sourceError);
    return NextResponse.json(
      { error: "The journal entry could not be loaded." },
      { status: 500 },
    );
  }
  if (!source) {
    return NextResponse.json({ error: "Journal entry not found." }, { status: 404 });
  }

  const sourceRow = source as unknown as JournalSourceRow;
  const currentEntry = normaliseJournalEntry(sourceRow);
  if (
    currentEntry.reflection &&
    currentEntry.reflectedRevision === currentEntry.contentRevision
  ) {
    return NextResponse.json(
      { entry: currentEntry, reflection: currentEntry.reflection, cached: true },
      { headers: { "Cache-Control": "no-store" } },
    );
  }

  try {
    const generated = await generateStructured({
      instructions: `You are Lethe, a careful private-journal reflection partner. Reflect only on the supplied journal entry. Separate what happened from what it might mean. Be concise, tentative, compassionate, and concrete. Never diagnose, infer a sensitive trait, or turn a single difficult moment into a permanent identity. The observation should name a grounded tension or pattern visible in the text. The lesson must remain revisable. Suggest one small reversible next step. Include a memoryCandidate only when the entry explicitly supports a lesson likely to matter beyond today; otherwise return null. A memory candidate is only a proposal for the user to approve. Its evidence excerpts must be exact fragments from the entry, and situational claims should remain situational. Dates must be ISO-8601 when known, otherwise null.`,
      input: JSON.stringify({
        title: sourceRow.title,
        sourceDate: sourceRow.source_date,
        content: sourceRow.content,
      }),
      schema: JournalReflectionSchema,
      schemaName: "lethe_journal_reflection",
      userId: auth.user.id,
    });

    const revision = sourceRow.content_revision;
    const { data: updated, error: updateError } = await auth.supabase
      .from("sources")
      .update({
        reflection: generated.output as unknown as Json,
        reflected_revision: revision,
      })
      .eq("id", entryId.data)
      .eq("user_id", auth.user.id)
      .eq("source_type", "journal")
      .eq("content_revision", revision)
      .select(JOURNAL_SOURCE_SELECT)
      .maybeSingle();

    if (updateError) {
      console.error("Journal reflection save failed", updateError);
      return NextResponse.json(
        { error: "The reflection was created but could not be saved." },
        { status: 500 },
      );
    }
    if (!updated) {
      return NextResponse.json(
        { error: "The journal entry changed. Reflect on the latest version instead." },
        { status: 409 },
      );
    }

    const entry = normaliseJournalEntry(updated as unknown as JournalSourceRow);
    return NextResponse.json(
      { entry, reflection: entry.reflection, cached: false },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    console.error("Journal reflection failed", error);
    const response = getAiErrorResponse(
      error,
      "The journal reflection could not be generated.",
    );
    return NextResponse.json(response.body, { status: response.status });
  }
}
