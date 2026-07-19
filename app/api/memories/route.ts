import { NextResponse } from "next/server";
import { z } from "zod";
import { MemoryKindSchema, TemporalScopeSchema } from "@/lib/lethe/schemas";
import type { Json } from "@/lib/supabase/database.types";
import {
  getVerifiedSupabaseUser,
  type SupabaseAuthFailure,
} from "@/lib/supabase/auth";

export const runtime = "nodejs";

const PRIVATE_CACHE_HEADERS = { "Cache-Control": "private, no-store" };
const IsoDateSchema = z.iso.date();

const ImportedMemorySchema = z
  .object({
    claim: z.string().trim().min(1).max(600),
    detail: z.string().max(2_000),
    kind: MemoryKindSchema,
    temporalScope: TemporalScopeSchema,
    confidence: z.number().min(0).max(1),
    firstSeenAt: IsoDateSchema.nullable(),
    lastConfirmedAt: IsoDateSchema.nullable(),
    reviewAt: IsoDateSchema.nullable(),
    context: z.string().max(2_000).nullable(),
    evidence: z
      .array(
        z
          .object({
            excerpt: z.string().min(1).max(1_500),
            observedAt: IsoDateSchema.nullable(),
            relationship: z.enum([
              "supports",
              "contradicts",
              "supersedes",
              "contextualizes",
            ]),
          })
          .strict(),
      )
      .min(1)
      .max(10),
  })
  .strict();

const ImportSchema = z
  .object({
    source: z
      .object({
        title: z.string().trim().min(1).max(160),
        sourceType: z.string().trim().min(1).max(40).default("conversation"),
        sourceDate: IsoDateSchema.nullable().default(null),
      })
      .strict()
      .optional(),
    sourceId: z.string().uuid().optional(),
    sourceRevision: z.number().int().min(1).optional(),
    memories: z.array(ImportedMemorySchema).min(1).max(40),
  })
  .strict()
  .superRefine((value, context) => {
    const isJournalAttachment =
      value.sourceId !== undefined || value.sourceRevision !== undefined;
    if (
      isJournalAttachment &&
      (!value.sourceId || value.sourceRevision === undefined)
    ) {
      context.addIssue({
        code: "custom",
        message: "Journal source id and revision are both required.",
        path: [value.sourceId ? "sourceRevision" : "sourceId"],
      });
    }
    if (!isJournalAttachment && !value.source) {
      context.addIssue({
        code: "custom",
        message: "Source metadata is required.",
        path: ["source"],
      });
    }
    if (isJournalAttachment && value.memories.length !== 1) {
      context.addIssue({
        code: "custom",
        message: "Choose exactly one journal memory candidate.",
        path: ["memories"],
      });
    }
  });

function privateJson(body: unknown, init: ResponseInit = {}) {
  const headers = new Headers(init.headers);
  headers.set("Cache-Control", PRIVATE_CACHE_HEADERS["Cache-Control"]);
  headers.set("Vary", "Cookie");
  return NextResponse.json(body, { ...init, headers });
}

function authFailure(failure: SupabaseAuthFailure) {
  return privateJson(
    { error: failure.message, code: failure.code },
    { status: failure.status },
  );
}

export async function GET() {
  const auth = await getVerifiedSupabaseUser();
  if (!auth.ok) return authFailure(auth);

  const { data, error } = await auth.supabase
    .from("memories")
    .select(
      "id, claim, detail, kind, status, temporal_scope, confidence, first_seen_at, last_confirmed_at, review_at, context, created_at, updated_at, memory_evidence(id, excerpt, observed_at, relationship, source_id, sources(title))",
    )
    .eq("user_id", auth.user.id)
    .order("created_at", { ascending: false });

  if (error) {
    console.error("Memory lookup failed", error);
    return privateJson(
      { error: "Your chosen patterns could not be loaded." },
      { status: 500 },
    );
  }

  return privateJson({ configured: true, memories: data ?? [] });
}

export async function POST(request: Request) {
  const auth = await getVerifiedSupabaseUser();
  if (!auth.ok) return authFailure(auth);

  const body = ImportSchema.safeParse(
    await request.json().catch(() => null),
  );
  if (!body.success) {
    return privateJson({ error: "Import data is invalid." }, { status: 400 });
  }

  if (body.data.sourceId && body.data.sourceRevision !== undefined) {
    const { data: ids, error } = await auth.supabase.rpc("attach_memory_batch", {
      p_source_id: body.data.sourceId,
      p_source_revision: body.data.sourceRevision,
      p_memories: body.data.memories as Json,
    });
    if (error) {
      if (error.code === "40001") {
        return privateJson(
          { error: "This memory candidate belongs to an older journal reflection." },
          { status: 409 },
        );
      }
      if (error.code === "22023") {
        return privateJson(
          { error: "Journal memory is invalid." },
          { status: 400 },
        );
      }
      console.error("Journal memory attachment failed", error);
      return privateJson(
        { error: "The journal memory could not be saved." },
        { status: 500 },
      );
    }
    if (!ids) {
      return privateJson({ error: "Journal entry not found." }, { status: 404 });
    }

    return privateJson({
      configured: true,
      saved: true,
      sourceId: body.data.sourceId,
      sourceRevision: body.data.sourceRevision,
      ids,
    });
  }

  if (!body.data.source) {
    return privateJson(
      { error: "Source metadata is required." },
      { status: 400 },
    );
  }

  const { data: saved, error } = await auth.supabase
    .rpc("import_memory_batch", {
      p_source: body.data.source as Json,
      p_memories: body.data.memories as Json,
    })
    .single();

  if (error || !saved) {
    if (error?.code === "22023") {
      return privateJson({ error: "Import data is invalid." }, { status: 400 });
    }
    console.error("Memory import failed", error);
    return privateJson(
      { error: "The chosen patterns could not be saved." },
      { status: 500 },
    );
  }

  return privateJson({
    configured: true,
    saved: true,
    sourceId: saved.source_id,
    ids: saved.memory_ids,
  });
}
