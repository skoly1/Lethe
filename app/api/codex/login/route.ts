import { NextResponse } from "next/server";
import {
  CodexGatewayError,
  assertSameOriginRequest,
  startCodexDeviceLogin,
} from "@/lib/codex/gateway";

export async function POST(request: Request) {
  try {
    assertSameOriginRequest(request);
    const login = await startCodexDeviceLogin();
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
