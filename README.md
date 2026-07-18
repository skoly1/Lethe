# Lethe

**The right to outgrow your AI.**

Lethe is a conversation-first personal AI with an unusual safety valve: it notices when a remembered belief changes its advice. Users ask ordinary questions in one calm chat, while memory, imports, recent decisions, and the counterfactual comparison stay progressively disclosed.

Behind each answer, Lethe runs a controlled experiment:

- **Mnemosyne** keeps the remembered profile.
- **Lethe** releases selected memories for one isolated answer.
- A compact **memory check** appears in the chat only when it is useful.
- Expanding it reveals what changed, how sensitive the answer was, and which memories mattered.

Users can also log one explicit memory directly in the composer or import a longer conversation and approve extracted claims before anything is saved.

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

The clearly labeled example profile works without external services and is never persisted automatically. To switch on the live system:

1. Create a Supabase project.
2. Apply every file in `supabase/migrations/` in timestamp order.
3. Enable anonymous sign-ins in Supabase Authentication settings.
4. Add the Supabase URL, anon key, and an OpenAI API key to `.env.local`.

No service-role key is required. Every persisted table has user-scoped Row Level Security.

## Product routes

- `POST /api/extract` — turns imported conversation text into structured memories and evidence.
- `POST /api/recommend` — produces a traceable recommendation from a memory profile.
- `POST /api/compare` — runs isolated Mnemosyne/Lethe branches, compares them, and persists the receipt when signed in.
- `GET /api/crossings` — returns reopenable saved decisions with both recommendations and their memory influences.
- `GET|POST /api/memories` — loads or imports the signed-in user's memory river.
- `PATCH /api/memories/:id` — contextualizes, rewrites, or releases a memory with an immutable event receipt.

## Verify

```bash
npm run typecheck
npm run lint
npm test
```
