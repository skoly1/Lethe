import { NextResponse } from "next/server";
import { z } from "zod";
import {
  JOURNAL_CARRY_SELECT,
  normaliseJournalCarry,
  tomorrowDateKey,
  type JournalCarryRow,
} from "@/lib/lethe/carries";
import { getVerifiedSupabaseUser } from "@/lib/supabase/auth";

export const runtime = "nodejs";

const CarryCreateSchema = z
  .object({
    sourceId: z.string().uuid(),
    sourceRevision: z.number().int().positive(),
    dueOn: z.iso.date().optional(),
  })
  .strict();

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

export async function GET() {
  const auth = await getVerifiedSupabaseUser();
  if (!auth.ok) return authFailure(auth);

  const { data, error } = await auth.supabase
    .from("journal_carries")
    .select(JOURNAL_CARRY_SELECT)
    .eq("user_id", auth.user.id)
    .order("created_at", { ascending: false })
    .limit(20);

  if (error) {
    console.error("Journal carries lookup failed", error);
    return privateJson(
      { error: "Your carried steps could not be loaded.", code: "carries_load_failed" },
      500,
    );
  }

  const rows = Array.isArray(data) ? data : [];
  return privateJson({
    carries: rows.map((row) =>
      normaliseJournalCarry(row as unknown as JournalCarryRow),
    ),
  });
}

export async function POST(request: Request) {
  const auth = await getVerifiedSupabaseUser();
  if (!auth.ok) return authFailure(auth);

  const parsed = CarryCreateSchema.safeParse(
    await request.json().catch(() => null),
  );
  if (!parsed.success) {
    return privateJson(
      { error: "The carried step is invalid.", code: "carry_request_invalid" },
      400,
    );
  }

  const { data, error } = await auth.supabase.rpc("create_journal_carry", {
    p_source_id: parsed.data.sourceId,
    p_source_revision: parsed.data.sourceRevision,
    p_due_on: parsed.data.dueOn ?? tomorrowDateKey(),
  });

  if (error) {
    console.error("Journal carry creation failed", error);
    if (error.code === "40001") {
      return privateJson(
        {
          error: "That reflection changed before its next step could be carried.",
          code: "carry_source_stale",
        },
        409,
      );
    }
    if (error.code === "22023") {
      return privateJson(
        { error: "The carried step is invalid.", code: "carry_request_invalid" },
        400,
      );
    }
    return privateJson(
      { error: "That step could not be carried forward.", code: "carry_create_failed" },
      503,
    );
  }

  const row = Array.isArray(data) ? data[0] : null;
  if (!row || typeof row !== "object") {
    return privateJson(
      { error: "The reflected journal moment was not found.", code: "carry_source_missing" },
      404,
    );
  }

  return privateJson(
    { carry: normaliseJournalCarry(row as unknown as JournalCarryRow) },
    201,
  );
}
