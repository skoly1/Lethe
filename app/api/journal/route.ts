import { NextResponse } from "next/server";
import { z } from "zod";
import {
  JOURNAL_SOURCE_SELECT,
  normaliseJournalEntry,
  type JournalSourceRow,
} from "@/lib/lethe/journal";
import { getVerifiedSupabaseUser } from "@/lib/supabase/auth";

export const runtime = "nodejs";

const LocalDateSchema = z.iso.date();

const JournalCreateSchema = z
  .object({
    content: z
      .string()
      .max(50_000)
      .refine((value) => value.trim().length > 0),
    sourceDate: LocalDateSchema.optional(),
    title: z.string().trim().min(1).max(160).optional(),
  })
  .strict();

const JournalQuerySchema = z.object({
  date: LocalDateSchema.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

function authFailure(
  failure: Extract<
    Awaited<ReturnType<typeof getVerifiedSupabaseUser>>,
    { ok: false }
  >,
) {
  return NextResponse.json(
    { error: failure.message, code: failure.code },
    { status: failure.status, headers: { "Cache-Control": "no-store" } },
  );
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const queryParams = JournalQuerySchema.safeParse({
    date: url.searchParams.get("date") ?? undefined,
    limit: url.searchParams.get("limit") ?? undefined,
  });
  if (!queryParams.success) {
    return NextResponse.json({ error: "Journal filters are invalid." }, { status: 400 });
  }

  const auth = await getVerifiedSupabaseUser();
  if (!auth.ok) return authFailure(auth);

  let query = auth.supabase
    .from("sources")
    .select(JOURNAL_SOURCE_SELECT)
    .eq("user_id", auth.user.id)
    .eq("source_type", "journal")
    .order("source_date", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(queryParams.data.limit);

  if (queryParams.data.date) {
    query = query.eq("source_date", queryParams.data.date);
  }

  const { data, error } = await query;
  if (error) {
    console.error("Journal lookup failed", error);
    return NextResponse.json(
      { error: "Your journal could not be loaded." },
      { status: 500 },
    );
  }

  return NextResponse.json(
    {
      entries: (data ?? []).map((row) =>
        normaliseJournalEntry(row as unknown as JournalSourceRow),
      ),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(request: Request) {
  const parsed = JournalCreateSchema.safeParse(
    await request.json().catch(() => null),
  );
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Write at least a short journal entry." },
      { status: 400 },
    );
  }

  const auth = await getVerifiedSupabaseUser();
  if (!auth.ok) return authFailure(auth);

  const sourceDate = parsed.data.sourceDate ?? new Date().toISOString().slice(0, 10);
  const title = parsed.data.title ?? `Journal / ${sourceDate}`;
  const { data, error } = await auth.supabase
    .from("sources")
    .insert({
      user_id: auth.user.id,
      title,
      source_type: "journal",
      source_date: sourceDate,
      content: parsed.data.content,
      metadata: {},
      content_revision: 1,
      reflected_revision: null,
      reflection: null,
    })
    .select(JOURNAL_SOURCE_SELECT)
    .single();

  if (error) {
    console.error("Journal save failed", error);
    return NextResponse.json(
      { error: "Your journal entry could not be saved." },
      { status: 500 },
    );
  }

  return NextResponse.json(
    { entry: normaliseJournalEntry(data as unknown as JournalSourceRow) },
    { status: 201, headers: { "Cache-Control": "no-store" } },
  );
}
