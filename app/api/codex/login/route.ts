import { NextResponse } from "next/server";
import {
  CodexGatewayError,
  assertSameOriginRequest,
  startCodexDeviceLogin,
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
    const login = await startCodexDeviceLogin(auth.user.id);
    return NextResponse.json(login, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const gatewayError = error instanceof CodexGatewayError ? error : null;
    return NextResponse.json(
      {
        error: gatewayError?.message || "ChatGPT sign-in could not start.",
        code: gatewayError?.code || "codex_login_error",
      },
      { status: gatewayError?.status || 502 },
    );
  }
}
