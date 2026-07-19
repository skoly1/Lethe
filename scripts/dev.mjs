import { spawn } from "node:child_process";
import path from "node:path";
import process from "node:process";

const children = [];
let stopping = false;

function start(name, args, options = {}) {
  const child = spawn(process.execPath, args, {
    cwd: options.cwd ?? process.cwd(),
    env: { ...process.env, ...options.env },
    stdio: "inherit",
  });
  children.push({ name, child });
  child.once("error", (error) => {
    console.error(`${name} could not start: ${error.message}`);
    shutdown(1);
  });
  child.once("exit", (code, signal) => {
    if (stopping) return;
    const reason = signal ? `signal ${signal}` : `exit code ${code ?? 1}`;
    console.error(`${name} stopped (${reason}). Stopping Lethe.`);
    shutdown(code ?? 1);
  });
}

function stopChild(child, signal) {
  if (!child.pid || child.exitCode !== null) return;
  try {
    child.kill(signal);
  } catch {
    // The process may have completed between the exitCode check and kill.
  }
}

function shutdown(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const { child } of children) stopChild(child, "SIGTERM");
  const exits = children.map(({ child }) => (
    child.exitCode !== null
      ? Promise.resolve()
      : new Promise((resolve) => child.once("exit", resolve))
  ));
  const timeout = new Promise((resolve) => setTimeout(resolve, 2_500));
  Promise.race([Promise.all(exits), timeout]).finally(() => {
    for (const { child } of children) stopChild(child, "SIGKILL");
    process.exit(code);
  });
}

process.once("SIGINT", () => shutdown(0));
process.once("SIGTERM", () => shutdown(0));

console.log("Starting Lethe and its private Codex companion…\n");
start(
  "Codex companion",
  ["--env-file-if-exists=../.env.local", "src/server.mjs"],
  { cwd: path.join(process.cwd(), "codex-gateway") },
);
start(
  "Lethe web app",
  [path.join(process.cwd(), "node_modules/vinext/dist/cli.js"), "dev"],
  { env: { WRANGLER_LOG_PATH: ".wrangler/wrangler.log" } },
);
