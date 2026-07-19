import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";

import { loadConfig } from "../src/config.mjs";
import { createGatewayServer } from "../src/http-server.mjs";

const SECRET = "test-secret-that-is-at-least-thirty-two-bytes";
const SESSION = "test-session-1234567890";

test("root local environment can share its gateway secret", () => {
  const config = loadConfig({
    NODE_ENV: "development",
    LETHE_CODEX_GATEWAY_SECRET: SECRET,
  });
  assert.equal(config.secret, SECRET);
  assert.equal(config.host, "127.0.0.1");
  assert.equal(config.defaultModel, "gpt-5.6");
});

function fixture() {
  const calls = [];
  const manager = {
    async account(session) {
      calls.push(["account", session]);
      return {
        connected: true,
        authMode: "chatgpt",
        planType: "plus",
        email: "person@example.com",
        login: null,
      };
    },
    async startDeviceLogin(session) {
      calls.push(["device", session]);
      return {
        loginId: "login-1",
        verificationUrl: "https://auth.openai.com/codex/device",
        userCode: "ABCD-1234",
      };
    },
    async logout(session) {
      calls.push(["logout", session]);
      return { ok: true };
    },
    async generate(session, request) {
      calls.push(["generate", session, request]);
      return { output: { answer: "safe" }, model: request.model };
    },
  };
  const config = {
    secret: SECRET,
    allowedOrigins: new Set(["http://localhost:3000"]),
    maxBodyBytes: 196_608,
    maxOutputBytes: 524_288,
    defaultModel: undefined,
    allowedModels: null,
  };
  const server = createGatewayServer({ config, manager });
  return { calls, server };
}

async function start(server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  return `http://127.0.0.1:${address.port}`;
}

function headers(extra = {}) {
  return {
    authorization: `Bearer ${SECRET}`,
    "x-lethe-session": SESSION,
    origin: "http://localhost:3000",
    ...extra,
  };
}

test("health is available without exposing session state", async (t) => {
  const { server } = fixture();
  t.after(() => server.close());
  const base = await start(server);
  const response = await fetch(`${base}/health`);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: "ok" });
});

test("account requires the shared secret and an allowed origin", async (t) => {
  const { server } = fixture();
  t.after(() => server.close());
  const base = await start(server);

  const missing = await fetch(`${base}/v1/account`, {
    headers: { "x-lethe-session": SESSION },
  });
  assert.equal(missing.status, 401);

  const denied = await fetch(`${base}/v1/account`, {
    headers: headers({ origin: "https://attacker.example" }),
  });
  assert.equal(denied.status, 403);
});

test("account response follows the proxy contract", async (t) => {
  const { calls, server } = fixture();
  t.after(() => server.close());
  const base = await start(server);
  const response = await fetch(`${base}/v1/account`, { headers: headers() });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("access-control-allow-origin"), "http://localhost:3000");
  assert.deepEqual(await response.json(), {
    connected: true,
    authMode: "chatgpt",
    planType: "plus",
    email: "person@example.com",
    login: null,
  });
  assert.deepEqual(calls[0], ["account", SESSION]);
});

test("preflight permits only the expected origin and headers", async (t) => {
  const { server } = fixture();
  t.after(() => server.close());
  const base = await start(server);
  const response = await fetch(`${base}/v1/generate`, {
    method: "OPTIONS",
    headers: { origin: "http://localhost:3000" },
  });
  assert.equal(response.status, 204);
  assert.match(
    response.headers.get("access-control-allow-headers"),
    /X-Lethe-Session/,
  );
});

test("generate validates structured input and output", async (t) => {
  const { calls, server } = fixture();
  t.after(() => server.close());
  const base = await start(server);
  const outputSchema = {
    $schema: "http://json-schema.org/draft-07/schema#",
    type: "object",
    properties: { answer: { type: "string" } },
    required: ["answer"],
    additionalProperties: false,
  };
  const response = await fetch(`${base}/v1/generate`, {
    method: "POST",
    headers: headers({ "content-type": "application/json" }),
    body: JSON.stringify({
      instructions: "Be concise.",
      input: "Help me decide.",
      outputSchema,
      model: "gpt-5.4",
    }),
  });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    output: { answer: "safe" },
    model: "gpt-5.4",
  });
  assert.equal(calls[0][0], "generate");
  assert.equal(calls[0][1], SESSION);
  assert.equal(calls[0][2].instructions, "Be concise.");
  assert.deepEqual(calls[0][2].outputSchema, outputSchema);
});

test("generate accepts Zod's draft 2020-12 output schema", async (t) => {
  const { calls, server } = fixture();
  t.after(() => server.close());
  const base = await start(server);
  const outputSchema = {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    type: "object",
    properties: { answer: { type: "string" } },
    required: ["answer"],
    additionalProperties: false,
  };
  const response = await fetch(`${base}/v1/generate`, {
    method: "POST",
    headers: headers({ "content-type": "application/json" }),
    body: JSON.stringify({
      instructions: "Be concise.",
      input: "Help me decide.",
      outputSchema,
    }),
  });

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { output: { answer: "safe" } });
  assert.equal(calls[0][0], "generate");
  assert.deepEqual(calls[0][2].outputSchema, outputSchema);
});

test("generate rejects an invalid schema before inference", async (t) => {
  const { calls, server } = fixture();
  t.after(() => server.close());
  const base = await start(server);
  const response = await fetch(`${base}/v1/generate`, {
    method: "POST",
    headers: headers({ "content-type": "application/json" }),
    body: JSON.stringify({
      instructions: "Be concise.",
      input: "Help me decide.",
      outputSchema: { type: "definitely-not-a-json-schema-type" },
    }),
  });
  assert.equal(response.status, 400);
  assert.equal(calls.length, 0);
});
