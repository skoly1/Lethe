import { createHash, timingSafeEqual } from "node:crypto";
import http from "node:http";

import { validateModel } from "./config.mjs";
import { asGatewayError, GatewayError } from "./errors.mjs";
import {
  assertGeneratedOutput,
  parseGenerateRequest,
} from "./validation.mjs";

const SESSION_PATTERN = /^[A-Za-z0-9_-]{12,160}$/;

function secretDigest(value) {
  return createHash("sha256").update(value, "utf8").digest();
}

function sendJson(response, status, value, extraHeaders = {}) {
  const body = JSON.stringify(value);
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(body),
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    ...extraHeaders,
  });
  response.end(body);
}

function corsHeaders(request, config) {
  const origin = request.headers.origin;
  if (!origin) return { vary: "Origin" };
  if (!config.allowedOrigins.has(origin)) {
    throw new GatewayError(403, "origin_forbidden", "This origin is not allowed.");
  }
  return {
    "access-control-allow-origin": origin,
    "access-control-allow-credentials": "true",
    vary: "Origin",
  };
}

function authorize(request, expectedDigest) {
  const value = request.headers.authorization;
  if (typeof value !== "string" || !value.startsWith("Bearer ")) {
    throw new GatewayError(401, "unauthorized", "Authorization is required.");
  }
  const supplied = secretDigest(value.slice(7));
  if (!timingSafeEqual(supplied, expectedDigest)) {
    throw new GatewayError(401, "unauthorized", "Authorization is required.");
  }
}

function requireSession(request) {
  const value = request.headers["x-lethe-session"];
  if (typeof value !== "string" || !SESSION_PATTERN.test(value)) {
    throw new GatewayError(
      400,
      "invalid_session",
      "A valid x-lethe-session header is required.",
    );
  }
  return value;
}

async function readJson(request, maxBytes) {
  const contentType = request.headers["content-type"] ?? "";
  if (!contentType.toLowerCase().startsWith("application/json")) {
    throw new GatewayError(415, "unsupported_media_type", "Use application/json.");
  }

  let bytes = 0;
  const chunks = [];
  for await (const chunk of request) {
    bytes += chunk.length;
    if (bytes > maxBytes) {
      throw new GatewayError(413, "request_too_large", "The request body is too large.");
    }
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new GatewayError(400, "invalid_json", "The request body is not valid JSON.");
  }
}

export function createGatewayServer({ config, manager }) {
  const expectedDigest = secretDigest(config.secret);

  return http.createServer(async (request, response) => {
    let headers = { vary: "Origin" };
    try {
      headers = corsHeaders(request, config);
      if (
        !request.headers.origin &&
        request.headers["sec-fetch-site"] === "cross-site"
      ) {
        throw new GatewayError(403, "origin_forbidden", "This origin is not allowed.");
      }

      const url = new URL(request.url ?? "/", "http://gateway.invalid");
      if (request.method === "OPTIONS") {
        if (!request.headers.origin) {
          throw new GatewayError(400, "origin_required", "Origin is required.");
        }
        response.writeHead(204, {
          ...headers,
          "access-control-allow-methods": "GET, POST, OPTIONS",
          "access-control-allow-headers":
            "Authorization, Content-Type, X-Lethe-Session",
          "access-control-max-age": "600",
        });
        response.end();
        return;
      }

      if (request.method === "GET" && url.pathname === "/health") {
        sendJson(response, 200, { status: "ok" }, headers);
        return;
      }

      authorize(request, expectedDigest);
      if (request.method === "GET" && url.pathname === "/v1/health") {
        sendJson(response, 200, { status: "ok" }, headers);
        return;
      }

      const sessionId = requireSession(request);
      if (request.method === "GET" && url.pathname === "/v1/account") {
        sendJson(response, 200, await manager.account(sessionId), headers);
        return;
      }

      if (request.method === "POST" && url.pathname === "/v1/auth/device") {
        await readJson(request, config.maxBodyBytes);
        sendJson(response, 200, await manager.startDeviceLogin(sessionId), headers);
        return;
      }

      if (request.method === "POST" && url.pathname === "/v1/auth/logout") {
        await readJson(request, config.maxBodyBytes);
        sendJson(response, 200, await manager.logout(sessionId), headers);
        return;
      }

      if (request.method === "POST" && url.pathname === "/v1/generate") {
        const body = parseGenerateRequest(
          await readJson(request, config.maxBodyBytes),
        );
        const model = validateModel(body.model, config);
        const controller = new AbortController();
        request.once("aborted", () => controller.abort());
        response.once("close", () => {
          if (!response.writableEnded) controller.abort();
        });
        const result = await manager.generate(sessionId, {
          instructions: body.instructions,
          input: body.input,
          outputSchema: body.outputSchema,
          model,
          signal: controller.signal,
        });
        assertGeneratedOutput(result, body.validateOutput, config);
        sendJson(response, 200, result, headers);
        return;
      }

      throw new GatewayError(404, "not_found", "Not found.");
    } catch (error) {
      if (response.headersSent || response.destroyed) return;
      const gatewayError = asGatewayError(error);
      sendJson(
        response,
        gatewayError.status,
        {
          error: gatewayError.publicMessage,
          code: gatewayError.code,
        },
        headers,
      );
    }
  });
}
