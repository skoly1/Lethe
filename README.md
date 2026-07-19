# Lethe

**The right to outgrow your AI.**

Lethe is a private growth journal with a whole-user context Brain. People log ordinary moments, receive a grounded reflection, keep only the patterns they approve, and ask for help without having to start a new isolated chat for every part of their life.

After a reflection, a person may explicitly **carry one small experiment forward**. On or after the next local day, Lethe asks what actually happened. A written outcome becomes a new journal moment linked to the original; “I didn’t try it” and “Set it down” close the loop without manufacturing evidence. There are no streaks, scores, overdue counts, or missed-day penalties.

Every live AI surface uses one versioned Lethe persona: calm, direct, and grounded in the ancient tension between Lethe and Mnemosyne. It helps users release a burden without erasing the fact or lesson. The historical basis, product interpretation, field rules, and evaluation rubric live in [`docs/lethe-persona.md`](docs/lethe-persona.md).

The Brain does not paste a lifetime transcript into every prompt. It builds a bounded, inspectable context pack from:

- relevant and recent journal moments;
- user-approved working patterns;
- prior Lethe advice, used for continuity rather than evidence; and
- any journal moment the user explicitly pins.

Each answer includes a collapsed “What Lethe remembered” receipt. It distinguishes context that shaped the answer from context that was only considered, and records the AI provider, model, and Lethe persona version. Brain recall can be turned off for both questions and journal reflections; an explicitly pinned moment still works. Canonical journal entries remain separate from rebuildable search indexes, and journal text is never silently promoted into a lasting pattern.

Journal saves, advice, reflections, and carry resolutions use client operation IDs and transactional database functions. Retrying after a timeout returns the canonical saved result rather than duplicating private data. Draft journal text is kept only in the current browser tab until it is saved, and partial profile failures never clear an already loaded journal.

Lethe also keeps its original safety valve. For an approved pattern, it can run a controlled counterfactual:

- **Mnemosyne** keeps the remembered profile.
- **Lethe** releases selected memories for one isolated answer.
- A compact **memory check** appears in the chat only when it is useful.
- Expanding it reveals what changed, how sensitive the answer was, and which memories mattered.

Users create a Lethe account, then write a journal entry or import an older conversation. Suggested patterns require explicit approval before joining the Brain. Email/password authentication, journal data, patterns, advice receipts, and saved counterfactuals all use the same Supabase user identity.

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
- `GET|POST /api/journal` — loads or saves private journal moments.
- `POST /api/journal/:id/reflect` — reflects on one entry with optional Brain recall and a stored context receipt.
- `GET|POST /api/journal/carries` — loads carried steps or explicitly carries one saved reflection into the next day.
- `POST /api/journal/carries/:id/resolve` — idempotently records an outcome, “not tried,” or release.
- `POST /api/recommend` — builds an owner-scoped Brain context pack and atomically saves a traceable answer.
- `GET /api/advice` — returns saved normal answers with their exact historical context receipts.
- `GET /api/brain` — returns counts for the signed-in user's journal, approved patterns, and prior advice.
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

The test command builds the production bundle and runs the route, schema, identity, daily-return, retry, and memory-hardening contracts. The executable database regression suites live in `supabase/tests/` and are intended to run after the migration chain against a disposable Supabase/Postgres database.

For the remote persistence smoke test, create an ordinary test account first and
set `LETHE_TEST_EMAIL` and `LETHE_TEST_PASSWORD`, then run `npm run test:backend`.
