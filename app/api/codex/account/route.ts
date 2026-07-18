import { NextResponse } from "next/server";
import {
  CodexGatewayError,
  assertSameOriginRequest,
  getCodexAccount,
  preferCodexProvider,
} from "@/lib/codex/gateway";
import { getVerifiedSupabaseUser } from "@/lib/supabase/auth";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    assertSameOriginRequest(request);
    const auth = await getVerifiedSupabaseUser();
    if (!auth.ok) {
      return NextResponse.json(
        { connected: false, available: false, error: auth.message, code: auth.code },
        { status: auth.status, headers: { "Cache-Control": "no-store" } },
      );
    }
    const account = await getCodexAccount(auth.user.id);
    if (account.connected) await preferCodexProvider(true, auth.user.id);
    else if (account.login?.status !== "pending") await preferCodexProvider(false);
    return NextResponse.json(account, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const gatewayError = error instanceof CodexGatewayError ? error : null;
    return NextResponse.json(
      {
        connected: false,
        available: false,
        error: gatewayError?.message || "The ChatGPT companion is unavailable.",
        code: gatewayError?.code || "codex_gateway_error",
      },
      {
        status: gatewayError?.status || 502,
        headers: { "Cache-Control": "no-store" },
      },
    );
  }
}
