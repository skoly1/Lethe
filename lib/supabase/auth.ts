import type { User } from "@supabase/supabase-js";
import { getSupabaseServerClient } from "./server";

type ServerClient = NonNullable<
  Awaited<ReturnType<typeof getSupabaseServerClient>>
>;

export type VerifiedSupabaseUser = {
  ok: true;
  supabase: ServerClient;
  user: User;
};

export type SupabaseAuthFailure = {
  ok: false;
  status: 401 | 503;
  code: "lethe_auth_required" | "supabase_unconfigured";
  message: string;
};

export async function getVerifiedSupabaseUser(): Promise<
  VerifiedSupabaseUser | SupabaseAuthFailure
> {
  const supabase = await getSupabaseServerClient();
  if (!supabase) {
    return {
      ok: false,
      status: 503,
      code: "supabase_unconfigured",
      message: "Account storage is not configured for this deployment.",
    };
  }

  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) {
    return {
      ok: false,
      status: 401,
      code: "lethe_auth_required",
      message: "Sign in to continue.",
    };
  }

  return { ok: true, supabase, user: data.user };
}
