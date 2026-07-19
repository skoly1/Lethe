# Lethe Codex gateway

This is Lethe's loopback-only Node companion. It lets a local installation use its owner's supported ChatGPT/Codex subscription through the official `codex app-server` protocol. It uses app-server's JSONL stdio transport and device-code login; it never sends OAuth tokens through Lethe's HTTP API.

## Local run

The normal root command starts both Lethe and this companion:

```bash
npm run dev
```

To run the services in separate terminals, use `npm run dev:web` and
`npm run codex:gateway`. `npm run setup` installs this package's dependencies.

The default generation model is the `gpt-5.6` family alias for OpenAI Build
Week. Override it with `LETHE_CODEX_MODEL` only when intentionally testing a
different supported model. The selected model is returned to Lethe and stored
in each AI context receipt.

The server listens on `127.0.0.1:4318` by default. `npm run setup` writes the shared `LETHE_CODEX_GATEWAY_SECRET` to the root `.env.local`; the companion also accepts the standalone name `LETHE_GATEWAY_SECRET`. In local development only, omitting both uses the same loopback-only development secret as Lethe. `GET /health` is a minimal unauthenticated liveness check; every `/v1/*` route requires the shared bearer secret. User-scoped routes also require a stable, unguessable `x-lethe-session` value. Lethe derives it as HMAC-SHA256 of the verified Supabase user ID using the separate `LETHE_CODEX_IDENTITY_SECRET`; the raw user ID, session JWT, and HMAC key never reach this process or browser JavaScript.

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

This component is intentionally owner-local. It binds to loopback by default and
is not a hardened public multi-tenant service. Do not expose its port to a LAN or
the internet, and do not use it as a shared hosted inference gateway. The native
Codex process and its per-user state are why Lethe is distributed as a local-first
open-source app.
