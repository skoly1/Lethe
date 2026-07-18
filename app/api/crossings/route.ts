import { NextResponse } from "next/server";
import { getSupabaseServerClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

export async function GET() {
  const supabase = await getSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json(
      { error: "Crossing history is unavailable because Supabase is not configured." },
      { status: 503 },
    );
  }

  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError || !auth.user) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  }

  const { data, error } = await supabase
    .from("crossings")
    .select("id, question, sensitivity_score, comparison, created_at")
    .eq("user_id", auth.user.id)
    .order("created_at", { ascending: false })
    .limit(20);

  if (error) {
    console.error("Crossing history lookup failed", error);
    return NextResponse.json({ error: "Crossing history could not be loaded." }, { status: 500 });
  }

  return NextResponse.json({
    crossings: (data ?? []).map((crossing) => ({
      id: crossing.id,
      question: crossing.question,
      sensitivityScore: crossing.sensitivity_score,
      comparison: crossing.comparison,
      createdAt: crossing.created_at,
    })),
  });
}
