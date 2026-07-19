# Lethe — Devpost submission kit

This file contains ready-to-paste copy and the remaining submission checklist
for OpenAI Build Week. Replace every `[REQUIRED]` marker before submitting.

## Project overview

**Project name**

Lethe — A private journal for becoming

**Elevator pitch**

A local-first AI journal that remembers your life with consent, shows exactly
what shaped each answer, and helps you release old patterns without erasing
their lessons.

**Category**

Apps for Your Life

**Thumbnail**

Upload [`devpost-thumbnail.png`](devpost-thumbnail.png). It is 1536 × 1024,
the recommended 3:2 ratio.

## About the project

```markdown
## Inspiration

I had recently been reading Greek mythology and wanted to create something
genuinely useful inspired by one of its gods. While exploring different myths,
Lethe's purpose immediately excited me: forgetting did not have to mean losing
everything; it could mean releasing what no longer needs to control you.

That became the idea for Lethe. I imagined an app anyone could use to log the
moments of everyday life, learn from them, avoid repeating the same mistakes
and gradually improve—with a thoughtful companion that can stay with them for
years. The goal was not another diary or isolated chatbot, but a private place
where memory helps someone become who they want to be.

## What it does

Lethe is a local-first growth journal with a whole-user context Brain. A person
records ordinary moments, receives grounded reflections, asks for advice across
their life, and explicitly approves only the patterns worth carrying forward.

The Brain does not paste a lifetime transcript into every prompt. It assembles
a bounded context pack from relevant and recent journal moments, pinned
moments, user-approved patterns and prior Lethe advice. Every answer contains a
“What Lethe remembered” receipt showing what shaped the response, what was only
considered, and which model and persona version were used.

Lethe also provides a controlled counterfactual. Mnemosyne answers with the
remembered profile; Lethe temporarily releases selected memories for an
isolated answer. The resulting memory check reveals whether an old pattern is
actually steering the recommendation.

After a reflection, a user may carry one small experiment forward. Lethe later
asks what happened, without streaks, overdue counters or shame mechanics.

## How we built it

I used Codex for literally every stage of the project, starting from a blank
folder: exploring the mythology, shaping the product, planning the experience,
writing the frontend and backend, building the Supabase schema and policies,
debugging the local ChatGPT connection, refining Lethe's personality and
testing complete user journeys with Playwright. Building this way was an
excellent experience because I could move continuously from an idea, to a
working feature, to verification without breaking the creative flow.

Under the hood, Lethe uses React, TypeScript and a Next-compatible App Router.
Supabase provides email authentication, Postgres persistence and Row Level
Security. Journal saves, reflections, recommendations and follow-up resolutions
use transactional database functions and client operation IDs, so retries
return the canonical result rather than duplicating private data.

Both AI paths default to the GPT-5.6 family alias. API-key users call GPT-5.6
through the OpenAI Responses API with Structured Outputs. ChatGPT subscribers
can instead connect a loopback-only Codex app-server companion. OAuth tokens
stay in a private credential home on the owner’s computer; the browser and
Supabase never receive them. The companion runs generation in fresh empty
directories with command, file, network, web, app and plugin tools disabled.

## How Codex accelerated the project

Codex was the primary engineering collaborator throughout the Build Week
implementation. It helped turn product conversations into working vertical
slices: the Supabase schema and RLS policies, transactional retry semantics,
the bounded Brain retrieval system, context provenance receipts, the Codex
app-server bridge, structured-output schemas, automated regression tests and
the responsive four-state Lethe presence animation.

Codex also shortened the design loop. We repeatedly tested the live app,
identified where it felt like a generic SaaS dashboard or chatbot, and rebuilt
the experience around two clear gestures: Lethe looks away while the user
journals and turns to listen when asked for help.

The human decisions were the product boundaries: user-approved durable memory,
no silent identity inference, receipts for recalled context, no streak-based
pressure, a measured mythic voice, and a local-first open-source distribution
model.

## Challenges

The hardest creative challenge was bringing the personality of Lethe into the
product without turning her into excessive mythological roleplay. She needed to
feel calm, private and present: looking away while someone journals, turning to
listen when asked, and speaking with the restraint of a companion rather than a
generic assistant. Codex helped research that balance and turn it into the
visual design, animation and agent voice.

The hardest trust challenge was making whole-person memory useful without
making it creepy. Relevance had to be bounded, inspectable and revocable. A
second challenge was reliability: an AI request can time out after the database
has committed, so every important write needed idempotent operation IDs and
transactional replay. The local ChatGPT connection added a third security
boundary because OAuth material could not enter browser JavaScript, Supabase or
application logs.

## Accomplishments

- A working consent-based Brain rather than an opaque transcript dump
- Stored context receipts with provider, model and persona provenance
- User-controlled recall, pinned moments and explicit pattern approval
- A controlled Lethe/Mnemosyne memory counterfactual
- A gentle next-day return ritual without gamified pressure
- A loopback-only ChatGPT/Codex connection with tools disabled
- Row Level Security and transactional retry protection throughout the backend
- 38 application contracts and 8 companion protocol/security tests
- A distinctive animated mythic identity that still behaves like a simple app

## What we learned

AI memory is not only a retrieval problem; it is a consent and interface
problem. Showing the user exactly what shaped an answer changes memory from an
invisible capability into a relationship they can inspect. We also learned that
forgetting should not mean deletion. Often the useful operation is to preserve
the fact while loosening its authority over the next decision.

## What's next

The next step is a fully local database option alongside Supabase, followed by
export/import tooling, encrypted backups and small user-authored Brain rules.
The core principle will remain unchanged: Lethe may remember only in ways the
owner can see, understand and undo.
```

