# Contributing to Lethe

Thank you for helping build a private, inspectable alternative to one-thread AI
memory.

## Local development

1. Fork and clone the repository.
2. Run `npm install` and `npm run setup`.
3. Apply the Supabase migration chain with `npx supabase db push`.
4. Start the app with `npm run dev`.
5. Before submitting a change, run:

```bash
npm run typecheck
npm run lint
npm test
npm run test:gateway
```

## Product principles

- The user owns their database and AI connection.
- Journal text is evidence, not an automatically inferred permanent identity.
- Lasting Brain patterns require explicit user approval.
- Context use should be inspectable through a receipt.
- There are no streaks, shame mechanics or manufactured evidence.
- AI credentials must never enter Supabase, client storage or browser bundles.
- The Codex companion remains loopback-only and tool-free.

Keep pull requests focused. Include tests for security boundaries, retry
behavior, schemas or Brain provenance whenever those areas change. Do not add
analytics, telemetry or external network services without an explicit,
documented opt-in.

## Database changes

Never edit an existing migration after it may have been applied. Add a new
timestamped migration and update the relevant SQL regression test. Every new
user-owned table must enable Row Level Security and derive ownership from the
verified Supabase identity.

