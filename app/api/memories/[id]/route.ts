import { NextResponse } from "next/server";
import { z } from "zod";
import { getSupabaseServerClient } from "@/lib/supabase/server";

const MutationSchema = z.object({
  status: z.enum(["active", "contextualized", "released", "rewritten"]),
  claim: z.string().min(1).max(600).optional(),
  context: z.string().max(2_000).nullable().optional(),
});

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const mutation = MutationSchema.safeParse(await request.json());
  if (!mutation.success) return NextResponse.json({ error: "Memory update is invalid." }, { status: 400 });

  const supabase = await getSupabaseServerClient();
  if (!supabase) return NextResponse.json({ configured: false, saved: false });
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Sign in required." }, { status: 401 });

  const { id } = await params;
  const { data: updated, error } = await supabase
    .rpc("update_memory_with_event", {
      p_memory_id: id,
      p_status: mutation.data.status,
      p_claim: mutation.data.claim ?? null,
      p_context: mutation.data.context ?? null,
      p_context_is_set: mutation.data.context !== undefined,
    });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!updated) return NextResponse.json({ error: "Memory not found." }, { status: 404 });

  return NextResponse.json({ configured: true, saved: true, memory: updated });
}