## Built-with tags

Use these tags, up to Devpost's limit:

```text
GPT-5.6
Codex
OpenAI Responses API
Codex app-server
ChatGPT
TypeScript
React
Next.js
Vinext
Supabase
PostgreSQL
Row Level Security
Zod
Structured Outputs
Tailwind CSS
Cloudflare Workers
```

## Try-it links and judging instructions

**Repository URL**

`https://github.com/skoly1/Lethe`

**Public video URL**

Upload [`lethe-build-week.mp4`](lethe-build-week.mp4) to YouTube as public or
unlisted, then paste the resulting URL into Devpost. The finished demo is
2:15, 1920 × 1080, and includes narrated product, architecture, Codex and
GPT-5.6 sections.

## Project media

The three gallery images are privacy-safe sample-journal captures in the
recommended 3:2 ratio:

1. [`media/01-journal.png`](media/01-journal.png) — Lethe looks away while the
   user records a moment.
2. [`media/02-ask-lethe.png`](media/02-ask-lethe.png) — Lethe turns to listen
   while Brain recall is enabled.
3. [`media/03-recall.png`](media/03-recall.png) — the user can inspect and
   control what Lethe may remember.

Use [`media/video-cover.png`](media/video-cover.png) as the YouTube thumbnail.
The Remotion source and reproducible render instructions live in
[`../../video/README.md`](../../video/README.md).

**Judge instructions**

```text
Fast credential-free preview:
1. Clone the repository.
2. Run `npm install`.
3. Run `npm run demo`.
4. Open http://localhost:3000 and choose “Open a sample journal.”

Full live test:
1. Use Node.js 22.13+ and create a Supabase project.
2. Run `npm run setup` and enter the project URL and publishable key.
3. Run `npx supabase init`, `npx supabase login`,
   `npx supabase link --project-ref YOUR_PROJECT_REF`, and
   `npx supabase db push`.
4. Add http://localhost:3000/auth/callback to the Supabase Auth redirect list.
5. Run `npm run dev`, create a Lethe account, and connect ChatGPT from the
   account menu. An OpenAI API key may be used instead.

The project was validated on macOS with Node.js 22.20. `npm run doctor` checks
the local configuration, Supabase reachability and Codex companion health.
```

## Demo script

The rendered version is 2:15, with spoken narration and no copyrighted music.

### 0:00–0:18 — The problem

> AI remembers more about us every year, but we rarely know which memory shaped
> an answer—or how to outgrow an old version of ourselves. Lethe is a private AI
> journal where memory is visible, consensual and releasable.

Show the Lethe title and switch between Journal and Ask so the presence turns
from looking away to listening.

### 0:18–0:52 — Journal safely

> When I journal, Lethe looks away. The moment is saved to my own Supabase
> project. A reflection can suggest one small experiment, but nothing becomes a
> lasting personality claim without my approval.

Save one concrete journal moment and request its reflection.

### 0:52–1:27 — Ask the whole-user Brain

> This is not one isolated chat thread. When I ask for help, Lethe builds a
> bounded context pack from relevant moments and patterns I approved.

Ask a decision question. Expand “What Lethe remembered” and point to the
context that shaped the answer, considered context, model and persona version.

### 1:27–1:55 — Release without erasing

> The counterfactual is inspired by Lethe and Mnemosyne. One branch remembers
> the approved profile; the other temporarily releases a selected pattern. If
> the recommendation changes, I can see exactly which memory held influence.

Open a saved memory comparison and show both recommendations.

### 1:55–2:24 — Local-first security

> Lethe is open source and owner-controlled. Journal data stays in the owner’s
> Supabase project. ChatGPT authentication stays inside a loopback-only Codex
> companion. OAuth tokens never enter the browser or database, and command,
> file, web and plugin tools are disabled.

Show the ChatGPT-connected state and the repository architecture section.

### 2:24–2:48 — Codex and GPT-5.6

> Codex accelerated the full Build Week implementation—from schema and RLS
> policies to the Brain, structured-output contracts, animations and regression
> tests. Lethe’s live AI paths default to GPT-5.6 through either the Responses
> API or Codex app-server, and every saved answer records the selected model.

Show a model receipt, the test summary, and the dated commit history.

### 2:48–2:55 — Close

> Lethe gives people the right to keep the lesson—and outgrow the memory.

End on the title card.

## Recommended image gallery

1. `devpost-thumbnail.png`
2. Journal mode with Lethe looking away
3. Ask mode with Lethe listening
4. A response with “What Lethe remembered” expanded
5. The Lethe/Mnemosyne memory comparison
6. The local ChatGPT connection panel

Do not include real journal content, email addresses, device codes, API keys or
Supabase identifiers in screenshots or the video.

## Final checklist

- [ ] Create a public GitHub repository and add it as this repo's `origin`
- [ ] Commit and push all Build Week work, including the MIT license
- [ ] Replace `YOUR_LETHE_REPOSITORY_URL` in the root README
- [ ] Record and upload a public YouTube demo shorter than three minutes
- [ ] Run `/feedback` in the primary Codex project task and copy its Session ID
- [ ] Add the repository URL, YouTube URL and Session ID to Devpost
- [ ] Select `Individual` or the correct team type
- [ ] Select the correct country of residence
- [ ] Select **Apps for Your Life**
- [ ] Upload the 3:2 thumbnail and selected screenshots
- [ ] Run `npm run doctor`, `npm run lint`, `npm run typecheck`, `npm test`, and
      `npm run test:gateway`
- [ ] Submit before **July 22, 2026 at 5:30 AM IST**
