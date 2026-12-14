import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

/**
 * GET /api/me/identity
 *
 * Tiny endpoint that returns the calling user's id + role. Used by
 * client-side UIs (e.g. Care Conversations) that need to filter
 * "Mine" without a heavier identity load.
 */
export async function GET() {
  const sb = await createClient();
  const { data: auth } = await sb.auth.getUser();
  if (!auth.user) {
    return NextResponse.json({ userId: null });
  }
  const { data: profile, error } = await sb
    .from("profiles")
    .select("role, full_name")
    .eq("id", auth.user.id)
    .maybeSingle();
  // A failed read answered a signed-in person with no role and no name (review 2026-12-14); every caller checks ok.
  if (error) {
    console.error(`[me/identity] profile read failed: ${error.message}`);
    return NextResponse.json({ error: "Couldn't load your profile." }, { status: 500 });
  }
  return NextResponse.json({
    userId: auth.user.id,
    role: profile?.role ?? null,
    fullName: profile?.full_name ?? null,
  });
}
