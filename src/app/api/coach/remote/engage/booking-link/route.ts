import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { readBody } from "@/lib/api/validate";
import { cleanBookingUrl, BOOKING_URL_MAX } from "@/lib/coach/remote/engage/bookingLink";

/**
 * /api/coach/remote/engage/booking-link — the caller's own booking link for {my_booking_link} (0489; Gong gap C-ENG-52).
 *   GET → { url: string | null } — the newest row of the caller's own; a failed read is a 500, never "no link".
 *   POST { url: string | null } → { url } — a new row (null clears it). Only https links, no spaces, at most 300 characters;
 *        anything else is refused in words. Written through the caller's client: 0489's policy allows only their own.
 */
const Body = z.object({ url: z.string().max(BOOKING_URL_MAX + 50).nullable() });

export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "engage-booking-link-read", windowMs: 60_000, max: 120 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const db = callerScopedDb(req) ?? (await createClient());
  const { data, error } = await db.from("engage_booking_links").select("url").eq("user_id", ctx.userId).order("id", { ascending: false }).limit(1).maybeSingle();
  if (error) {
    console.error(`[booking-link] read failed company=${ctx.companyId}: ${error.message}`);
    return NextResponse.json({ error: "Couldn't read your booking link." }, { status: 500 });
  }
  return NextResponse.json({ url: (data as { url: string | null } | null)?.url ?? null });
}

export async function POST(req: NextRequest) {
  const limited = rateLimit(req, { id: "engage-booking-link-write", windowMs: 60_000, max: 20 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const body = await readBody(req, Body);
  if (body instanceof NextResponse) return body;
  let url: string | null = null;
  if (body.url !== null && body.url.trim() !== "") {
    url = cleanBookingUrl(body.url);
    if (!url) return NextResponse.json({ error: "Use the full https:// link to your booking page, with no spaces." }, { status: 400 });
  }
  const db = callerScopedDb(req) ?? (await createClient());
  const { error } = await db.from("engage_booking_links").insert({ company_id: ctx.companyId, user_id: ctx.userId, url });
  if (error) {
    console.error(`[booking-link] write failed company=${ctx.companyId}: ${error.code} ${error.message}`);
    return NextResponse.json({ error: "Couldn't save your booking link." }, { status: 500 });
  }
  return NextResponse.json({ url });
}
