import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { AuthReadError, type AuthContext } from "@/lib/supabase/auth-helpers";
import { requireVendorAdmin } from "@/lib/crm/vendorAuth";
import { isUuid } from "@/lib/api/isUuid";
import { rateLimit } from "@/lib/api/rateLimit";
import { readBody, SupportUpdateSchema } from "@/lib/api/validate";

/**
 * GET /api/admin/support/:id — one sent report in full (its screenshot included) with its thread, for EloState support.
 * POST — support answers: a status, a note, or both, added to the thread the sender's company reads (C-COM-14,
 * 2026-12-26; 0602). EloState admins only. Each press adds an entry, so the screen reads the thread back after a lost
 * answer before offering to send again.
 */
// The reply box holds a lost answer for this long before calling it unsaved (SUPPORT_WRITE_MAX_S; cross-exam round 50).
export const maxDuration = 15;

async function gate(): Promise<AuthContext | NextResponse> {
  try {
    return await requireVendorAdmin("The support inbox is for EloState staff only.");
  } catch (e) {
    if (e instanceof AuthReadError) return NextResponse.json({ error: "Couldn't load your account just now. Try again." }, { status: 500 });
    throw e;
  }
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const limited = rateLimit(req, { id: "admin-support-read", windowMs: 60_000, max: 120 });
  if (limited) return limited;
  const { id } = await params;
  if (!isUuid(id)) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const g = await gate();
  if (g instanceof NextResponse) return g;
  const db = await createClient();
  const { data: r, error } = await db.from("support_requests").select("id, feedback_id, sent_at").eq("id", id).maybeSingle();
  if (error) {
    console.error(`[admin support] request read failed id=${id}: ${error.message}`);
    return NextResponse.json({ error: "Couldn't load this request. Try again." }, { status: 500 });
  }
  if (!r) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const fid = (r as { feedback_id: string }).feedback_id;
  const [fb, ev] = await Promise.all([
    db.from("feedback").select("id, kind, title, body, page_path, payload, viewport, created_at").eq("id", fid).maybeSingle(),
    db.from("support_request_events").select("status, note, by_support, at").eq("request_id", id).order("id", { ascending: true }),
  ]);
  if (fb.error || ev.error) {
    console.error(`[admin support] detail read failed id=${id}: ${fb.error?.message ?? ev.error?.message}`);
    return NextResponse.json({ error: "Couldn't load this request. Try again." }, { status: 500 });
  }
  if (!fb.data) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const events = ((ev.data ?? []) as Array<{ status: string | null; note: string; by_support: boolean; at: string }>).map((e) => ({ status: e.status, note: e.note, bySupport: e.by_support, at: e.at }));
  return NextResponse.json({ request: { id, sentAt: (r as { sent_at: string }).sent_at }, feedback: fb.data, events });
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const limited = rateLimit(req, { id: "admin-support-answer", windowMs: 60_000, max: 60 });
  if (limited) return limited;
  const { id } = await params;
  if (!isUuid(id)) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const g = await gate();
  if (g instanceof NextResponse) return g;
  const body = await readBody(req, SupportUpdateSchema);
  if (body instanceof NextResponse) return body;
  const db = await createClient();
  const { error } = await db.from("support_request_events").insert({ request_id: id, status: body.status ?? null, note: body.note, by_id: g.userId, by_support: true });
  if (error) {
    // A request that doesn't exist fails its foreign key.
    if (error.code === "23503") return NextResponse.json({ error: "Not found." }, { status: 404 });
    // The database does not count this account as EloState support (is_vendor_super_admin), whatever the route's own
    // check said: refused in words, not a 500 (cross-exam round 50).
    if (error.code === "42501") return NextResponse.json({ error: "The database does not count this account as EloState support, so it can't answer here." }, { status: 403 });
    console.error(`[admin support] answer failed id=${id}: ${error.message}`);
    return NextResponse.json({ error: "Couldn't save your answer. Try again." }, { status: 500 });
  }
  return NextResponse.json({ saved: true });
}
