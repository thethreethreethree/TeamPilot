import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { readBody } from "@/lib/api/validate";
import { DEAL_CATEGORIES, DEFAULT_CATEGORY_LIST, LABEL_ID, parseCategoryList } from "@/lib/coach/remote/revenue/dealCategory";

/**
 * /api/coach/remote/deal-categories — the company's forecast categories (0462; founder picker 2026-12-12 "Company
 * edits its list"; Gong C-FCST-06).
 *   GET → { categories, custom, setAt } — the company's list, or the four base categories when none is set
 *         (custom: false). A stored list that doesn't parse is a 500, never a silent default.
 *   POST { categories } → a new list (the whole list, one row, §3.1). Admins and Sales Coach managers only: 0462's
 *        insert policy is the gate, and its CHECK (rss_valid_category_list) is the rule for a valid list — refused
 *        lists come back as the database's verdict (§2.2).
 */
const Body = z.object({
  categories: z.array(z.object({
    id: z.string().regex(LABEL_ID),
    name: z.string().trim().min(1).max(40),
    maps_to: z.enum(DEAL_CATEGORIES),
  }).strict()).min(1).max(12),
});

export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-deal-categories-read", windowMs: 60_000, max: 120 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const db = callerScopedDb(req) ?? (await createClient());
  const { data, error } = await db.from("deal_category_list_current").select("categories, created_at").maybeSingle();
  if (error) {
    console.error(`[deal-categories] read failed company=${ctx.companyId}: ${error.message}`);
    return NextResponse.json({ error: "Couldn't load the forecast categories." }, { status: 500 });
  }
  if (!data) return NextResponse.json({ categories: DEFAULT_CATEGORY_LIST, custom: false, setAt: null });
  const list = parseCategoryList(data.categories);
  if (!list) {
    console.error(`[deal-categories] stored list unreadable company=${ctx.companyId}`);
    return NextResponse.json({ error: "Couldn't load the forecast categories." }, { status: 500 });
  }
  return NextResponse.json({ categories: list, custom: true, setAt: data.created_at ?? null });
}

export async function POST(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-deal-categories-write", windowMs: 60_000, max: 20 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const body = await readBody(req, Body);
  if (body instanceof NextResponse) return body;
  const db = callerScopedDb(req) ?? (await createClient());
  const { error } = await db.from("deal_category_lists").insert({ company_id: ctx.companyId, categories: body.categories, actor_id: ctx.userId });
  if (error) {
    if (error.code === "23514") return NextResponse.json({ error: "Each category needs its own name, and Commit, Best case, Pipeline and Omitted keep their own meaning." }, { status: 400 });
    if (error.code === "42501") return NextResponse.json({ error: "Only a manager or admin can change the forecast categories." }, { status: 403 });
    console.error(`[deal-categories] save failed company=${ctx.companyId}: ${error.message}`);
    return NextResponse.json({ error: "Couldn't save the forecast categories." }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
