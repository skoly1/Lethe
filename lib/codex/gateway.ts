import { cookies } from "next/headers";
import type { CodexAccount, CodexDeviceLogin } from "./types";
import { deriveCodexSessionId } from "./identity";

export { deriveCodexSessionId } from "./identity";

const PROVIDER_COOKIE = "lethe_ai_provider";
const LOCAL_IDENTITY_SECRET = "lethe-local-codex-identity-development-v1";

type GatewayConfig = {
  url: string;
  secret: string;
};

type GatewayErrorBody = {
  error?: string;
  code?: string;
};

export class CodexGatewayError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(message: string, status = 502, code = "codex_gateway_error") {
    super(message);
    this.name = "CodexGatewayError";
    this.status = status;
    this.code = code;
  }
}

export function getCodexGatewayConfig(): GatewayConfig | null {
  const configuredUrl = process.env.LETHE_CODEX_GATEWAY_URL?.trim();
  const configuredSecret = process.env.LETHE_CODEX_GATEWAY_SECRET?.trim();

  if (configuredUrl && configuredSecret) {
    return { url: configuredUrl.replace(/\/$/, ""), secret: configuredSecret };
  }

  if (process.env.NODE_ENV !== "production") {
    return {
      url: "http://127.0.0.1:4318",
      secret: "lethe-local-development-only",
    };
  }

  return null;
}

export function isCodexGatewayConfigured() {
  return Boolean(getCodexGatewayConfig());
}

export function assertSameOriginRequest(request: Request) {
  const fetchSite = request.headers.get("sec-fetch-site");
  const origin = request.headers.get("origin");
  const expectedOrigin = new URL(request.url).origin;
  if (fetchSite === "cross-site" || (origin && origin !== expectedOrigin)) {
    throw new CodexGatewayError(
      "Cross-site companion requests are not allowed.",
      403,
      "codex_cross_site_request",
    );
  }
}

function getCodexIdentitySecret() {
  const configured = process.env.LETHE_CODEX_IDENTITY_SECRET?.trim();
  if (configured && configured.length >= 32) return configured;
  if (!configured && process.env.NODE_ENV !== "production") {
    return LOCAL_IDENTITY_SECRET;
  }
  throw new CodexGatewayError(
    "The ChatGPT companion identity secret is missing or too short.",
    503,
    "codex_identity_unconfigured",
  );
}

async function sessionIdForUser(userId: string) {
  return deriveCodexSessionId(userId, getCodexIdentitySecret());
}

export async function preferCodexProvider(enabled: boolean, userId?: string) {
  const cookieStore = await cookies();
  if (enabled) {
    if (!userId) {
      throw new CodexGatewayError(
        "A verified Lethe account is required.",
        401,
        "lethe_auth_required",
      );
    }
    cookieStore.set(PROVIDER_COOKIE, await sessionIdForUser(userId), {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24 * 30,
    });
  } else {
    cookieStore.delete(PROVIDER_COOKIE);
  }
}

export async function isCodexPreferred(userId: string) {
  const cookieStore = await cookies();
  return cookieStore.get(PROVIDER_COOKIE)?.value === await sessionIdForUser(userId);
}

async function gatewayRequest<T>(
  path: string,
  userId: string,
  init: RequestInit = {},
  timeoutMs = 15_000,
): Promise<T> {
  const config = getCodexGatewayConfig();
  if (!config) {
    throw new CodexGatewayError(
      "The ChatGPT companion is not configured for this deployment.",
      503,
      "codex_gateway_unconfigured",
    );
  }

  const sessionId = await sessionIdForUser(userId);
  let response: Response;
  try {
    response = await fetch(`${config.url}${path}`, {
      ...init,
      cache: "no-store",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${config.secret}`,
        "x-lethe-session": sessionId,
        ...init.headers,
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    throw new CodexGatewayError(
      "The local ChatGPT companion is not running.",
      503,
      "codex_gateway_offline",
    );
  }

  const body = (await response.json().catch(() => ({}))) as T & GatewayErrorBody;
  if (!response.ok) {
    throw new CodexGatewayError(
      body.error || "The ChatGPT companion could not finish the request.",
      response.status,
      body.code || "codex_gateway_error",
    );
  }
  return body;
}

export function getCodexAccount(userId: string) {
  return gatewayRequest<CodexAccount>("/v1/account", userId, { method: "GET" }, 20_000);
}

export function startCodexDeviceLogin(userId: string) {
  return gatewayRequest<CodexDeviceLogin>(
    "/v1/auth/device",
    userId,
    { method: "POST", body: "{}" },
    30_000,
  );
}

export function logoutCodex(userId: string) {
  return gatewayRequest<{ disconnected: boolean }>(
    "/v1/auth/logout",
    userId,
    { method: "POST", body: "{}" },
    20_000,
  );
}

export function generateWithCodex<T>({
  instructions,
  input,
  outputSchema,
  userId,
}: {
  instructions: string;
  input: string;
  outputSchema: Record<string, unknown>;
  userId: string;
}) {
  return gatewayRequest<{ output: T; model?: string }>(
    "/v1/generate",
    userId,
    {
      method: "POST",
      body: JSON.stringify({ instructions, input, outputSchema }),
    },
    300_000,
  );
}
