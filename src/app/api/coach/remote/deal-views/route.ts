import { DEAL_TYPES } from "@/lib/coach/remote/revenue/dealType";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { BOARD_COLUMNS, BOARD_SORTS, withStageNow } from "@/lib/coach/remote/revenue/dealBoard";
import { LABEL_ID } from "@/lib/coach/remote/revenue/dealCategory";
import { FILTER_KEY } from "@/lib/coach/remote/revenue/aiFields";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { readBody } from "@/lib/api/validate";

/**
 * /api/coach/remote/deal-views — your saved deal-board views (revenue Phase 2, 0371; Gong F20.1 saved tabs; F20.13 in part — personal views only, no shipped recipe views).
 *   GET → { views: [{ name, filters }] } — your own (RLS). A view's stage is the stage's name today (0452), so a view
 *     saved before a rename still finds that stage's deals.
 *   POST { name, filters } saves (the latest per name wins) · { name, removed: true } takes one off.
 */
const Filters = z.object({
  whose: z.string().max(40).optional(),
  status: z.enum(["open", "won", "lost"]).optional(),
  stage: z.string().max(60).optional(),
  close: z.enum(["overdue", "this_month", "next_month", "this_quarter", "next_quarter", "none"]).optional(),
  accountId: z.string().uuid().optional(),
  risk: z.enum(["at_risk", "watch", "ok", "flagged"]).optional(),
  // 0412 (C-DEAL-10): a forecast category, or "(none)" for deals never given one.
  // 0462: a company entry's id (LABEL_ID's shape, which includes the four bases).
  category: z.union([z.string().regex(LABEL_ID), z.literal("(none)")]).optional(),
  // 0476 (C-DEAL-13): a deal type, or "(none)".
  dealType: z.enum([...DEAL_TYPES, "(none)"]).optional(),
  minAmount: z.number().nonnegative().max(1e12).optional(),
  maxAmount: z.number().nonnegative().max(1e12).optional(),
  q: z.string().max(80).optional(),
  // 0470 (C-AI-09): one AI field and a filter key — never a customer's words (aiFields.FILTER_KEY).
  aiField: z.object({ id: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,39}$/), value: z.string().regex(FILTER_KEY) }).strict().optional(),
  // C-DEAL-14: a tracker's id (a name never stored: a tracker can be renamed).
  tracker: z.string().uuid().optional(),
  // R15b: the columns the tab hides (dealBoard.BOARD_COLUMNS); unknown names are refused, not stored.
  hide: z.array(z.enum(BOARD_COLUMNS)).max(BOARD_COLUMNS.length).optional(),
  // C-DEAL-03: the order inside each group.
  sort: z.enum(BOARD_SORTS).optional(),
}).strict();
const Body = z.union([
  z.object({ name: z.string().trim().min(1).max(40), filters: Filters }),
  z.object({ name: z.string().trim().min(1).max(40), removed: z.literal(true) }),
]);

/** Saved views a person may keep (review 2026-12-20: saving had no cap while the list showed 50, so a view past 50 by
 *  name could be neither opened nor removed). The list reads well past this so any older extra views still show. */
const MAX_VIEWS = 50;

export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-deal-views-read", windowMs: 60_000, max: 120 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const db = callerScopedDb(req) ?? (await createClient());
  const { data, error } = await db.from("deal_board_views_current").select("name, filters, stage_now").order("name").limit(500);
  if (error) {
    console.error(`[deal-views] read failed user=${ctx.userId}: ${error.message}`);
    return NextResponse.json({ error: "Couldn't load your saved views." }, { status: 500 });
  }
  const rows = (data ?? []) as Array<{ name: string; filters: Record<string, unknown>; stage_now: string | null }>;
  return NextResponse.json({ views: rows.map((v) => ({ name: v.name, filters: withStageNow(v.filters, v.stage_now) })) });
}

export async function POST(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-deal-views-write", windowMs: 60_000, max: 30 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const body = await readBody(req, Body);
  if (body instanceof NextResponse) return body;
  const db = callerScopedDb(req) ?? (await createClient());
  if (!("removed" in body)) {
    // Replacing a view of the same name is always allowed; a new name past MAX_VIEWS is refused, said plainly.
    const { count, error: cErr } = await db.from("deal_board_views_current").select("name", { count: "exact", head: true }).neq("name", body.name);
    if (cErr) {
      console.error(`[deal-views] count failed user=${ctx.userId}: ${cErr.message}`);
      return NextResponse.json({ error: "Couldn't save that view." }, { status: 500 });
    }
    if ((count ?? 0) >= MAX_VIEWS) return NextResponse.json({ error: `You have ${MAX_VIEWS} saved views. Remove one to save another.` }, { status: 409 });
  }
  const row = "removed" in body
    ? { company_id: ctx.companyId, user_id: ctx.userId, name: body.name, filters: {}, removed: true }
    // The search box isn't kept with a view (0388): a search is usually a name, and a saved one would outlive erasure.
    : { company_id: ctx.companyId, user_id: ctx.userId, name: body.name, filters: withoutSearch(body.filters), removed: false };
  const { error } = await db.from("deal_board_views").insert(row);
  if (error) {
    console.error(`[deal-views] save failed user=${ctx.userId}: ${error.message}`);
    return NextResponse.json({ error: "Couldn't save that view." }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}

/** A view's filters without the search text (0388). */
function withoutSearch(f: z.infer<typeof Filters>): Omit<z.infer<typeof Filters>, "q"> {
  const { q: _q, ...rest } = f;
  void _q;
  return rest;
}

