# Lethe

**The right to outgrow your AI.**

Lethe is an identity debugger for personal AI. It extracts evidence-backed self-claims from conversation history, shows which memories steer a recommendation, and runs a counterfactual crossing:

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

The app works immediately in demo mode. To switch on the live system:

1. Create a Supabase project.
2. Apply `supabase/migrations/202607180001_initial_schema.sql`.
3. Enable anonymous sign-ins in Supabase Authentication settings.
4. Add the Supabase URL, anon key, and an OpenAI API key to `.env.local`.
5. Set `NEXT_PUBLIC_DEMO_MODE=false`.

No service-role key is required. Every persisted table has user-scoped Row Level Security.

## Product routes

- `POST /api/extract` — turns imported conversation text into structured memories and evidence.
- `POST /api/recommend` — produces a traceable recommendation from a memory profile.
- `POST /api/compare` — runs isolated Mnemosyne/Lethe branches, compares them, and persists the receipt when signed in.
- `GET|POST /api/memories` — loads or imports the signed-in user's memory river.
- `PATCH /api/memories/:id` — contextualizes, rewrites, or releases a memory with an immutable event receipt.

## Verify

```bash
npm run typecheck
npm run lint
npm test
```
