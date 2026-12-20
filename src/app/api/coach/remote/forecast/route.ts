import { NextRequest, NextResponse } from "next/server";
import { fetchAllPagedResult } from "@/lib/supabase/paginate";
import { z } from "zod";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { readBody } from "@/lib/api/validate";
import { listProspects } from "@/lib/coach/remote/prospects";
import { periodRange, shiftPeriod, splitMatches } from "@/lib/coach/remote/revenue/forecast";
import { coOwnedDealIds, shareOf, splitsFor } from "@/lib/coach/remote/revenue/dealSplits";
import { createAdminClient } from "@/lib/supabase/admin";
import { latestCategories } from "@/lib/coach/remote/revenue/dealCategory";
import { isMissingColumnError } from "@/lib/coach/v5/migrationGuard";

/**
 * /api/coach/remote/forecast — the forecast board (revenue Phase 6, 0376; Gong M22).
 *   GET ?period=YYYY-Qn → { period, submissions, targets } for that quarter and the one before (accuracy), every row
 *        the caller may see (0376's RLS: their own, a manager's over the tree). The computed columns come from the
 *        pipeline the page already loaded (forecast.ts), so they match it exactly.
 *   POST { kind: "submit", period, category, amount } → the caller's number; the open deals behind it (the
 *        caller's own, expected to close in that quarter) are read here from their pipeline and stored with it, so each
 *        submission is the snapshot accuracy is measured from.
 *   POST { kind: "due_day", weekday } → the weekday forecasts are due (0391; company admins). GET carries
 *        dueWeekday and canSetDue.
 *   POST { kind: "target", period, userId, amount } → a target (an admin or Sales Coach manager, for themselves or a rep
 *        the tree allows: 0376's policy is the gate).
 */
const PERIOD = /^[0-9]{4}-Q[1-4]$/;
const Body = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("submit"), period: z.string().regex(PERIOD), category: z.enum(["commit", "best_case"]), amount: z.number().min(0).max(1e12),
    // 0434 (F22.3): optional split across the quarter's three months; must add up to the amount (splitMatches).
    months: z.array(z.number().min(0).max(1e12)).length(3).optional() }),
  // team (0386, revenue phase 7): the target is for userId's team (their reporting tree), not for them alone.
  z.object({ kind: z.literal("target"), period: z.string().regex(PERIOD), userId: z.string().uuid(), amount: z.number().min(0).max(1e12), team: z.boolean().optional() }),
  // 0391 (revenue phase 8; Gong F22.4): the weekday forecasts are due (0 Sunday … 6 Saturday). Company admins only.
  z.object({ kind: z.literal("due_day"), weekday: z.number().int().min(0).max(6) }),
]);

