import assert from "node:assert/strict";
import test from "node:test";

async function render() {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("test", `${process.pid}-${Date.now()}`);
  const { default: worker } = await import(workerUrl.href);
  return worker.fetch(
    new Request("http://localhost/", { headers: { accept: "text/html" } }),
    { ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) } },
    { waitUntil() {}, passThroughOnException() {} },
  );
}

async function callApi(path, init) {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("test", `${process.pid}-${Date.now()}-${Math.random()}`);
  const { default: worker } = await import(workerUrl.href);
  return worker.fetch(
    new Request(`http://localhost${path}`, init),
    { ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) } },
    { waitUntil() {}, passThroughOnException() {} },
  );
}

test("server-renders the private account bootstrap", async () => {
  const response = await render();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);

  const html = await response.text();
  assert.match(html, /<title>Lethe — A private journal for becoming<\/title>/i);
  assert.match(html, /Opening your private Lethe journal/i);
  assert.doesNotMatch(html, /THE PRODUCT IN THREE STEPS|How it works|Try the example/i);
  assert.doesNotMatch(html, /One three-year-old memory changed the answer/i);
  assert.doesNotMatch(html, /codex-preview|react-loading-skeleton/i);
});

test("keeps sample comparisons explicit and unsaved", async () => {
  const response = await callApi("/api/compare", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      demo: true,
      question: "Should I accept a role that includes managing a small team?",
      memories: [
        {
          id: "memory-management",
          claim: "I do not want to manage people.",
          detail: "An example belief.",
          kind: "aversion",
          status: "active",
          temporalScope: "situational",
          confidence: 0.91,
          firstSeenAt: "2023-02-14",
          lastConfirmedAt: "2023-09-03",
          reviewAt: "2026-07-18",
          context: null,
          evidence: [],
        },
      ],
      releasedMemoryIds: ["memory-management"],
    }),
  });

  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.mode, "demo");
  assert.equal(body.persisted, false);
  assert.equal(body.crossingId, null);
  assert.equal(body.receipt.sensitivityScore, 87);
});

test("requires a Lethe account before private journal or AI requests", async () => {
  const requests = [
    ["/api/journal", { method: "GET" }],
    ["/api/extract", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        title: "Private note",
        text: "I protect quiet mornings because they help me do focused work.",
      }),
    }],
    ["/api/recommend", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ question: "Should I change my routine?", memories: [] }),
    }],
    ["/api/codex/account", { method: "GET" }],
  ];

  for (const [path, init] of requests) {
    const response = await callApi(path, init);
    assert.equal(response.status, 401, path);
    const body = await response.json();
    assert.equal(body.code, "lethe_auth_required", path);
  }
});
