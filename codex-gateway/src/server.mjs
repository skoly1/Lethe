import { loadConfig } from "./config.mjs";
import { createGatewayServer } from "./http-server.mjs";
import { SessionManager } from "./session-manager.mjs";

process.umask(0o077);

const config = loadConfig();
const manager = new SessionManager(config);
await manager.initialize();
const server = createGatewayServer({ config, manager });

server.listen(config.port, config.host, () => {
  // Never print auth, session, request, or Codex stderr data.
  console.log(`Lethe Codex gateway listening on http://${config.host}:${config.port}`);
});

let closing = false;
async function shutdown() {
  if (closing) return;
  closing = true;
  server.close();
  await manager.close();
  process.exit(0);
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
