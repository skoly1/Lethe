import { NextResponse } from "next/server";
import { z } from "zod";
import {
  getVerifiedSupabaseUser,
  type SupabaseAuthFailure,
} from "@/lib/supabase/auth";

export const runtime = "nodejs";

const MemoryIdSchema = z.string().uuid();
const MutationSchema = z
  .object({
    status: z.enum(["active", "contextualized", "released", "rewritten"]),
    claim: z.string().trim().min(1).max(600).optional(),
    context: z.string().max(2_000).nullable().optional(),
  })
  .strict();

function privateJson(body: unknown, init: ResponseInit = {}) {
  const headers = new Headers(init.headers);
  headers.set("Cache-Control", "private, no-store");
  headers.set("Vary", "Cookie");
  return NextResponse.json(body, { ...init, headers });
}

function authFailure(failure: SupabaseAuthFailure) {
  return privateJson(
    { error: failure.message, code: failure.code },
    { status: failure.status },
  );
}

function publicMemory(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  return {
    id: typeof row.id === "string" ? row.id : null,
    claim: typeof row.claim === "string" ? row.claim : null,
    context: typeof row.context === "string" ? row.context : null,
    status: typeof row.status === "string" ? row.status : null,
    updatedAt: typeof row.updated_at === "string" ? row.updated_at : null,
  };
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await getVerifiedSupabaseUser();
  if (!auth.ok) return authFailure(auth);

  const memoryId = MemoryIdSchema.safeParse((await params).id);
  if (!memoryId.success) {
    return privateJson({ error: "Memory id is invalid." }, { status: 400 });
  }

  const mutation = MutationSchema.safeParse(
    await request.json().catch(() => null),
  );
  if (!mutation.success) {
    return privateJson({ error: "Memory update is invalid." }, { status: 400 });
  }

  const { data: updated, error } = await auth.supabase.rpc(
    "update_memory_with_event",
    {
      p_memory_id: memoryId.data,
      p_status: mutation.data.status,
      p_claim: mutation.data.claim ?? null,
      p_context: mutation.data.context ?? null,
      p_context_is_set: mutation.data.context !== undefined,
    },
  );

  if (error) {
    if (error.code === "22023") {
      return privateJson({ error: "Memory update is invalid." }, { status: 400 });
    }
    console.error("Memory update failed", error);
    return privateJson(
      { error: "The pattern could not be updated." },
      { status: 500 },
    );
  }
  if (!updated) {
    return privateJson({ error: "Memory not found." }, { status: 404 });
  }

  return privateJson({
    configured: true,
    saved: true,
    memory: publicMemory(updated),
  });
}
