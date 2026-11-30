import { NextRequest, NextResponse } from "next/server";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { contactsOfDeal } from "@/lib/coach/remote/revenue/accounts";
import { buildDryRun, readableDealBrief } from "@/lib/coach/remote/revenue/dealDryRun";

/**
 * GET /api/coach/remote/prospects/:pid/dry-run — a practice of the deal's next call (RSS Phase 14c; Gong F17.12).
 *   → { title, persona, situation, focus } for the roleplay screen (/dashboard/remote-sales/practice?deal=:pid).
 *
 * Read through the caller's own access: the deal (prospects' RLS and the tree), its contacts, and its brief by the one
 * brief-reading rule (readableDealBrief — none when a call it quotes is hidden from the reader). Nothing is stored;
 * names are replaced and personal details removed before anything leaves (dealDryRun.ts).
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(req: NextRequest, { params }: { params: Promise<{ pid: string }> }) {
  const limited = rateLimit(req, { id: "remote-deal-dry-run", windowMs: 60_000, max: 30 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const { pid } = await params;
  if (!UUID.test(pid)) return NextResponse.json({ error: "Deal not found." }, { status: 404 });
  const db = callerScopedDb(req) ?? (await createClient());
  const { data: deal, error: dErr } = await db.from("remote_prospects_current").select("id, name, organization, status, stage_label, next_call_date").eq("id", pid).maybeSingle();
  if (dErr) {
    console.error(`[dry-run] deal read failed deal=${pid}: ${dErr.message}`);
    return NextResponse.json({ error: "Couldn't read this deal." }, { status: 500 });
  }
  if (!deal) return NextResponse.json({ error: "Deal not found." }, { status: 404 });
  if (deal.status !== "open") return NextResponse.json({ error: "This deal is closed — there's no next call to practice." }, { status: 409 });
  let contacts: Awaited<ReturnType<typeof contactsOfDeal>>;
  try {
    contacts = await contactsOfDeal(db, pid);
  } catch (e) {
    console.error(`[dry-run] contacts read failed deal=${pid}: ${e instanceof Error ? e.message : String(e)}`);
    return NextResponse.json({ error: "Couldn't read this deal's people." }, { status: 500 });
  }
  const brief = await readableDealBrief(db, createAdminClient(), pid, ctx.userId);
  if (brief === "failed") return NextResponse.json({ error: "Couldn't read this deal's brief." }, { status: 500 });
  const run = buildDryRun({
    deal: { name: deal.name ?? null, organization: deal.organization ?? null, stageLabel: deal.stage_label ?? null, nextCallDate: deal.next_call_date ?? null },
    contacts: contacts.map((c) => ({ name: c.name, title: c.title, role: c.role })),
    brief: brief && brief !== "missing" ? brief.brief : null,
  });
  return NextResponse.json({ ...run, hasBrief: !!(brief && brief !== "missing") }, { headers: { "Cache-Control": "no-store" } });
}
