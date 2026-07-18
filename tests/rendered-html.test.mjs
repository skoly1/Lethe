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

test("server-renders the conversation-first Lethe app", async () => {
  const response = await render();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);

  const html = await response.text();
  assert.match(html, /<title>Lethe — Advice that can question its memory<\/title>/i);
  assert.match(html, /What are you trying to figure out/i);
  assert.match(html, /Ask normally\. I’ll answer first/i);
  assert.match(html, /Log something I learned/i);
  assert.match(html, /Ask for advice/i);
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
