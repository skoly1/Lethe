import { cookies } from "next/headers";
import type { CodexAccount, CodexDeviceLogin } from "./types";

const SESSION_COOKIE = "lethe_codex_session";
const PROVIDER_COOKIE = "lethe_ai_provider";
const SESSION_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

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

async function getSessionId() {
  const cookieStore = await cookies();
  const existing = cookieStore.get(SESSION_COOKIE)?.value;
  if (existing && SESSION_PATTERN.test(existing)) return existing;

  const sessionId = crypto.randomUUID();
  cookieStore.set(SESSION_COOKIE, sessionId, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
  return sessionId;
}

export async function preferCodexProvider(enabled: boolean) {
  const cookieStore = await cookies();
  if (enabled) {
    cookieStore.set(PROVIDER_COOKIE, "codex", {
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

export async function isCodexPreferred() {
  const cookieStore = await cookies();
  return cookieStore.get(PROVIDER_COOKIE)?.value === "codex";
}

async function gatewayRequest<T>(
  path: string,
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

  const sessionId = await getSessionId();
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

export function getCodexAccount() {
  return gatewayRequest<CodexAccount>("/v1/account", { method: "GET" }, 20_000);
}

export function startCodexDeviceLogin() {
  return gatewayRequest<CodexDeviceLogin>(
    "/v1/auth/device",
    { method: "POST", body: "{}" },
    30_000,
  );
}

export function logoutCodex() {
  return gatewayRequest<{ disconnected: boolean }>(
    "/v1/auth/logout",
    { method: "POST", body: "{}" },
    20_000,
  );
}

export function generateWithCodex<T>({
  instructions,
  input,
  outputSchema,
}: {
  instructions: string;
  input: string;
  outputSchema: Record<string, unknown>;
}) {
  return gatewayRequest<{ output: T; model?: string }>(
    "/v1/generate",
    {
      method: "POST",
      body: JSON.stringify({ instructions, input, outputSchema }),
    },
    300_000,
  );
}
