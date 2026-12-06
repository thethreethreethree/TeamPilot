import { NextRequest, NextResponse } from "next/server";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { dayIn } from "@/lib/coach/remote/revenue/daily";

/**
 * GET /api/coach/remote/prospects/:pid/warning-history — Revenue R17a (Gong F20.5, "when a warning was raised"):
 * { today, days: [{ day, reasons }] }, the deal's nightly warning snapshots (0382) for the last 90 days, newest first,
 * with the company's own day as the nightly job dates it (revenue/daily.ts dayIn). The panel turns them into "since"
 * lines with warningSince, against the warnings it shows now. Read through the CALLER's client: the snapshots' RLS
 * gives a rep their own deals and a manager the reps the tree allows; anyone else gets an empty list, which the
 * panel reads as "no record" and claims nothing. A failed read — including the company's time zone, since the wrong
 * day would shift every "since" — is a 500, never an empty history.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const HISTORY_DAYS = 90;

export async function GET(req: NextRequest, { params }: { params: Promise<{ pid: string }> }) {
  const limited = rateLimit(req, { id: "remote-deal-warning-history", windowMs: 60_000, max: 120 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const { pid } = await params;
  if (!UUID.test(pid)) return NextResponse.json({ error: "Deal not found." }, { status: 404 });
  const db = callerScopedDb(req) ?? (await createClient());
  const { data: co, error: cErr } = await db.from("companies").select("timezone").eq("id", ctx.companyId).maybeSingle();
  if (cErr) return NextResponse.json({ error: "Couldn't read this deal's warning history." }, { status: 500 });
  const today = dayIn((co as { timezone?: string | null } | null)?.timezone ?? null, new Date());
  const from = new Date(Date.parse(`${today}T00:00:00Z`) - HISTORY_DAYS * 86_400_000).toISOString().slice(0, 10);
  // One row per deal per day (unique (prospect_id, day)), so 90 days is at most 91 rows — no paging needed.
  const { data, error } = await db
    .from("deal_warning_snapshots")
    .select("day, reasons")
    .eq("prospect_id", pid)
    .gte("day", from)
    .order("day", { ascending: false })
    .limit(HISTORY_DAYS + 1);
  if (error) {
    console.error(`[warning-history] read failed company=${ctx.companyId}: ${error.message}`);
    return NextResponse.json({ error: "Couldn't read this deal's warning history." }, { status: 500 });
  }
  const days = ((data ?? []) as Array<{ day: string; reasons: string[] | null }>).map((r) => ({ day: r.day, reasons: r.reasons ?? [] }));
  return NextResponse.json({ today, days });
}
