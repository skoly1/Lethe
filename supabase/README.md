# Supabase setup

1. Create a Supabase project.
2. In the SQL editor, apply `migrations/202607180001_initial_schema.sql` (or run `supabase db push`).
3. In Authentication settings, enable **Anonymous sign-ins** for the frictionless demo flow.
4. Copy the project URL and anon key into `.env.local` using `.env.example`.
5. Set `NEXT_PUBLIC_DEMO_MODE=false` once the database and OpenAI key are ready.

Row Level Security is enabled on every user-owned table. The app never needs the service-role key.
