import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const packageJson = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");
const envExample = readFileSync(new URL("../.env.example", import.meta.url), "utf8");
const gatewayConfig = readFileSync(new URL("../codex-gateway/src/config.mjs", import.meta.url), "utf8");
const interfaceSource = readFileSync(new URL("../components/lethe-app.tsx", import.meta.url), "utf8");

test("one command starts the local app and its Codex companion", () => {
  assert.match(packageJson.scripts.dev, /scripts\/dev\.mjs/);
  assert.equal(packageJson.scripts.setup, "node scripts/setup.mjs");
  assert.equal(packageJson.scripts.doctor, "node scripts/doctor.mjs");
  assert.match(interfaceSource, /The Codex companion is stopped/);
  assert.match(interfaceSource, /npm run dev/);
});

test("the public repository describes an owner-local security boundary", () => {
  assert.equal(packageJson.license, "MIT");
  assert.match(readme, /This is not a hosted SaaS product/);
  assert.match(readme, /OpenAI Build Week/);
  assert.match(readme, /Do not expose port `4318`/);
  assert.match(envExample, /LETHE_CODEX_GATEWAY_URL=http:\/\/127\.0\.0\.1:4318/);
  assert.match(envExample, /LETHE_CODEX_MODEL=gpt-5\.6/);
  assert.match(gatewayConfig, /env\.LETHE_CODEX_GATEWAY_SECRET/);
  assert.match(gatewayConfig, /LETHE_GATEWAY_HOST \?\? "127\.0\.0\.1"/);
});
