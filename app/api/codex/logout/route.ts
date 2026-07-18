import { NextResponse } from "next/server";
import {
  CodexGatewayError,
  assertSameOriginRequest,
  logoutCodex,
  preferCodexProvider,
} from "@/lib/codex/gateway";
import { getVerifiedSupabaseUser } from "@/lib/supabase/auth";

export async function POST(request: Request) {
  try {
    assertSameOriginRequest(request);
    const auth = await getVerifiedSupabaseUser();
    if (!auth.ok) {
      return NextResponse.json(
        { error: auth.message, code: auth.code },
        { status: auth.status, headers: { "Cache-Control": "no-store" } },
      );
    }
    const result = await logoutCodex(auth.user.id);
    await preferCodexProvider(false);
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const gatewayError = error instanceof CodexGatewayError ? error : null;
    return NextResponse.json(
      {
        error: gatewayError?.message || "ChatGPT could not be disconnected.",
        code: gatewayError?.code || "codex_logout_error",
      },
      { status: gatewayError?.status || 502 },
    );
  }
}
