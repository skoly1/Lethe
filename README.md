# Lethe

**The right to outgrow your AI.**

Lethe is a local-first, open-source growth journal with a whole-user context
Brain. You record ordinary moments, ask for grounded guidance, approve the
patterns worth carrying forward, and keep control of both your data and your AI
connection.

This is not a hosted SaaS product. Each person runs their own copy:

- your journal, account and Brain live in **your Supabase project**;
- your ChatGPT/Codex credential remains on **your computer**;
- the local Codex companion has no command, file, web or plugin tools; and
- an OpenAI API key is an optional fallback, never a requirement.

## OpenAI Build Week

Lethe was built for the **Apps for Your Life** track during the July 2026
OpenAI Build Week submission period. The visible commit history begins on July
18 and documents the product evolving from an identity-debugger prototype into
a complete local journal, consent-based Brain and secured Codex companion.

Codex accelerated the implementation of the React experience, Supabase schema,
Row Level Security, transactional retry design, structured-output contracts,
local ChatGPT connection, automated tests and iterative visual states. The key
product decisions remained human-led:

- use the myth of Lethe as a privacy gesture, not decorative roleplay;
- remember the whole person without dumping their full transcript into prompts;
- require approval before a suggested pattern becomes durable memory;
- show a receipt for every piece of remembered context used by AI;
- avoid streaks and shame mechanics in a reflective product; and
- distribute Lethe as an owner-controlled open-source app rather than a SaaS.

At runtime, both AI paths default to the `gpt-5.6` family alias. API-key users
call GPT-5.6 through the Responses API with Structured Outputs. Subscription
users connect through the native Codex app-server companion, which is pinned to
the same model alias and records the selected model in each context
receipt. The prompts, schemas and provenance rules are shared across providers.

See [`docs/submission/devpost.md`](docs/submission/devpost.md) for the complete
submission copy, testing notes and demo-video script.

## Submission media

The Devpost gallery screenshots, YouTube cover and finished narrated demo are
in [`docs/submission`](docs/submission). They use the deterministic sample
journal, so no real account or private journal data appears in the submission.

The 2:15 demo is built with Remotion at 1920 × 1080 and 30 fps. Its editable
source and render instructions live in [`video`](video):

```bash
cd video
npm install
npm run render
```

The rendered MP4 is intentionally excluded from Git because it is a generated
17 MB upload artifact. The source, narration, screenshots and cover remain
versioned and reproducible.

## What makes Lethe different

Most AI chats remember a thread. Lethe remembers a person—with consent.

The Brain builds a bounded, inspectable context pack from relevant and recent
journal moments, explicitly pinned moments, user-approved working patterns and
prior Lethe advice. It does not paste a lifetime transcript into every prompt.
Every response includes a “What Lethe remembered” receipt showing what shaped
the answer, what was merely considered, which model answered and which persona
version was used.

Journal text is never silently promoted into a lasting pattern. After a
reflection, you may explicitly carry one small experiment forward. Lethe later
asks what happened without streaks, scores, overdue counters or missed-day
punishment.

Lethe also provides a controlled counterfactual:

- **Mnemosyne** answers with the remembered profile.
- **Lethe** releases selected memories for one isolated answer.
- A memory check explains what changed and which memories mattered.

The voice is calm, direct and grounded in the ancient tension between Lethe and
Mnemosyne: release a burden without erasing the fact or its lesson. The
historical basis and persona rubric live in
[`docs/lethe-persona.md`](docs/lethe-persona.md).

## Requirements

- Node.js 22.13 or newer
- A free or paid Supabase project
- A ChatGPT plan with Codex access, or an OpenAI API key
- Git

## Quick start

### Judge preview — no account or AI credentials

```bash
npm install
npm run demo
```

