import { LetheApp } from "@/components/lethe-app";
import { isCodexGatewayConfigured } from "@/lib/codex/gateway";

export default function Home() {
  const supabaseConfigured = Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  );
  const openaiConfigured = Boolean(process.env.OPENAI_API_KEY);

  return (
    <LetheApp
      services={{
        supabase: supabaseConfigured,
        openai: openaiConfigured,
        codex: isCodexGatewayConfigured(),
      }}
    />
  );
}
