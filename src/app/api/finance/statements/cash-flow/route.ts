import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { supabaseEnabled } from "@/lib/supabase/config";
import { fetchAllPagedResult } from "@/lib/supabase/paginate";
import { isRealDay } from "@/lib/datetime/isoDay";

/**
 * GET /api/finance/statements/cash-flow?from=YYYY-MM-DD&to=YYYY-MM-DD
 *
 * from/to (either may be left out) cover entries dated inside the range, the same range the Income Statement uses, through
 * fin_cash_flow_between (0590). The answer's `range` says what was covered; null means every posted entry ("All time"),
 * which is also what it says if 0590 is not applied yet, so the page never labels all-time figures as one month's.
 *
 * The Cash Flow Statement (migration 0164): where the company's money actually came from and went.
 *
 * WHAT THIS ROUTE REFUSES TO DO: hide the 'unclassified' section.
 *
 * It would be trivially easy — and it would make the statement look finished — to fold unclassified
 * movements into Operating before returning. Do not. The net change in cash ties out either way, so the
 * lie would be undetectable: a company funded by an owner's injection would appear to be generating cash
 * from trading, and every balance check in this system would agree.
 *
 * So unclassified is returned as its own section, and the response carries an explicit flag so the UI
 * cannot accidentally render a tidy statement over an unattributed remainder. A visible gap is a prompt
 * to classify an account. An invisible one is a false statement with a clean bill of health.
 */

const SECTION_ORDER = ["operating", "investing", "financing", "unclassified"] as const;

export async function GET(req: NextRequest) {
  if (!supabaseEnabled) return NextResponse.json({ sections: [], netChange: 0 });

  const sb = await createClient();
  const { data: auth } = await sb.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });

  const fromParam = req.nextUrl.searchParams.get("from");
  const toParam = req.nextUrl.searchParams.get("to");
  if ((fromParam && !isRealDay(fromParam)) || (toParam && !isRealDay(toParam))) {
    return NextResponse.json({ error: "That is not a real day." }, { status: 400 });
  }

  // A range (the page's period) is summed in SQL by entry date: numeric sums, one row per section (0590).
  if (fromParam || toParam) {
    const { data, error } = await sb.rpc("fin_cash_flow_between", { p_from: fromParam || null, p_to: toParam || null });
    if (!error) {
      return NextResponse.json(statement((data ?? []) as Row[], { from: fromParam || null, to: toParam || null }));
    }
    if (!isMissingCashFlowBetween(error)) {
      return NextResponse.json({ error: "Could not load the cash flow statement." }, { status: 500 });
    }
    // 0590 not applied yet: answer all time below, and say so with range null.
  }

  // PAGED (audit 2026-08-19): all time sums EVERY period's rows in JS; fin_cash_flow_summary is
  // per (period_id, section), so a tenant with years of monthly books crosses the 1000-row PostgREST cap and the
  // all-time statement + netChange silently truncate. Paging fetches the full set; the honest 500 below is kept.
  const { data, error } = await fetchAllPagedResult<{ period_id: string; section: string; net_amount: number }>(
    (from, to) => {
      const base = sb.from("fin_cash_flow_summary").select("period_id, section, net_amount");
      // A unique order (the view's key) so pages neither repeat nor skip a row (paging sweep 2026-11-26).
      return base.order("period_id", { ascending: true }).order("section", { ascending: true }).range(from, to);
    },
    { label: "cash flow summary" },
  );

  // A read failure must never render as a zeroed statement. "We could not load your cash flow" and
  // "your company moved no cash" are wildly different facts, and only one of them is safe to act on.
  if (error) {
    return NextResponse.json({ error: "Could not load the cash flow statement." }, { status: 500 });
  }

  return NextResponse.json(statement(data ?? [], null));
}

type Row = { section: string; net_amount: number | string | null };

/** PostgREST's "no such function" (PGRST202) or Postgres's (42883), only when it names this function. */
function isMissingCashFlowBetween(error: { code?: string | null; message?: string | null }): boolean {
  const msg = typeof error.message === "string" ? error.message : "";
  if (!msg.includes("fin_cash_flow_between")) return false;
  return error.code === "PGRST202" || error.code === "42883" || /could not find|does not exist|schema cache/i.test(msg);
}

function statement(rows: Row[], range: { from: string | null; to: string | null } | null) {
  // Each section is added up in full and rounded ONCE, to whole ten-thousandths (the ledger's numeric(19,4)): a float
  // running total leaves residue (0.1 + 0.2 - 0.3 = 5.5e-17) that the page would print as a signed zero. Not rounded row
  // by row: the view splits a receipt across counter-accounts by weight (0164), so a row can carry a long decimal
  // (107.00 split 100/7), and rounding each period's row before adding drifts (cross-examination 2026-12-24).
  const sums = new Map<string, number>();
  for (const r of rows) {
    const n = Number(r.net_amount ?? 0);
    sums.set(r.section as string, (sums.get(r.section as string) ?? 0) + (Number.isFinite(n) ? n : 0));
  }
  const units = new Map<string, number>([...sums].map(([k, v]) => [k, Math.round(v * 10_000)]));

  const sections = SECTION_ORDER.map((s) => ({ section: s, netAmount: (units.get(s) ?? 0) / 10_000 }));
  const netChange = SECTION_ORDER.reduce((sum, s) => sum + (units.get(s) ?? 0), 0) / 10_000;

  const unclassifiedUnits = units.get("unclassified") ?? 0;
  const unclassified = unclassifiedUnits / 10_000;

  return {
    sections,
    netChange,
    // Surfaced deliberately, so no caller can render a tidy statement while money sits unattributed.
    // If this is non-zero, the statement is INCOMPLETE, not merely untidy — some of the cash that moved
    // is not yet explained by any category, and the sections below it cannot be trusted as a description
    // of how the company generates money.
    hasUnclassified: Math.abs(unclassifiedUnits) >= 50, // half a cent or more: what the page prints as at least a cent
    unclassifiedAmount: unclassified,
    // What the figures cover: null is every posted entry, which the page labels "All time".
    range,
  };
}
