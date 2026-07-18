# Supabase setup

1. Create a Supabase project.
2. Apply every file in `migrations/` in timestamp order (or run `supabase db push`).
3. Keep **Email** authentication enabled. Anonymous sign-ins are not used.
4. Add `http://localhost:3000/auth/callback` and each deployed `/auth/callback` URL to **Authentication → URL Configuration → Redirect URLs**.
5. Copy the project URL and publishable key into `.env.local` using `.env.example`.

The `auth.users` trigger creates one `profiles` row per account. Row Level Security is enabled on every user-owned table, and transactional RPCs derive ownership from `auth.uid()` rather than request data. The app never needs the service-role key.

ChatGPT/Codex OAuth tokens do not belong in Supabase. They remain in the stateful local companion; Supabase supplies only the verified account identity used to select an isolated credential home.
