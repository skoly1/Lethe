import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createInterface } from "node:readline/promises";
import process from "node:process";

const ENV_PATH = new URL("../.env.local", import.meta.url);
const EXAMPLE_PATH = new URL("../.env.example", import.meta.url);
const MINIMUM_NODE = [22, 13, 0];

function nodeIsSupported() {
  const current = process.versions.node.split(".").map(Number);
  for (let index = 0; index < MINIMUM_NODE.length; index += 1) {
    if (current[index] > MINIMUM_NODE[index]) return true;
    if (current[index] < MINIMUM_NODE[index]) return false;
  }
  return true;
}

function parseEnv(source) {
  const values = new Map();
  for (const line of source.split(/\r?\n/)) {
    const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (match) values.set(match[1], match[2]);
  }
  return values;
}

function setEnv(source, name, value) {
  const next = `${name}=${value}`;
  const pattern = new RegExp(`^${name}=.*$`, "m");
  if (pattern.test(source)) return source.replace(pattern, next);
  return `${source.trimEnd()}\n${next}\n`;
}

function supabaseProjectRef(url) {
  try {
    const parsed = new URL(url);
    if (!parsed.hostname.endsWith(".supabase.co")) return null;
    return parsed.hostname.slice(0, -".supabase.co".length) || null;
  } catch {
    return null;
  }
}

function maskedDefault(value) {
  return value ? " [press Enter to keep the saved value]" : "";
}

async function main() {
  if (!nodeIsSupported()) {
    console.error(`Lethe requires Node.js ${MINIMUM_NODE.join(".")} or newer. Current: ${process.versions.node}`);
    process.exitCode = 1;
    return;
  }

  const existing = existsSync(ENV_PATH) ? readFileSync(ENV_PATH, "utf8") : "";
  let source = existing || readFileSync(EXAMPLE_PATH, "utf8");
  const values = parseEnv(source);
  const terminal = createInterface({ input: process.stdin, output: process.stdout });

  console.log("\nLethe local setup\n");
  console.log("Your journal stays in your Supabase project. Your ChatGPT credential stays on this computer.\n");

  const savedUrl = values.get("NEXT_PUBLIC_SUPABASE_URL") ?? "";
  const enteredUrl = (await terminal.question(`Supabase project URL${maskedDefault(savedUrl)}: `)).trim();
  const supabaseUrl = enteredUrl || savedUrl;

  const savedKey = values.get("NEXT_PUBLIC_SUPABASE_ANON_KEY") ?? "";
  const enteredKey = (await terminal.question(`Supabase publishable key${maskedDefault(savedKey)}: `)).trim();
  const supabaseKey = enteredKey || savedKey;
  terminal.close();

  if (!supabaseUrl || !supabaseKey) {
    console.error("\nA Supabase project URL and publishable key are required for private accounts and storage.");
    process.exitCode = 1;
    return;
  }

  try {
    const parsed = new URL(supabaseUrl);
    if (parsed.protocol !== "https:") throw new Error();
  } catch {
    console.error("\nThe Supabase project URL must be a valid https:// URL.");
    process.exitCode = 1;
    return;
  }

  source = setEnv(source, "NEXT_PUBLIC_SUPABASE_URL", supabaseUrl.replace(/\/$/, ""));
  source = setEnv(source, "NEXT_PUBLIC_SUPABASE_ANON_KEY", supabaseKey);
  source = setEnv(source, "NEXT_PUBLIC_SITE_URL", "http://localhost:3000");
  source = setEnv(source, "LETHE_CODEX_GATEWAY_URL", "http://127.0.0.1:4318");
  if (!values.get("LETHE_CODEX_MODEL")) {
    source = setEnv(source, "LETHE_CODEX_MODEL", "gpt-5.6");
  }

  if (!values.get("LETHE_CODEX_GATEWAY_SECRET")) {
    source = setEnv(source, "LETHE_CODEX_GATEWAY_SECRET", randomBytes(32).toString("hex"));
  }
  if (!values.get("LETHE_CODEX_IDENTITY_SECRET")) {
    source = setEnv(source, "LETHE_CODEX_IDENTITY_SECRET", randomBytes(32).toString("hex"));
  }

  writeFileSync(ENV_PATH, source, { mode: 0o600 });
  console.log("\nInstalling the local Codex companion…");
  execFileSync(process.platform === "win32" ? "npm.cmd" : "npm", ["--prefix", "codex-gateway", "install"], {
    cwd: new URL("..", import.meta.url),
    stdio: "inherit",
  });

  const projectRef = supabaseProjectRef(supabaseUrl);
  console.log("\nLocal configuration is ready.");
  console.log("\nApply the database migrations once:");
  console.log("  npx supabase init");
  console.log("  npx supabase login");
  console.log(`  npx supabase link${projectRef ? ` --project-ref ${projectRef}` : " --project-ref YOUR_PROJECT_REF"}`);
  console.log("  npx supabase db push");
  console.log("\nThen start the complete local app:");
  console.log("  npm run dev\n");
}

main().catch((error) => {
  console.error(`\nSetup failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
