import path from "node:path";
import { existsSync } from "node:fs";

import { GatewayError } from "./errors.mjs";

const DEFAULT_ORIGINS = [
  "http://localhost:3000",
  "http://127.0.0.1:3000",
];

function defaultCodexBinary(env) {
  if (env.LETHE_CODEX_BIN) return env.LETHE_CODEX_BIN;
  const chatGptBinary = "/Applications/ChatGPT.app/Contents/Resources/codex";
  if (process.platform === "darwin" && existsSync(chatGptBinary)) {
    return chatGptBinary;
  }
  return "codex";
}

function integerEnv(env, name, fallback, { min, max }) {
  const raw = env[name];
  if (raw === undefined || raw === "") {
    return fallback;
  }

  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new Error(`${name} must be an integer between ${min} and ${max}.`);
  }
  return value;
}

function normalizeOrigin(value) {
  const url = new URL(value);
  if (!/^https?:$/.test(url.protocol) || url.origin !== value.replace(/\/$/, "")) {
    throw new Error(`Invalid allowed origin: ${value}`);
  }
  return url.origin;
}

export function loadConfig(env = process.env) {
  const secret =
    env.LETHE_GATEWAY_SECRET ??
    env.LETHE_CODEX_GATEWAY_SECRET ??
    (env.NODE_ENV === "production" ? "" : "lethe-local-development-only");
  if (
    Buffer.byteLength(secret, "utf8") < 32 &&
    (env.NODE_ENV === "production" || secret !== "lethe-local-development-only")
  ) {
    throw new Error("LETHE_GATEWAY_SECRET must contain at least 32 bytes.");
  }

  const originValues = env.LETHE_ALLOWED_ORIGINS
    ? env.LETHE_ALLOWED_ORIGINS.split(",").map((value) => value.trim()).filter(Boolean)
    : DEFAULT_ORIGINS;

  if (originValues.length === 0 || originValues.includes("*")) {
    throw new Error("LETHE_ALLOWED_ORIGINS must be an explicit, non-empty origin list.");
  }

  const allowedOrigins = new Set(originValues.map(normalizeOrigin));
  const dataDir = path.resolve(
    env.LETHE_CODEX_DATA_DIR ?? path.join(process.cwd(), ".data"),
  );

  return {
    host: env.LETHE_GATEWAY_HOST ?? "127.0.0.1",
    port: integerEnv(env, "LETHE_GATEWAY_PORT", 4318, { min: 1, max: 65535 }),
    secret,
    allowedOrigins,
    dataDir,
    codexBin: defaultCodexBinary(env),
    defaultModel: env.LETHE_CODEX_MODEL?.trim() || "gpt-5.6",
    allowedModels: env.LETHE_CODEX_MODELS
      ? new Set(
          env.LETHE_CODEX_MODELS.split(",")
            .map((value) => value.trim())
            .filter(Boolean),
        )
      : null,
    rpcTimeoutMs: integerEnv(env, "LETHE_CODEX_RPC_TIMEOUT_MS", 15_000, {
      min: 1_000,
      max: 120_000,
    }),
    generationTimeoutMs: integerEnv(
      env,
      "LETHE_CODEX_GENERATION_TIMEOUT_MS",
      120_000,
      { min: 5_000, max: 600_000 },
    ),
    loginTimeoutMs: integerEnv(env, "LETHE_CODEX_LOGIN_TIMEOUT_MS", 900_000, {
      min: 60_000,
      max: 3_600_000,
    }),
    idleMs: integerEnv(env, "LETHE_CODEX_IDLE_MS", 900_000, {
      min: 60_000,
      max: 86_400_000,
    }),
    maxSessions: integerEnv(env, "LETHE_CODEX_MAX_SESSIONS", 32, {
      min: 1,
      max: 1_000,
    }),
    maxBodyBytes: integerEnv(env, "LETHE_GATEWAY_MAX_BODY_BYTES", 196_608, {
      min: 1_024,
      max: 1_048_576,
    }),
    maxOutputBytes: integerEnv(env, "LETHE_GATEWAY_MAX_OUTPUT_BYTES", 524_288, {
      min: 1_024,
      max: 2_097_152,
    }),
  };
}

export function validateModel(model, config) {
  const effective = model?.trim() || config.defaultModel;
  if (effective === undefined) {
    return undefined;
  }

  if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/.test(effective)) {
    throw new GatewayError(400, "invalid_model", "The model id is invalid.");
  }

  if (config.allowedModels && !config.allowedModels.has(effective)) {
    throw new GatewayError(400, "model_not_allowed", "That model is not allowed.");
  }

  return effective;
}
