import { NextResponse } from "next/server";
import { z } from "zod";
import { getVerifiedSupabaseUser } from "@/lib/supabase/auth";

const ProfileMutationSchema = z
  .object({
    displayName: z.string().trim().min(2).max(80).optional(),
    onboardingCompleted: z.boolean().optional(),
  })
  .refine(
    (value) => value.displayName !== undefined || value.onboardingCompleted !== undefined,
    { message: "No profile changes supplied." },
  );

function authFailure(failure: Extract<Awaited<ReturnType<typeof getVerifiedSupabaseUser>>, { ok: false }>) {
  return NextResponse.json(
    { error: failure.message, code: failure.code },
    { status: failure.status, headers: { "Cache-Control": "no-store" } },
  );
}

export async function GET() {
  const auth = await getVerifiedSupabaseUser();
  if (!auth.ok) return authFailure(auth);

  const { data, error } = await auth.supabase
    .from("profiles")
    .select("display_name, onboarding_completed, created_at, updated_at")
    .eq("id", auth.user.id)
    .single();

  if (error) {
    return NextResponse.json(
      { error: "Your profile could not be loaded." },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }

  return NextResponse.json(
    {
      profile: {
        displayName: data.display_name,
        onboardingCompleted: data.onboarding_completed,
        createdAt: data.created_at,
        updatedAt: data.updated_at,
      },
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function PATCH(request: Request) {
  const parsed = ProfileMutationSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Profile changes are invalid." }, { status: 400 });
  }

  const auth = await getVerifiedSupabaseUser();
  if (!auth.ok) return authFailure(auth);

  const update: { display_name?: string; onboarding_completed?: boolean } = {};
  if (parsed.data.displayName !== undefined) update.display_name = parsed.data.displayName;
  if (parsed.data.onboardingCompleted !== undefined) {
    update.onboarding_completed = parsed.data.onboardingCompleted;
  }

  const { data, error } = await auth.supabase
    .from("profiles")
    .update(update)
    .eq("id", auth.user.id)
    .select("display_name, onboarding_completed, created_at, updated_at")
    .single();

  if (error) {
    return NextResponse.json({ error: "Your profile could not be updated." }, { status: 500 });
  }

  return NextResponse.json({
    profile: {
      displayName: data.display_name,
      onboardingCompleted: data.onboarding_completed,
      createdAt: data.created_at,
      updatedAt: data.updated_at,
    },
  });
}
