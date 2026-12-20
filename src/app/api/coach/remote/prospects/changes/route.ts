import { NextRequest, NextResponse } from "next/server";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { listProspects } from "@/lib/coach/remote/prospects";
import { categoryValueAt, createdByWeek, openValueAt, pipelineChanges, summarize, valueWaterfall } from "@/lib/coach/remote/pipelineChanges";
import { loadProspectEvents } from "@/lib/coach/remote/prospectEvents";

/**
 * GET /api/coach/remote/prospects/changes?repId=<id|team>&from=<ISO>&to=<ISO> — what changed in the pipeline in the period
 * (2026-11-23; pipelineChanges.ts; ledger F23.7). Read through the CALLER's client: the prospects they may see (their own,
 * a report's, or their tree for "team") and those prospects' full event history (needed to know each one's state before
 * the period). A failed read is a 500, never an empty week. `weeks=N` (2–12) adds `trend`: the open pipeline value at
 * `to` and at each of the N−1 earlier week boundaries (openValueAt), oldest first, and `trendByCategory` (C-FCST-15):
 * the same weeks' value by the forecast category each deal held then (categoryValueAt).
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-prospect-changes", windowMs: 60_000, max: 60 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const sp = new URL(req.url).searchParams;
  const asked = sp.get("repId");
  if (asked && asked !== "team" && !UUID.test(asked)) return NextResponse.json({ error: "Unknown rep." }, { status: 400 });
  const from = sp.get("from") ?? "";
  const to = sp.get("to") ?? "";
  // The pattern alone lets an impossible date through ("2026-13-45T00:00Z"): Date.parse is NaN, every comparison below
  // is false, and toISOString then threw — a 500. A real instant is checked first.
  if (!ISO.test(from) || !ISO.test(to) || !Number.isFinite(Date.parse(from)) || !Number.isFinite(Date.parse(to)) || Date.parse(to) <= Date.parse(from) || Date.parse(to) - Date.parse(from) > 93 * 86_400_000) {
    return NextResponse.json({ error: "Give a period of up to three months." }, { status: 400 });
  }
  const repId = asked === "team" ? undefined : asked || ctx.userId;
  const db = callerScopedDb(req) ?? (await createClient());
  const prospects = await listProspects(db, repId, { lite: true });
  if (prospects === null) return NextResponse.json({ error: "Couldn't load the pipeline." }, { status: 500 });
  const events = await loadProspectEvents(db, prospects.map((p) => p.id));
  if (events === null) return NextResponse.json({ error: "Couldn't load the pipeline's changes." }, { status: 500 });
  const changes = pipelineChanges(events, new Date(from).toISOString(), new Date(to).toISOString());
  const nameOf = new Map(prospects.map((p) => [p.id, p.name]));
  const weeks = Math.min(12, Math.max(0, Number(sp.get("weeks")) || 0));
  const ends = Array.from({ length: weeks }, (_, i) => new Date(Date.parse(to) - (weeks - 1 - i) * 7 * 86_400_000).toISOString());
  const trend = weeks >= 2 ? openValueAt(events, ends) : undefined;
  // C-FCST-15: the same weeks split by the forecast category each deal held then.
  const trendByCategory = weeks >= 2 ? categoryValueAt(events, ends) : undefined;
  // C-DASH-21: the deals added in each of those weeks, and their value as of the week's end.
  const created = weeks >= 2 ? createdByWeek(events, ends) : undefined;
  // C-FCST-14: the period's open value, start to end, step by step (valueWaterfall; its ends are openValueAt's).
  const waterfall = valueWaterfall(events, new Date(from).toISOString(), new Date(to).toISOString());
  return NextResponse.json({ summary: summarize(changes), changes: changes.map((c) => ({ ...c, name: nameOf.get(c.prospectId) ?? null })), waterfall, ...(trend ? { trend, trendByCategory, created } : {}) });
}
