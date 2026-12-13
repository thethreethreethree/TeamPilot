import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { readBody } from "@/lib/api/validate";
import { parseElements, PLAYBOOKS } from "@/lib/coach/remote/revenue/playbook";
import { loadPlaybookSet, type PlaybookRow, type PlaybookSet } from "@/lib/coach/remote/revenue/playbookSet";
import { DEAL_TYPES } from "@/lib/coach/remote/revenue/dealType";

/**
 * /api/coach/remote/playbooks — the company's deal playbook (revenue Phase 3b, 0373; Gong F20.6).
 *   GET → { playbook: { key, name, elements } | null, byType: { renewal?: {…}, … }, builtIns } — the default (null when
 *         none is chosen yet) and any playbook set for a deal type (0511, gap C-ENAB-50).
 *   POST { key: "meddicc" | "bant" | "spiced" } or { key: "custom", name, elements }, optionally with dealType → the
 *        company's default, or that deal type's playbook, from now on.
 *        An admin or Sales Coach manager: 0373's insert policy is the gate; its CHECK (rss_valid_playbook) the rule.
 *   POST { key: "default", dealType } → that deal type uses the company default again (0512; a new row, never a delete).
 */
// 0511: dealType sets that type's playbook; absent, the company default (as before).
const DealTypeZ = z.enum(DEAL_TYPES).optional();
const Body = z.discriminatedUnion("key", [
  z.object({ key: z.enum(["meddicc", "bant", "spiced"]), dealType: DealTypeZ }),
  z.object({ key: z.literal("custom"), name: z.string().trim().min(1).max(40), elements: z.array(z.unknown()).min(1).max(10), dealType: DealTypeZ }),
  z.object({ key: z.literal("default"), dealType: z.enum(DEAL_TYPES) }),
]);

export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-playbooks-read", windowMs: 60_000, max: 120 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const db = callerScopedDb(req) ?? (await createClient());
  let set: PlaybookSet;
  try {
    set = await loadPlaybookSet(db);
  } catch (e) {
    console.error(`[playbooks] read failed company=${ctx.companyId}: ${e instanceof Error ? e.message : String(e)}`);
    return NextResponse.json({ error: "Couldn't load the playbook." }, { status: 500 });
  }
  const view = (p: PlaybookRow) => ({ key: p.key, name: p.name, elements: p.elements });
  return NextResponse.json({ playbook: set.fallback ? view(set.fallback) : null, byType: Object.fromEntries([...set.byType].map(([t, p]) => [t, view(p)])), builtIns: PLAYBOOKS });
}

export async function POST(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-playbooks-write", windowMs: 60_000, max: 20 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const body = await readBody(req, Body);
  if (body instanceof NextResponse) return body;
  let name: string;
  let elements: unknown;
  if (body.key === "default") {
    name = "Company default";
    elements = [];
  } else if (body.key === "custom") {
    const parsed = parseElements(body.elements);
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
    name = body.name;
    elements = parsed.elements;
  } else {
    name = PLAYBOOKS[body.key].name;
    elements = PLAYBOOKS[body.key].elements;
  }
  const db = callerScopedDb(req) ?? (await createClient());
  const { error } = await db.from("deal_playbooks").insert({ company_id: ctx.companyId, key: body.key, name, elements, actor_id: ctx.userId, ...(body.dealType ? { deal_type: body.dealType } : {}) });
  if (error) {
    if (error.code === "42501") return NextResponse.json({ error: "Only a manager or admin can choose the playbook." }, { status: 403 });
    console.error(`[playbooks] save failed company=${ctx.companyId}: ${error.message}`);
    return NextResponse.json({ error: "Couldn't save the playbook." }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
