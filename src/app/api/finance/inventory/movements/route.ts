import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { supabaseEnabled } from "@/lib/supabase/config";

/**
 * GET /api/finance/inventory/movements?item=<uuid>&ageMs=<ms> — the caller's OWN movements of one item, from a little
 * before a press until now. Read-only.
 *
 * Why it exists (review round 41): after a Receive or Sell whose answer was lost, the page judged it by the item's stock on
 * hand, which a colleague's movement also changes. A colleague selling 1 while my Sell 1 never landed read as "Sale
 * posted"; my receive landing while a colleague sold the same read as "not posted" and invited a second receipt. The
 * movement ledger (0180, append-only, `created_by` stamped by the posting functions) says who posted what, so the page
 * matches its own movement instead.
 *
 * `ageMs` is how long ago the press was, measured on the page's clock, so the server places it on its own clock without
 * trusting the two clocks to agree. The answer gives `pressAt` (the server's estimate of the press) and every movement of
 * mine since WINDOW_MS before it, so the page can tell "posted after the press" from "a matching movement just before it".
 * Company and finance-view scoping are the table's RLS (company_id = auth_company_id() and fin_can_view()), read through
 * the caller's client, as the inventory GET does.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** How far before the press the read reaches, so a matching movement made just before it shows as such. */
const WINDOW_MS = 15 * 60_000;
const MAX_AGE_MS = 24 * 60 * 60_000;

export async function GET(req: NextRequest) {
  if (!supabaseEnabled) return NextResponse.json({ error: "Live mode required." }, { status: 400 });
  const item = req.nextUrl.searchParams.get("item") ?? "";
  const ageRaw = req.nextUrl.searchParams.get("ageMs") ?? "";
  const age = Number(ageRaw);
  if (!UUID.test(item) || ageRaw.trim() === "" || !Number.isFinite(age) || age < 0 || age > MAX_AGE_MS) {
    return NextResponse.json({ error: "Unknown item or time." }, { status: 400 });
  }
  const sb = await createClient();
  const { data: auth } = await sb.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });

  const pressAt = Date.now() - age;
  const { data, error } = await sb
    .from("fin_inventory_movements")
    .select("id, kind, qty, unit_cost, occurred_at, reason")
    .eq("item_id", item)
    .eq("created_by", auth.user.id)
    .gte("occurred_at", new Date(pressAt - WINDOW_MS).toISOString())
    .order("occurred_at", { ascending: true });
  if (error) {
    console.error("[finance/inventory/movements] read failed:", error.message);
    return NextResponse.json({ error: "Could not read the stock movements." }, { status: 500 });
  }
  return NextResponse.json({ movements: data ?? [], pressAt: new Date(pressAt).toISOString() });
}
