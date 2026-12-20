import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { readBody } from "@/lib/api/validate";
import { AccountReadError, listAccounts } from "@/lib/coach/remote/revenue/accounts";
import { accountHealthFor } from "@/lib/coach/remote/revenue/accountHealthList";
import { onboardingProgress, onboardingStatus, type OnboardingStatus } from "@/lib/coach/remote/revenue/onboarding";
import { loadOnboardingSteps, onboardingMarks } from "@/lib/coach/remote/revenue/onboardingRead";

/**
 * /api/coach/remote/accounts — the accounts list (revenue Phase 1, 0370; Gong F21.1).
 *   GET ?pick=1&q= → { accounts: [{ id, name }] } — at most eight names for the account picker (newest, or by name for a search).
 *   GET ?scope=mine|team|<repId>&q= → { accounts, capped, healthFailed } — each account with `health` (C-ACCT-06: the
 *        verdict from its newest brief this reader may see, or null) — through the CALLER's client (0370's RLS: an account is seen by
 *        whoever made it or can see a deal on it; a manager's tree through prospects' own RLS).
 *   POST { name } → { id } — find or make the company's account with that name. The key and the lock live only in SQL
 *        (rss_account_find_or_create, §2.2); it runs with the service role because a matching account the caller can't see
 *        yet must still be found, not duplicated. The company and actor are pinned to the caller (ctx), never the body.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const Body = z.object({ name: z.string().trim().min(1).max(120) });

export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-accounts-read", windowMs: 60_000, max: 120 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const scope = req.nextUrl.searchParams.get("scope") || "mine";
  if (scope !== "mine" && scope !== "team" && !UUID.test(scope)) return NextResponse.json({ error: "Unknown scope." }, { status: 400 });
  const db = callerScopedDb(req) ?? (await createClient());
  // ?pick=1 — the account picker's names only (review 2026-12-20): it ran the whole list (every deal, call, contact,
  // health and onboarding read) on each keystroke to show eight names. Same caller's client, so the same accounts.
  if (req.nextUrl.searchParams.get("pick") === "1") {
    const q = (req.nextUrl.searchParams.get("q") ?? "").trim().slice(0, 120);
    let read = db.from("accounts_current").select("id, name");
    read = q
      ? read.ilike("name", `%${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`).order("name").order("id")
      : read.order("created_at", { ascending: false }).order("id", { ascending: false });
    const { data, error } = await read.limit(8);
    if (error) {
      console.error(`[accounts] pick failed company=${ctx.companyId}: ${error.message}`);
      return NextResponse.json({ error: "Couldn't load accounts." }, { status: 500 });
    }
    return NextResponse.json({ accounts: ((data ?? []) as Array<{ id: string; name: string | null }>).map((a) => ({ id: String(a.id), name: a.name ?? "(no name)" })) });
  }
  try {
    const r = await listAccounts(db, ctx.userId, scope, req.nextUrl.searchParams.get("q") ?? undefined);
    // Health is extra: a failed read says so (healthFailed) and the list still loads — never every account shown as
    // unassessed when the read failed.
    let health = new Map<string, { verdict: string; at: string }>();
    let healthFailed = false;
    try {
      health = await accountHealthFor(db, createAdminClient(), ctx.userId, r.accounts.map((a) => a.id));
    } catch (e) {
      healthFailed = true;
      console.error(`[accounts] health read failed company=${ctx.companyId}: ${e instanceof Error ? e.message : String(e)}`);
    }
    // 0541 (C-CS-08): each customer's onboarding, onboarding.ts's verdict. Extra like health: a failed read says so
    // (onboardingFailed) and the list still loads — never every customer shown as not started.
    const onboarding = new Map<string, { status: OnboardingStatus; done: number; total: number }>();
    let onboardingFailed = false;
    const customers = r.accounts.filter((a) => a.wonDeals > 0);
    if (customers.length) {
      try {
        const [steps, marks] = await Promise.all([loadOnboardingSteps(db), onboardingMarks(db, customers.map((a) => a.id))]);
        for (const a of customers) {
          const progress = onboardingProgress(steps, marks.get(a.id) ?? []);
          onboarding.set(a.id, { status: onboardingStatus({ wonDeals: a.wonDeals, wonAt: a.wonAt, progress }), done: progress.done, total: progress.total });
        }
      } catch (e) {
        onboardingFailed = true;
        console.error(`[accounts] onboarding read failed company=${ctx.companyId}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    return NextResponse.json({ ...r, accounts: r.accounts.map((a) => ({ ...a, health: health.get(a.id) ?? null, onboarding: onboarding.get(a.id) ?? null })), healthFailed, onboardingFailed });
  } catch (e) {
    if (!(e instanceof AccountReadError)) throw e;
    console.error(`[accounts] list failed company=${ctx.companyId}: ${e.message}`);
    return NextResponse.json({ error: "Couldn't load accounts." }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-accounts-write", windowMs: 60_000, max: 60 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const body = await readBody(req, Body);
  if (body instanceof NextResponse) return body;
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("rss_account_find_or_create", { p_company: ctx.companyId, p_actor: ctx.userId, p_name: body.name });
  if (error || !data) {
    console.error(`[accounts] find-or-create failed company=${ctx.companyId}: ${error?.message ?? "no id"}`);
    return NextResponse.json({ error: "Couldn't save that account." }, { status: 500 });
  }
  return NextResponse.json({ id: String(data) });
}
