import { NextResponse } from "next/server";
import {
  CodexGatewayError,
  assertSameOriginRequest,
  logoutCodex,
  preferCodexProvider,
} from "@/lib/codex/gateway";

export async function POST(request: Request) {
  try {
    assertSameOriginRequest(request);
    const result = await logoutCodex();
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
