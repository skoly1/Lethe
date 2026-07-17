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
  const { data: before, error: readError } = await supabase
    .from("memories")
    .select("*")
    .eq("id", id)
    .single();
  if (readError) return NextResponse.json({ error: readError.message }, { status: 404 });

  const { data: updated, error } = await supabase
    .from("memories")
    .update({
      status: mutation.data.status,
      claim: mutation.data.claim ?? before.claim,
      context: mutation.data.context === undefined ? before.context : mutation.data.context,
    })
    .eq("id", id)
    .eq("user_id", auth.user.id)
    .select("*")
    .single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  await supabase.from("memory_events").insert({
    user_id: auth.user.id,
    memory_id: id,
    action: mutation.data.status,
    before_data: before,
    after_data: updated,
  });

  return NextResponse.json({ configured: true, saved: true, memory: updated });
}
