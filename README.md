# Lethe

**The right to outgrow your AI.**

Lethe is a conversation-first personal AI with an unusual safety valve: it notices when a remembered belief changes its advice. Users ask ordinary questions in one calm chat, while memory, imports, recent decisions, and the counterfactual comparison stay progressively disclosed.

Behind each answer, Lethe runs a controlled experiment:

- **Mnemosyne** keeps the remembered profile.
- **Lethe** releases selected memories for one isolated answer.
- A compact **memory check** appears in the chat only when it is useful.
- Expanding it reveals what changed, how sensitive the answer was, and which memories mattered.

Users create a Lethe account, then log one explicit memory directly in the composer or import a longer conversation and approve extracted claims before anything is saved. Email/password authentication, profile data, memories, and saved crossings all use the same Supabase user identity.

## Stack

- Next-compatible App Router on Vinext + Cloudflare Workers
- TypeScript, React 19, Tailwind CSS
- OpenAI Responses API with Structured Outputs (`gpt-5.6` by default)
- Supabase Auth, Postgres, and Row Level Security

## Run locally

```bash
cp .env.example .env.local
npm install
npm run dev
```

To use a supported ChatGPT/Codex subscription instead of an API key, Lethe also
needs the stateful Codex companion in `codex-gateway/`:

```bash
npm run codex:install
npm run codex:gateway
```

See [`codex-gateway/README.md`](codex-gateway/README.md) for its HTTP contract,
security boundary, persistence requirements, and container deployment notes.

Each ChatGPT credential home is selected by an opaque server-side HMAC of the
verified Supabase user ID. ChatGPT tokens remain inside the companion and are
never stored in Supabase or exposed to the browser. Set a stable
`LETHE_CODEX_IDENTITY_SECRET` before connecting accounts; changing it requires
users to connect ChatGPT again.

The clearly labeled preview profile works without an account and is never persisted or sent to an AI provider. To switch on the live system:

1. Create a Supabase project.
2. Apply every file in `supabase/migrations/` in timestamp order.
3. Keep the Email provider enabled in Supabase Authentication settings.
4. Add `http://localhost:3000/auth/callback` (and the deployed equivalent) to the Auth redirect allow list.
5. Add the Supabase URL and publishable key to `.env.local`.
6. Configure either an OpenAI API key or the local Codex companion.

No service-role key is required. Every persisted table has user-scoped Row Level Security.

Supabase may require email confirmation. Lethe handles both immediate sessions
and confirmation links through `/auth/callback`; it also supports password reset
links through the same callback. For production email delivery, configure custom
SMTP in Supabase rather than relying on the development mail limits.

## Product routes

- `POST /api/extract` — turns imported conversation text into structured memories and evidence.
- `POST /api/recommend` — produces a traceable recommendation from a memory profile.
- `POST /api/compare` — runs isolated Mnemosyne/Lethe branches, compares them, and persists the receipt when signed in.
- `GET /api/crossings` — returns reopenable saved decisions with both recommendations and their memory influences.
- `GET|POST /api/memories` — loads or imports the signed-in user's memory river.
- `PATCH /api/memories/:id` — contextualizes, rewrites, or releases a memory with an immutable event receipt.
- `GET|PATCH /api/profile` — loads or updates the signed-in user's display profile.
- `GET|POST /api/codex/*` — manages only the signed-in user's isolated local ChatGPT connection.

All real AI routes require a verified Lethe account. The only public generation-like route is the deterministic sample comparison; it does not contact OpenAI or persist data.

## Verify

```bash
npm run typecheck
npm run lint
npm test
```

For the remote persistence smoke test, create an ordinary test account first and
set `LETHE_TEST_EMAIL` and `LETHE_TEST_PASSWORD`, then run `npm run test:backend`.
