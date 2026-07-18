import { NextResponse } from "next/server";
import { getSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

function safeDestination(value: string | null) {
  return value?.startsWith("/") && !value.startsWith("//") ? value : "/";
}

export async function GET(request: Request) {
  const requestUrl = new URL(request.url);
  const destination = safeDestination(requestUrl.searchParams.get("next"));
  const code = requestUrl.searchParams.get("code");
  const redirectUrl = new URL(destination, requestUrl.origin);
  const supabase = await getSupabaseServerClient();

  if (!code || !supabase) {
    redirectUrl.searchParams.set("authError", "callback_unavailable");
    return NextResponse.redirect(redirectUrl);
  }

  const { error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) redirectUrl.searchParams.set("authError", "invalid_or_expired");
  return NextResponse.redirect(redirectUrl);
}
