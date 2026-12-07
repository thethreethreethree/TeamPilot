import { NextRequest, NextResponse } from "next/server";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { briefVerdicts } from "@/lib/coach/remote/revenue/briefAccess";
import { PULSE_ACCOUNT_DAYS, briefBases, newestPerAccount, pulseAccounts, type AccountBriefRow } from "@/lib/coach/remote/pulseAccounts";

/**
 * GET /api/coach/remote/pulse/accounts — this week's account recaps (Pulse part 3; Gong F30.7 weekly recaps). For the
 * phone app's Pulse.
 *
 * Reads only stored account briefs (0409) — no model call. account_briefs' RLS (0411: the reader must be able to
 * open every call a brief read) picks the rows; briefAccess.ts's verdict — the same one the account panel uses — then
 * drops any whose calls are hidden from the reader or outside their reach. Account names come through the caller's
 * own client. A failed read is a 500, never an empty week.
 */
const ROWS = 300;
const MISSING = new Set(["PGRST205", "42P01"]);

export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-pulse-accounts", windowMs: 60_000, max: 60 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const db = callerScopedDb(req) ?? (await createClient());
  const fail = (what: string, message: string) => {
    console.error(`[pulse-accounts] ${what} failed user=${ctx.userId}: ${message}`);
    return NextResponse.json({ error: "Couldn't load account recaps." }, { status: 500 });
  };

  const since = new Date(Date.now() - PULSE_ACCOUNT_DAYS * 86_400_000).toISOString();
  const r = await db.from("account_briefs").select("id, account_id, basis, brief, created_at").gte("created_at", since).order("id", { ascending: false }).limit(ROWS);
  if (r.error) {
    if (MISSING.has(String(r.error.code))) return NextResponse.json({ days: PULSE_ACCOUNT_DAYS, accounts: [] });
    return fail("briefs read", r.error.message);
  }
  const rows = newestPerAccount((r.data ?? []) as AccountBriefRow[]);
  if (!rows.length) return NextResponse.json({ days: PULSE_ACCOUNT_DAYS, accounts: [] });

  let verdicts: boolean[];
  try {
    verdicts = await briefVerdicts(db, createAdminClient(), ctx.userId, briefBases(rows));
  } catch (e) {
    return fail("visibility check", e instanceof Error ? e.message : String(e));
  }
  const ids = rows.filter((_, i) => verdicts[i]).map((x) => String(x.account_id));
  const names = new Map<string, string | null>();
  for (let i = 0; i < ids.length; i += 150) {
    const n = await db.from("accounts_current").select("id, name").in("id", ids.slice(i, i + 150));
    if (n.error) return fail("names read", n.error.message);
    for (const a of (n.data ?? []) as Array<{ id: string; name: string | null }>) names.set(String(a.id), a.name);
  }
  return NextResponse.json({ days: PULSE_ACCOUNT_DAYS, accounts: pulseAccounts(rows, verdicts, names) });
}