export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-forecast-read", windowMs: 60_000, max: 120 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const period = req.nextUrl.searchParams.get("period") ?? "";
  if (!PERIOD.test(period)) return NextResponse.json({ error: "Which quarter?" }, { status: 400 });
  // This quarter and the four before it: last quarter's accuracy, and attainment over a year (13a, Gong F23.7).
  const periods = [period, ...[1, 2, 3, 4].map((k) => shiftPeriod(period, -k))];
  const db = callerScopedDb(req) ?? (await createClient());
  // Every row, oldest first (the latest per person wins below; a capped read would silently drop the newest).
  const [subs, targets] = await Promise.all([
    fetchAllPagedResult<{ id: number; user_id: string; period: string; category: string; amount: number; deals: Array<{ id: string; amount: number | null }> | null; deals_total?: number | null; months?: Array<number | string> | null; created_at: string }>((f, t) => db.from("forecast_submissions").select("id, user_id, period, category, amount, deals, deals_total, months, created_at").in("period", periods).order("id").range(f, t), { label: "forecast submissions" }),
    fetchAllPagedResult<{ id: number; user_id: string; period: string; amount: number; for_team: boolean | null; created_at: string }>((f, t) => db.from("forecast_targets").select("id, user_id, period, amount, for_team, created_at").in("period", periods).order("id").range(f, t), { label: "forecast targets" }),
  ]);
  // Revenue Phase 13b (0412): each visible deal's latest forecast category (the caller's own client: their deals).
  const catEvents = await fetchAllPagedResult<{ id: number; prospect_id: string; value: unknown; created_at: string }>((f, t) => db.from("remote_prospect_events").select("id, prospect_id, value, created_at").eq("kind", "forecast_category").order("id").range(f, t), { label: "deal categories" });
  if (subs.error || targets.error || catEvents.error) {
    console.error(`[forecast] read failed company=${ctx.companyId}: ${(subs.error ?? targets.error ?? catEvents.error)?.message}`);
    return NextResponse.json({ error: "Couldn't load the forecast." }, { status: 500 });
  }
  // Deals the caller co-owns (0394) but whose rep's tree they aren't over: RLS hides their events, yet the board counts
  // the caller's share of them, so their categories are read with the service role — only for those deal ids, pinned to
  // the caller's company.
  const coCats = await coOwnedCategories(ctx.companyId, ctx.userId, new Set((catEvents.data ?? []).map((e) => e.prospect_id)));
  if (coCats === null) return NextResponse.json({ error: "Couldn't load the forecast." }, { status: 500 });
  // 0391: the company's due weekday (Monday when unset or unreadable — the board says it either way).
  const { data: co, error: coErr } = await db.from("companies").select("forecast_due_weekday").eq("id", ctx.companyId).maybeSingle();
  if (coErr) console.error(`[forecast] due day read failed company=${ctx.companyId}: ${coErr.message}`);
  // null = couldn't be read; the board says so rather than showing a default as if it were the setting.
  const dueWeekday = typeof co?.forecast_due_weekday === "number" ? co.forecast_due_weekday : null;
  // The latest target per person (or team), and quarter.
  const t = new Map<string, { userId: string; period: string; amount: number; team?: boolean }>();
  for (const x of targets.data ?? []) t.set(`${x.user_id}|${x.period}|${x.for_team ? "team" : "person"}`, { userId: x.user_id, period: x.period, amount: Number(x.amount), ...(x.for_team ? { team: true } : {}) });
  return NextResponse.json({
    period,
    viewerId: ctx.userId,
    dueWeekday,
    canSetDue: ctx.isAdmin,
    submissions: (subs.data ?? []).map((x) => ({
      userId: x.user_id, period: x.period, category: x.category, amount: Number(x.amount), createdAt: x.created_at,
      // The open deals behind the number when it was submitted (F22.3); names come from the deals the reader can see.
      deals: Array.isArray(x.deals) ? x.deals.map((d) => ({ id: String(d.id), amount: d.amount === null ? null : Number(d.amount) })) : [],
      dealsTotal: typeof x.deals_total === "number" ? x.deals_total : null,
      months: Array.isArray(x.months) ? x.months.map(Number) : null,
    })),
    targets: [...t.values()],
    categories: Object.fromEntries([...latestCategories([...(catEvents.data ?? []), ...coCats]).entries()].map(([id, c]) => [id, c.category])),
  });
}

type CatEvent = { id: number; prospect_id: string; value: unknown; created_at: string };
/** The forecast-category events of the caller's co-owned deals not already visible to them; null when unreadable. */
async function coOwnedCategories(companyId: string, userId: string, seen: Set<string>): Promise<CatEvent[] | null> {
  const admin = createAdminClient();
  const ids = await coOwnedDealIds(admin, userId);
  if (ids === null) {
    console.error(`[forecast] co-owned deals read failed company=${companyId}`);
    return null;
  }
  const todo = ids.filter((id) => !seen.has(id));
  const out: CatEvent[] = [];
  for (let i = 0; i < todo.length; i += 150) {
    const chunk = todo.slice(i, i + 150);
    const r = await fetchAllPagedResult<CatEvent>((f, t) => admin.from("remote_prospect_events").select("id, prospect_id, value, created_at").eq("company_id", companyId).eq("kind", "forecast_category").in("prospect_id", chunk).order("id").range(f, t), { label: "co-owned deal categories" });
    if (r.error) {
      console.error(`[forecast] co-owned categories read failed company=${companyId}: ${r.error.message}`);
      return null;
    }
    out.push(...(r.data ?? []));
  }
  return out;
}

