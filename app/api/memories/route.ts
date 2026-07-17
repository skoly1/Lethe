import { NextResponse } from "next/server";
import { z } from "zod";
import { demoMemories } from "@/lib/lethe/demo";
import { MemoryKindSchema, TemporalScopeSchema } from "@/lib/lethe/schemas";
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

  const { data: source, error: sourceError } = await supabase
    .from("sources")
    .insert({
      user_id: user.id,
      title: body.data.source.title,
      source_type: body.data.source.sourceType,
      source_date: body.data.source.sourceDate,
    })
    .select("id")
    .single();
  if (sourceError) return NextResponse.json({ error: sourceError.message }, { status: 500 });

  const savedIds: string[] = [];
  for (const memory of body.data.memories) {
    const { evidence, ...record } = memory;
    const { data: saved, error } = await supabase
      .from("memories")
      .insert({
        user_id: user.id,
        claim: record.claim,
        detail: record.detail,
        kind: record.kind,
        temporal_scope: record.temporalScope,
        confidence: record.confidence,
        first_seen_at: record.firstSeenAt,
        last_confirmed_at: record.lastConfirmedAt,
        review_at: record.reviewAt,
        context: record.context,
      })
      .select("id")
      .single();
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    savedIds.push(saved.id);

    if (evidence.length) {
      const { error: evidenceError } = await supabase.from("memory_evidence").insert(
        evidence.map((item) => ({
          user_id: user.id,
          memory_id: saved.id,
          source_id: source.id,
          excerpt: item.excerpt,
          observed_at: item.observedAt,
          relationship: item.relationship,
        })),
      );
      if (evidenceError) return NextResponse.json({ error: evidenceError.message }, { status: 500 });
    }
  }

  return NextResponse.json({ configured: true, saved: true, ids: savedIds });
}
