import { NextResponse } from "next/server";
import {
  CodexGatewayError,
  assertSameOriginRequest,
  getCodexAccount,
  preferCodexProvider,
} from "@/lib/codex/gateway";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    assertSameOriginRequest(request);
    const account = await getCodexAccount();
    if (account.connected) await preferCodexProvider(true);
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
