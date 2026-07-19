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
    requestId: z.string().uuid(),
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

const PRIVATE_HEADERS = {
  "Cache-Control": "private, no-store, max-age=0",
  Vary: "Cookie",
};

function privateJson(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: PRIVATE_HEADERS });
}

function authFailure(
  failure: Extract<
    Awaited<ReturnType<typeof getVerifiedSupabaseUser>>,
    { ok: false }
  >,
) {
  return privateJson({ error: failure.message, code: failure.code }, failure.status);
}

export async function GET(request: Request) {
  const auth = await getVerifiedSupabaseUser();
  if (!auth.ok) return authFailure(auth);

  const url = new URL(request.url);
  const queryParams = JournalQuerySchema.safeParse({
    date: url.searchParams.get("date") ?? undefined,
    limit: url.searchParams.get("limit") ?? undefined,
  });
  if (!queryParams.success) {
    return privateJson({ error: "Journal filters are invalid." }, 400);
  }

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
    return privateJson(
      { error: "Your journal could not be loaded.", code: "journal_load_failed" },
      500,
    );
  }

  return privateJson({
    entries: (data ?? []).map((row) =>
      normaliseJournalEntry(row as unknown as JournalSourceRow),
    ),
  });
}

export async function POST(request: Request) {
  const auth = await getVerifiedSupabaseUser();
  if (!auth.ok) return authFailure(auth);

  const parsed = JournalCreateSchema.safeParse(
    await request.json().catch(() => null),
  );
  if (!parsed.success) {
    return privateJson(
      { error: "Write at least a short journal entry.", code: "journal_request_invalid" },
      400,
    );
  }

  const sourceDate = parsed.data.sourceDate ?? new Date().toISOString().slice(0, 10);
  const title = parsed.data.title ?? `Journal / ${sourceDate}`;
  const { data, error } = await auth.supabase.rpc("create_journal_entry", {
    p_content: parsed.data.content,
    p_source_date: sourceDate,
    p_title: title,
    p_client_request_id: parsed.data.requestId,
  });

  if (error) {
    console.error("Journal save failed", error);
    if (error.code === "23505") {
      return privateJson(
        {
          error: "That save request was already used for a different journal entry.",
          code: "journal_request_conflict",
        },
        409,
      );
    }
    if (error.code === "22023") {
      return privateJson(
        { error: "The journal entry is invalid.", code: "journal_request_invalid" },
        400,
      );
    }
    return privateJson(
      { error: "Your journal entry could not be saved.", code: "journal_save_failed" },
      503,
    );
  }

  const row = Array.isArray(data) ? data[0] : null;
  if (!row || typeof row !== "object") {
    console.error("Journal save returned no source row");
    return privateJson(
      { error: "Your journal entry could not be confirmed.", code: "journal_save_unconfirmed" },
      503,
    );
  }

  return privateJson(
    {
      entry: normaliseJournalEntry(row as unknown as JournalSourceRow),
      requestId: parsed.data.requestId,
    },
    201,
  );
}
