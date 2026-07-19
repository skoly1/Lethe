import { existsSync, readFileSync } from "node:fs";
import process from "node:process";

const ENV_PATH = new URL("../.env.local", import.meta.url);

function parseEnv(source) {
  return Object.fromEntries(source.split(/\r?\n/).flatMap((line) => {
    const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
    return match ? [[match[1], match[2]]] : [];
  }));
}

function result(ok, label, detail) {
  console.log(`${ok ? "✓" : "✗"} ${label}${detail ? ` — ${detail}` : ""}`);
  return ok;
}

async function main() {
  console.log("\nLethe doctor\n");
  let healthy = true;
  healthy = result(Number(process.versions.node.split(".")[0]) >= 22, "Node.js", process.versions.node) && healthy;

  if (!existsSync(ENV_PATH)) {
    result(false, "Local configuration", "run npm run setup");
    process.exitCode = 1;
    return;
  }

  const env = parseEnv(readFileSync(ENV_PATH, "utf8"));
  healthy = result(Boolean(env.NEXT_PUBLIC_SUPABASE_URL && env.NEXT_PUBLIC_SUPABASE_ANON_KEY), "Supabase configuration") && healthy;
  const codexInstalled = existsSync(new URL("../codex-gateway/node_modules/@openai/codex", import.meta.url));
  healthy = result(codexInstalled, "Codex companion installation", codexInstalled ? "installed" : "run npm run setup") && healthy;

  try {
    const response = await fetch("http://127.0.0.1:4318/health", { signal: AbortSignal.timeout(2_000) });
    healthy = result(response.ok, "Codex companion", response.ok ? "running" : `HTTP ${response.status}`) && healthy;
  } catch {
    healthy = result(false, "Codex companion", "not running; start with npm run dev") && healthy;
  }

  if (env.NEXT_PUBLIC_SUPABASE_URL && env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
    try {
      const response = await fetch(`${env.NEXT_PUBLIC_SUPABASE_URL.replace(/\/$/, "")}/auth/v1/settings`, {
        headers: {
          apikey: env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
        },
        signal: AbortSignal.timeout(5_000),
      });
      healthy = result(response.ok, "Supabase project", response.ok ? "reachable" : "check the URL and publishable key") && healthy;
    } catch {
      healthy = result(false, "Supabase project", "could not be reached") && healthy;
    }
  }

  console.log(healthy ? "\nLethe is ready.\n" : "\nResolve the items above, then run npm run doctor again.\n");
  if (!healthy) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