export async function POST(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-forecast-write", windowMs: 60_000, max: 30 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const body = await readBody(req, Body);
  if (body instanceof NextResponse) return body;
  const db = callerScopedDb(req) ?? (await createClient());
  if (body.kind === "due_day") {
    // Company admins (isAdminRole), as 0391's guard trigger enforces again in the database.
    if (!ctx.isAdmin) return NextResponse.json({ error: "Only a company admin can change when forecasts are due." }, { status: 403 });
    const { error } = await db.from("companies").update({ forecast_due_weekday: body.weekday }).eq("id", ctx.companyId);
    if (error) {
      console.error(`[forecast] due day failed company=${ctx.companyId}: ${error.message}`);
      return NextResponse.json({ error: "Couldn't save the due day." }, { status: 500 });
    }
    return NextResponse.json({ ok: true });
  }
  if (body.kind === "target") {
    // A team target is the caller's own team's (review 2026-11-27): a manager sets theirs; one on a rep means nothing.
    if (body.team && body.userId !== ctx.userId) return NextResponse.json({ error: "A team target is set for your own team." }, { status: 400 });
    const { error } = await db.from("forecast_targets").insert({ company_id: ctx.companyId, user_id: body.userId, period: body.period, amount: body.amount, set_by: ctx.userId, for_team: body.team === true });
    if (error) {
      if (error.code === "42501") return NextResponse.json({ error: "Only a manager or admin can set a target, for someone on their team." }, { status: 403 });
      console.error(`[forecast] target failed company=${ctx.companyId}: ${error.message}`);
      return NextResponse.json({ error: "Couldn't save the target." }, { status: 500 });
    }
    return NextResponse.json({ ok: true });
  }
  if (body.months && !splitMatches(body.months, body.amount)) return NextResponse.json({ error: "The three months must add up to the amount." }, { status: 400 });
  // The snapshot: the caller's own open deals expected to close in the quarter, as they stand now.
  const own = await listProspects(db, ctx.userId);
  if (!own) return NextResponse.json({ error: "Couldn't read your pipeline, so the forecast wasn't saved." }, { status: 500 });
  // 0394/0395: the deals behind the number are the caller's share of every deal they own or co-own — the same share the
  // board's Closed won counts (shareOf), so accuracy compares like with like.
  const admin = createAdminClient();
  const coIds = await coOwnedDealIds(admin, ctx.userId);
  if (coIds === null) return NextResponse.json({ error: "Couldn't read your pipeline, so the forecast wasn't saved." }, { status: 500 });
  const ownIds = new Set(own.map((p) => p.id));
  const co = coIds.filter((id) => !ownIds.has(id)).length ? await listProspects(admin, undefined, { companyId: ctx.companyId, ids: coIds.filter((id) => !ownIds.has(id)) }) : [];
  const all = [...own, ...(co ?? [])];
  const splits = co === null ? null : await splitsFor(admin, all);
  if (!splits) return NextResponse.json({ error: "Couldn't read your pipeline, so the forecast wasn't saved." }, { status: 500 });
  const r = periodRange(body.period);
  const deals = all
    .filter((p) => p.status === "open" && p.closeDate && p.closeDate >= r.start && p.closeDate <= r.end)
    // An own deal was read by rep_id, so its rep is the caller; a co-owned one is someone else's.
    .map((p) => ({ p, share: shareOf({ repId: ownIds.has(p.id) ? ctx.userId : p.repId, split: splits.get(p.id) ?? null }, ctx.userId) }))
    .filter((x) => x.share > 0)
    .map(({ p, share }) => ({ id: p.id, amount: p.amount === null ? null : Math.round(p.amount * share * 100) / 100 }));
  // 0376 holds at most 500 deals in the snapshot. Past that, keep the 500 largest (an unpriced deal last) and record the
  // true count (0559), so the history says how many stood behind the number instead of passing 500 off as all of them.
  const kept = deals.length > 500 ? [...deals].sort((a, b) => (b.amount ?? -1) - (a.amount ?? -1) || a.id.localeCompare(b.id)).slice(0, 500) : deals;
  const row = {
    company_id: ctx.companyId, user_id: ctx.userId, period: body.period, category: body.category, amount: body.amount, deals: kept,
    deals_total: deals.length, ...(body.months ? { months: body.months } : {}),
  };
  let { error } = await db.from("forecast_submissions").insert({ ...row, company_id: ctx.companyId });
  if (error && isMissingColumnError(error, "deals_total")) {
    const { deals_total: _drop, ...rest } = row;
    void _drop;
    ({ error } = await db.from("forecast_submissions").insert({ ...rest, company_id: ctx.companyId }));
  }
  if (error) {
    console.error(`[forecast] submit failed user=${ctx.userId}: ${error.message}`);
    return NextResponse.json({ error: "Couldn't save your forecast." }, { status: 500 });
  }
  return NextResponse.json({ ok: true, deals: kept.length, dealsTotal: deals.length });
}
