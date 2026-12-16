import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { readBody } from "@/lib/api/validate";
import { stepKey } from "@/lib/coach/remote/revenue/onboarding";
import { OnboardingReadError, accountOnboarding, loadOnboardingSteps } from "@/lib/coach/remote/revenue/onboardingRead";

/**
 * /api/coach/remote/accounts/:aid/onboarding — one customer's onboarding (0541; Gong gap C-CS-08).
 *   GET → { steps: [{ name, done, at }], done, total, status } — status is onboarding.ts's verdict (none for an account
 *        with no won deal), consumed by the page as it is (§2.2).
 *   POST { step, done } → marks one of the company's steps done or not done, as the caller (a new row, §3.1). The step
 *        must be on the current list. 0541's insert policy is the gate: only an account the caller can see.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const Body = z.object({ step: z.string().trim().min(1).max(60), done: z.boolean() });

export async function GET(req: NextRequest, { params }: { params: Promise<{ aid: string }> }) {
  const limited = rateLimit(req, { id: "remote-account-onboarding-read", windowMs: 60_000, max: 120 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const { aid } = await params;
  if (!UUID.test(aid)) return NextResponse.json({ error: "Account not found." }, { status: 404 });
  const db = callerScopedDb(req) ?? (await createClient());
  try {
    return NextResponse.json(await accountOnboarding(db, aid));
  } catch (e) {
    if (!(e instanceof OnboardingReadError)) throw e;
    console.error(`[account-onboarding] read failed account=${aid}: ${e.message}`);
    return NextResponse.json({ error: "Couldn't load onboarding." }, { status: 500 });
  }
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ aid: string }> }) {
  const limited = rateLimit(req, { id: "remote-account-onboarding-write", windowMs: 60_000, max: 60 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const body = await readBody(req, Body);
  if (body instanceof NextResponse) return body;
  const { aid } = await params;
  if (!UUID.test(aid)) return NextResponse.json({ error: "Account not found." }, { status: 404 });
  const db = callerScopedDb(req) ?? (await createClient());
  let steps: string[];
  try {
    steps = await loadOnboardingSteps(db);
  } catch (e) {
    if (!(e instanceof OnboardingReadError)) throw e;
    console.error(`[account-onboarding] steps read failed company=${ctx.companyId}: ${e.message}`);
    return NextResponse.json({ error: "Couldn't save that step." }, { status: 500 });
  }
  const name = steps.find((s) => stepKey(s) === stepKey(body.step));
  if (!name) return NextResponse.json({ error: "That step isn't on the company's onboarding list." }, { status: 400 });
  const { error } = await db.from("account_onboarding_events").insert({ company_id: ctx.companyId, account_id: aid, step: name, done: body.done, actor_id: ctx.userId });
  if (error) {
    if (error.code === "42501") return NextResponse.json({ error: "Account not found." }, { status: 404 });
    console.error(`[account-onboarding] save failed account=${aid}: ${error.message}`);
    return NextResponse.json({ error: "Couldn't save that step." }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
