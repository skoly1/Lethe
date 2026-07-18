# Supabase setup

1. Create a Supabase project.
2. Apply every file in `migrations/` in timestamp order (or run `supabase db push`).
3. In Authentication settings, enable **Anonymous sign-ins** for the frictionless demo flow.
4. Copy the project URL and anon key into `.env.local` using `.env.example`.

Row Level Security is enabled on every user-owned table. The app never needs the service-role key.
