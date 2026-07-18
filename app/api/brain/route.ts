import { NextResponse } from "next/server";
import { getVerifiedSupabaseUser } from "@/lib/supabase/auth";

export const runtime = "nodejs";

export async function GET() {
  const auth = await getVerifiedSupabaseUser();
  if (!auth.ok) {
    return NextResponse.json(
      { error: auth.message, code: auth.code },
      { status: auth.status, headers: { "Cache-Control": "no-store" } },
    );
  }

  const [journal, patterns, advice] = await Promise.all([
    auth.supabase
      .from("sources")
      .select("id", { count: "exact", head: true })
      .eq("user_id", auth.user.id)
      .eq("source_type", "journal"),
    auth.supabase
      .from("memories")
      .select("id", { count: "exact", head: true })
      .eq("user_id", auth.user.id)
      .in("status", ["active", "contextualized"]),
    auth.supabase
      .from("recommendations")
      .select("id", { count: "exact", head: true })
      .eq("user_id", auth.user.id)
      .eq("profile_variant", "baseline"),
  ]);

  const failure = journal.error ?? patterns.error ?? advice.error;
  if (failure) {
    console.error("Brain statistics lookup failed", failure);
    return NextResponse.json(
      { error: "Your Brain summary could not be loaded." },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }

  return NextResponse.json(
    {
      brain: {
        version: 1,
        journalMoments: journal.count ?? 0,
        approvedPatterns: patterns.count ?? 0,
        pastAdvice: advice.count ?? 0,
        retrieval: "full_text_and_recency",
      },
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
