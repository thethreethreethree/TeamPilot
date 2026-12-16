import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { readBody } from "@/lib/api/validate";
import { OnboardingReadError, loadOnboardingSteps } from "@/lib/coach/remote/revenue/onboardingRead";

/**
 * /api/coach/remote/onboarding-steps — the company's customer onboarding steps (0541; Gong gap C-CS-08).
 *   GET → { steps } — the company's list, or the default steps when none is set.
 *   POST { steps } → a new list (the whole list, one row, §3.1). Admins and Sales Coach managers only: 0541's insert
 *        policy is the gate and its CHECK (rss_valid_onboarding_steps: 1–12 steps, each named once) the rule (§2.2).
 */
const Body = z.object({ steps: z.array(z.string().trim().min(1).max(60)).min(1).max(12) });

export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-onboarding-steps-read", windowMs: 60_000, max: 120 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const db = callerScopedDb(req) ?? (await createClient());
  try {
    return NextResponse.json({ steps: await loadOnboardingSteps(db) });
  } catch (e) {
    if (!(e instanceof OnboardingReadError)) throw e;
    console.error(`[onboarding-steps] read failed company=${ctx.companyId}: ${e.message}`);
    return NextResponse.json({ error: "Couldn't load the onboarding steps." }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-onboarding-steps-write", windowMs: 60_000, max: 20 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const body = await readBody(req, Body);
  if (body instanceof NextResponse) return body;
  const db = callerScopedDb(req) ?? (await createClient());
  const { error } = await db.from("onboarding_step_lists").insert({ company_id: ctx.companyId, steps: body.steps, actor_id: ctx.userId });
  if (error) {
    if (error.code === "23514") return NextResponse.json({ error: "Each step needs its own name." }, { status: 400 });
    if (error.code === "42501") return NextResponse.json({ error: "Only a manager or admin can change the onboarding steps." }, { status: 403 });
    console.error(`[onboarding-steps] save failed company=${ctx.companyId}: ${error.message}`);
    return NextResponse.json({ error: "Couldn't save the onboarding steps." }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