Open [http://localhost:3000](http://localhost:3000) and choose **Open a sample
journal**. This deterministic profile demonstrates the product experience and
never persists data or contacts an AI provider. Continue with the full setup
below to test live journaling, Brain recall and GPT-5.6 responses.

### 1. Clone and configure

```bash
git clone YOUR_LETHE_REPOSITORY_URL
cd Lethe
npm install
npm run setup
```

The setup assistant asks for the project URL and publishable key from
**Supabase → Project Settings → API**. It then creates `.env.local`, generates
private local secrets and installs the Codex companion.

Never use a Supabase service-role key here. Lethe needs only the project URL and
publishable/anonymous key; Row Level Security protects every user-owned table.

### 2. Apply the database

```bash
npx supabase init
npx supabase login
npx supabase link --project-ref YOUR_PROJECT_REF
npx supabase db push
```

The project reference is the first part of your Supabase hostname. For
`https://example.supabase.co`, it is `example`.

In **Supabase → Authentication → URL Configuration**, add:

```text
http://localhost:3000/auth/callback
```

Keep the Email provider enabled. You may disable email confirmation while
evaluating locally, or keep it enabled and use the confirmation link Supabase
sends.

### 3. Start everything

```bash
npm run dev
```

This one command starts the web app and its loopback-only Codex companion. Open
[http://localhost:3000](http://localhost:3000), create a Lethe account, then
open the account menu and choose **Connect ChatGPT**. Lethe shows an OpenAI
device code; approve it in the browser and return to the app.

Your ChatGPT password and OAuth tokens never pass through the Lethe browser app
or Supabase.

## Useful commands

| Command | Purpose |
| --- | --- |
| `npm run setup` | Configure Supabase, generate local secrets and install Codex |
| `npm run demo` | Start the credential-free sample journal for judging |
| `npm run dev` | Start Lethe and the Codex companion together |
| `npm run dev:web` | Start only the web app |
| `npm run codex:gateway` | Start only the Codex companion |
| `npm run doctor` | Check local configuration, Supabase reachability and companion health |
| `npm run supabase:push` | Apply pending migrations to the linked Supabase project |
| `npm run typecheck` | Check TypeScript |
| `npm run lint` | Run ESLint |
| `npm test` | Build and run contract tests |
| `npm run test:gateway` | Run the companion security and protocol tests |

## Optional OpenAI API fallback

ChatGPT subscription access and OpenAI API billing are separate. If you prefer
API billing, add a server-side key to `.env.local`:

```text
OPENAI_API_KEY=your_key_here
OPENAI_MODEL=gpt-5.6
```

When the Codex companion is connected, Lethe prefers it. Otherwise the local
server uses the API key. The key is never included in browser JavaScript.

## Architecture

```text
Browser on localhost
  ├─ Supabase Auth + Postgres ── your journal, Brain and receipts
  └─ Lethe server
       ├─ Codex companion on 127.0.0.1:4318 ── your ChatGPT connection
       └─ OpenAI Responses API ─────────────── optional fallback
```

The companion maintains a separate private Codex credential home for every
verified Supabase user. The directory is chosen through an opaque server-side
HMAC; raw user IDs, Supabase sessions and OAuth tokens never cross that
boundary. Generation runs in a fresh empty directory with network, shell, file,
web, app and plugin tools disabled.

The companion is owner-local infrastructure. Do not expose port `4318` to a LAN
or the internet and do not operate it as a shared public inference service. Its
security contract and HTTP interface are documented in
[`codex-gateway/README.md`](codex-gateway/README.md).

## Data and trust model

- Every persistent record is owned by the authenticated Supabase user.
- Row Level Security is enabled on every user-owned table.
- Transactional RPCs derive ownership from `auth.uid()`, not request data.
- Journal saves and AI receipts use client operation IDs for safe retries.
- Draft journal text stays in the current browser tab until saved.
- Brain recall can be disabled for questions and reflections.
- Canonical journal entries remain separate from rebuildable search indexes.
- ChatGPT credentials never enter Supabase or browser JavaScript.

The clearly labelled sample journal works without an account. It is
deterministic, is not persisted and never contacts an AI provider.

## Project structure

```text
app/                 App routes and server APIs
components/          Lethe interface and authentication UI
lib/lethe/           Brain, persona, journal and memory rules
lib/codex/           Server-side companion proxy and identity isolation
codex-gateway/       Loopback Codex app-server companion
supabase/migrations/ Complete database migration chain
supabase/tests/      SQL regression tests
tests/               Runtime and contract tests
docs/                Product and persona documentation
```

## Troubleshooting

Run the local health check first:

```bash
npm run doctor
```

If Lethe says the Codex companion is stopped, stop the old development process
and restart with `npm run dev`. If Supabase is reachable but journal requests
report missing tables or functions, run `npx supabase db push`. If
authentication redirects fail, confirm that `http://localhost:3000/auth/callback`
is in Supabase's redirect allow list.

## Contributing and security

Lethe is MIT licensed. Contributions are welcome; read
[`CONTRIBUTING.md`](CONTRIBUTING.md) before opening a pull request. For security
issues, follow [`SECURITY.md`](SECURITY.md) and avoid publishing credential or
private-journal details in a public issue.
