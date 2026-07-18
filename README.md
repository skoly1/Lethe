# Lethe

**The right to outgrow your AI.**

Lethe is a controlled experiment for personal AI memory. It extracts evidence-backed self-claims from conversation history, lets the user approve them, and shows how a recommendation changes when selected memories sit out one branch:

- **Mnemosyne** keeps the remembered profile.
- **Lethe** releases selected memories for one isolated answer.
- A **crossing receipt** explains what changed, how sensitive the answer was, and which memories mattered.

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
- `GET /api/crossings` — returns the signed-in user's latest crossing receipts.
- `GET|POST /api/memories` — loads or imports the signed-in user's memory river.
- `PATCH /api/memories/:id` — contextualizes, rewrites, or releases a memory with an immutable event receipt.

## Verify

```bash
npm run typecheck
npm run lint
npm test
```
