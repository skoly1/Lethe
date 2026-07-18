# Lethe Codex gateway

This is the stateful Node companion that lets Lethe use a user's supported ChatGPT/Codex subscription through the official `codex app-server` protocol. It uses app-server's JSONL stdio transport and device-code login; it never sends OAuth tokens through Lethe's HTTP API.

## Local run

From the Lethe repository root:

```bash
npm run codex:install
npm run codex:gateway
```

The server listens on `127.0.0.1:4318` by default. In local development only, omitting `LETHE_GATEWAY_SECRET` uses the same loopback-only development secret as Lethe. Always configure a random secret in production. `GET /health` is a minimal unauthenticated liveness check; every `/v1/*` route requires `Authorization: Bearer <LETHE_GATEWAY_SECRET>`. User-scoped routes also require a stable, unguessable `x-lethe-session` value. Lethe derives it as HMAC-SHA256 of the verified Supabase user ID using the separate `LETHE_CODEX_IDENTITY_SECRET`; the raw user ID, session JWT, and HMAC key never reach this process or browser JavaScript.

On macOS the companion uses the Codex runtime bundled with the ChatGPT desktop app when it is installed. Set `LETHE_CODEX_BIN` to override that path; other platforms use the Codex package installed inside this folder.

## HTTP contract

- `GET /v1/account`
- `POST /v1/auth/device` with `{}`
- `POST /v1/auth/logout` with `{}`
- `POST /v1/generate` with `{ instructions, input, outputSchema, model? }`

The device endpoint returns only `loginId`, OpenAI's `verificationUrl`, and `userCode`. Account responses contain status, auth mode, plan, email, and a sanitized login status. No access or refresh token is returned or logged.

## Isolation and safety

- Each session id is SHA-256-derived into a separate `CODEX_HOME`; the raw session id is not used as a path or logged.
- Credentials use Codex's file store inside that private directory. The process uses a private `0077` umask, directories are mode `0700`, and the enforced config is mode `0600`.
- Every generation uses a fresh empty working directory and ephemeral thread, `approvalPolicy: never`, explicit network-off plus read-only sandboxing, disabled shell/web/app/plugin features, and a no-tools developer instruction. Any observed tool item or server-initiated tool request fails the generation, and the temporary directory is removed afterward.
- Inputs, JSON schemas, output size, model ids, CORS origins, body size, process count, idle lifetime, and timeouts are bounded.
- Codex stderr is discarded so authentication material cannot enter application logs.

For a non-local deployment, set a random `LETHE_GATEWAY_SECRET` here and the same value as `LETHE_CODEX_GATEWAY_SECRET` on Lethe's server. Set a different stable 32+ character `LETHE_CODEX_IDENTITY_SECRET` on Lethe only; rotating it makes existing credential homes unreachable until users reconnect. Place the data directory on an encrypted persistent volume, run one gateway replica (or use sticky session routing), terminate TLS in front of it, and authenticate Lethe users before deriving `x-lethe-session`. CORS is defense in depth, not user authentication.

The current Codex protocol exposes read-only sandboxing but not a supported per-request readable-root restriction in the installed runtime. Tool features are disabled and tool attempts fail closed, but this is still an owner-local companion, not a hardened public multi-tenant service. A public deployment needs an additional OS/container isolation boundary per user.

This process cannot run inside Lethe's Cloudflare Worker/Sites runtime because it must spawn the native Codex executable and keep per-user state. Deploy the included container to a stateful container host and point Lethe's server-only proxy at it.
