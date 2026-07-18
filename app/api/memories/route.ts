import { NextResponse } from "next/server";
import { z } from "zod";
import { demoMemories } from "@/lib/lethe/demo";
import { MemoryKindSchema, TemporalScopeSchema } from "@/lib/lethe/schemas";
import type { Json } from "@/lib/supabase/database.types";
import { getSupabaseServerClient } from "@/lib/supabase/server";

const ImportSchema = z.object({
  source: z.object({
    title: z.string().min(1).max(160),
    sourceType: z.string().max(40).default("conversation"),
    sourceDate: z.string().nullable().default(null),
  }),
  memories: z.array(
    z.object({
      claim: z.string().min(1).max(600),
      detail: z.string().max(2_000),
      kind: MemoryKindSchema,
      temporalScope: TemporalScopeSchema,
      confidence: z.number().min(0).max(1),
      firstSeenAt: z.string().nullable(),
      lastConfirmedAt: z.string().nullable(),
      reviewAt: z.string().nullable(),
      context: z.string().nullable(),
      evidence: z.array(
        z.object({
          excerpt: z.string().min(1).max(1_500),
          observedAt: z.string().nullable(),
          relationship: z.enum(["supports", "contradicts", "supersedes", "contextualizes"]),
        }),
      ),
    }),
  ),
});

async function requireUser() {
  const supabase = await getSupabaseServerClient();
  if (!supabase) return { supabase: null, user: null };
  const { data } = await supabase.auth.getUser();
  return { supabase, user: data.user };
}

export async function GET() {
  const { supabase, user } = await requireUser();
  if (!supabase) return NextResponse.json({ configured: false, memories: demoMemories });
  if (!user) return NextResponse.json({ error: "Sign in required." }, { status: 401 });

  const { data, error } = await supabase
    .from("memories")
    .select("*, memory_evidence(*, sources(title))")
    .order("created_at", { ascending: false });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ configured: true, memories: data });
}

export async function POST(request: Request) {
  const body = ImportSchema.safeParse(await request.json());
  if (!body.success) return NextResponse.json({ error: "Import data is invalid." }, { status: 400 });

  const { supabase, user } = await requireUser();
  if (!supabase) return NextResponse.json({ configured: false, saved: false });
  if (!user) return NextResponse.json({ error: "Sign in required." }, { status: 401 });

  const { data: saved, error } = await supabase
    .rpc("import_memory_batch", {
      p_source: body.data.source as Json,
      p_memories: body.data.memories as Json,
    })
    .single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  return NextResponse.json({
    configured: true,
    saved: true,
    sourceId: saved.source_id,
    ids: saved.memory_ids,
  });
}
