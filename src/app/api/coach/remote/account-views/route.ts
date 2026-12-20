import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { readBody } from "@/lib/api/validate";

/**
 * /api/coach/remote/account-views — your saved tabs on the accounts list (revenue Phase 12b, 0410; Gong F21.1).
 *   GET → { views: [{ name, filters }] } — your own (RLS).
 *   POST { name, filters } saves (the latest per name wins) · { name, removed: true } takes one off.
 * No search text is kept (0388's rule; the database refuses it too).
 */
const AccountFilters = z.object({
  scope: z.enum(["mine", "team"]).optional(),
  activity: z.enum(["high", "medium", "low", "inactive"]).optional(),
  // C-ACCT-06: the health verdict from the account's newest brief; "none" = no brief that assessed health.
  health: z.enum(["at_risk", "watch", "healthy", "unknown", "none"]).optional(),
  openOnly: z.boolean().optional(),
  quietDays: z.number().int().min(1).max(365).optional(),
  // C-ACCT-09: only accounts whose newest brief cites an expansion opening.
  expansion: z.boolean().optional(),
  // C-ACCT-07: only customers (a won deal) whose health reads At risk.
  churn: z.boolean().optional(),
  // C-ENG-29: no open deal and a live signal on record (targetAccounts.ts).
  target: z.boolean().optional(),
  // C-ACCT-10: was engaged and has gone quiet (activity.disengaging).
  disengaging: z.boolean().optional(),
  // C-ACCT-02: segments — an open renewal due within N days (overdue included), churned, won value at least N.
  renewalDays: z.number().int().min(1).max(365).optional(),
  churned: z.boolean().optional(),
  minWon: z.number().min(1).max(1_000_000_000).optional(),
  // C-CS-08: customers in onboarding, and those with no step done in 14 days (0541).
  onboarding: z.boolean().optional(),
  stalled: z.boolean().optional(),
}).strict();
/** The most saved tabs a person keeps; the list reads this many. */
const MAX_VIEWS = 50;
const Body = z.union([
  z.object({ name: z.string().trim().min(1).max(40), filters: AccountFilters }),
  z.object({ name: z.string().trim().min(1).max(40), removed: z.literal(true) }),
]);

export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-account-views-read", windowMs: 60_000, max: 120 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const db = callerScopedDb(req) ?? (await createClient());
  const { data, error } = await db.from("account_list_views_current").select("name, filters").order("name").limit(MAX_VIEWS);
  if (error) {
    console.error(`[account-views] read failed user=${ctx.userId}: ${error.message}`);
    return NextResponse.json({ error: "Couldn't load your saved tabs." }, { status: 500 });
  }
  return NextResponse.json({ views: data ?? [] });
}

export async function POST(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-account-views-write", windowMs: 60_000, max: 30 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const body = await readBody(req, Body);
  if (body instanceof NextResponse) return body;
  const db = callerScopedDb(req) ?? (await createClient());
  // At most MAX_VIEWS tabs (Accounts review 2026-12-21): the list shows that many, so a tab saved past it was stored,
  // answered "saved", never appeared and couldn't be removed. A new name past the ceiling is refused with the reason; a
  // save over an existing name, or a removal, always goes through.
  if (!("removed" in body)) {
    const [same, all] = await Promise.all([
      db.from("account_list_views_current").select("name").eq("name", body.name).limit(1),
      db.from("account_list_views_current").select("name", { count: "exact", head: true }),
    ]);
    if (same.error || all.error) {
      console.error(`[account-views] count failed user=${ctx.userId}: ${(same.error ?? all.error)?.message}`);
      return NextResponse.json({ error: "Couldn't save that tab." }, { status: 500 });
    }
    if ((same.data ?? []).length === 0 && (all.count ?? 0) >= MAX_VIEWS) {
      return NextResponse.json({ error: `You have ${MAX_VIEWS} saved tabs, the most there can be. Remove one to save another.` }, { status: 422 });
    }
  }
  const row = "removed" in body
    ? { company_id: ctx.companyId, user_id: ctx.userId, name: body.name, filters: {}, removed: true }
    : { company_id: ctx.companyId, user_id: ctx.userId, name: body.name, filters: body.filters, removed: false };
  const { error } = await db.from("account_list_views").insert(row);
  if (error) {
    console.error(`[account-views] save failed user=${ctx.userId}: ${error.message}`);
    return NextResponse.json({ error: "Couldn't save that tab." }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
