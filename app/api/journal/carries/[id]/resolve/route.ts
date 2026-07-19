import { NextResponse } from "next/server";
import { z } from "zod";
import {
  normaliseJournalCarry,
  type JournalCarryRow,
} from "@/lib/lethe/carries";
import {
  normaliseJournalEntry,
  type JournalSourceRow,
} from "@/lib/lethe/journal";
import { getVerifiedSupabaseUser } from "@/lib/supabase/auth";

export const runtime = "nodejs";

const ResolveCarrySchema = z
  .object({
    requestId: z.string().uuid(),
    action: z.enum(["answered", "not_tried", "released"]),
    response: z.string().max(50_000).optional(),
    sourceDate: z.iso.date().optional(),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.action === "answered") {
      if (!value.response?.trim()) {
        context.addIssue({
          code: "custom",
          message: "An answered carry needs a journal response.",
          path: ["response"],
        });
      }
      if (!value.sourceDate) {
        context.addIssue({
          code: "custom",
          message: "An answered carry needs a local journal date.",
          path: ["sourceDate"],
        });
      }
    } else if (value.response !== undefined || value.sourceDate !== undefined) {
      context.addIssue({
        code: "custom",
        message: "Only an answered carry can include a journal response.",
        path: [value.response !== undefined ? "response" : "sourceDate"],
      });
    }
  });

const PRIVATE_HEADERS = {
  "Cache-Control": "private, no-store, max-age=0",
  Vary: "Cookie",
};

type CarryResolutionRow = {
  carry?: unknown;
  entry?: unknown;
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

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await getVerifiedSupabaseUser();
  if (!auth.ok) return authFailure(auth);

  const carryId = z.string().uuid().safeParse((await params).id);
  if (!carryId.success) {
    return privateJson(
      { error: "The carried step is invalid.", code: "carry_id_invalid" },
      400,
    );
  }

  const parsed = ResolveCarrySchema.safeParse(
    await request.json().catch(() => null),
  );
  if (!parsed.success) {
    return privateJson(
      { error: "Choose what happened before resolving this step.", code: "carry_resolution_invalid" },
      400,
    );
  }

  const { data, error } = await auth.supabase.rpc("resolve_journal_carry", {
    p_carry_id: carryId.data,
    p_action: parsed.data.action,
    p_response: parsed.data.action === "answered" ? parsed.data.response!.trim() : null,
    p_source_date: parsed.data.action === "answered" ? parsed.data.sourceDate! : null,
    p_client_request_id: parsed.data.requestId,
  });

  if (error) {
    console.error("Journal carry resolution failed", error);
    if (error.code === "40001") {
      return privateJson(
        { error: "That step was already resolved.", code: "carry_already_resolved" },
        409,
      );
    }
    if (error.code === "23505") {
      return privateJson(
        {
          error: "That save request was already used for a different journal response.",
          code: "carry_request_conflict",
        },
        409,
      );
    }
    if (error.code === "22023") {
      return privateJson(
        { error: "The carry resolution is invalid.", code: "carry_resolution_invalid" },
        400,
      );
    }
    return privateJson(
      { error: "That step could not be resolved.", code: "carry_resolution_failed" },
      503,
    );
  }

  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return privateJson(
      { error: "The carried step was not found.", code: "carry_not_found" },
      404,
    );
  }

  const result = data as CarryResolutionRow;
  if (!result.carry || typeof result.carry !== "object") {
    return privateJson(
      { error: "The carried step was not found.", code: "carry_not_found" },
      404,
    );
  }

  return privateJson({
    carry: normaliseJournalCarry(result.carry as JournalCarryRow),
    entry: result.entry && typeof result.entry === "object"
      ? normaliseJournalEntry(result.entry as JournalSourceRow)
      : null,
    requestId: parsed.data.requestId,
  });
}
