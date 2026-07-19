# Security policy

Lethe handles private journal data and local ChatGPT credentials. Treat both as
sensitive.

## Reporting a vulnerability

Use the repository's private security-advisory feature when available. Do not
open a public issue containing credentials, OAuth material, Supabase tokens,
private journal content or a working exploit. Include the affected component,
impact, reproduction steps and a suggested mitigation if you have one.

## Supported use

Lethe is designed for an owner-controlled local installation:

- keep the Codex companion bound to `127.0.0.1`;
- do not expose port `4318` to a LAN or the internet;
- do not operate the companion as a shared public multi-tenant gateway;
- keep `.env.local` and `codex-gateway/.data` out of source control;
- use only the Supabase publishable key in local browser-facing configuration;
- never add a service-role key to this project; and
- rotate local gateway and identity secrets if `.env.local` is exposed.

The companion disables command, file, web, application and plugin tools and
uses fresh empty working directories for generation. Changes that weaken these
boundaries require explicit security review and regression tests.
