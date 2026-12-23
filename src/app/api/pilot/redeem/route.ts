import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { supabaseEnabled } from "@/lib/supabase/config";
import { rateLimit } from "@/lib/api/rateLimit";
import { moduleLanding } from "@/lib/nav/landing";
import { readJsonObject } from "@/lib/api/readJsonObject";
import { isValidTz } from "@/lib/schedule/settings";

/**
 * POST /api/pilot/redeem — redeem a pilot code for the signed-in user.
 * Body: { code: string, companyName: string, fullName?: string, timezone?: string }
 * Returns: { companyId, module, landing, timezone }
 *
 * The client signs up (supabase.auth.signUp) first, then calls this. The
 * SECURITY DEFINER redeem_pilot_code() (0197) creates the company, attaches the
 * caller as admin, provisions the code's module, skips the §3.4 control window
 * (founder-authorized pilot deviation), and marks the code used (single-use is
 * row-lock enforced in the RPC). Same auth→RPC shape as /api/team/accept.
 */

// Post-redeem landing per module (soft land-in-module) comes from the shared
// moduleLanding() map — the SAME map the login flow uses via /api/me/landing, so
// app and website agree on where a module's user belongs (A21).

export async function POST(req: NextRequest) {
  const limited = rateLimit(req, { id: "pilot-redeem", windowMs: 60_000, max: 10 });
  if (limited) return limited;
  if (!supabaseEnabled) {
    return NextResponse.json({ error: "Live mode required." }, { status: 400 });
  }
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) {
    return NextResponse.json({ error: "Sign in first to redeem a code." }, { status: 401 });
  }

  const { code, companyName, fullName, timezone } = await readJsonObject(req).catch(() => ({}));
  if (typeof code !== "string" || code.trim().length === 0) {
    return NextResponse.json({ error: "Access code required." }, { status: 400 });
  }
  if (typeof companyName !== "string" || companyName.trim().length === 0) {
    return NextResponse.json({ error: "Company name required." }, { status: 400 });
  }
  // The same bounds as the settings page (company name, 200) and a profile (full name, 200), 2026-12-15: neither the
  // route nor redeem_pilot_code limited them, and the company name is shown on every page.
  if (companyName.trim().length > 200) {
    return NextResponse.json({ error: "Keep the company name to 200 characters." }, { status: 400 });
  }
  if (typeof fullName === "string" && fullName.trim().length > 200) {
    return NextResponse.json({ error: "Keep your name to 200 characters." }, { status: 400 });
  }
  if (code.length > 200) return NextResponse.json({ error: "Invalid access code." }, { status: 400 });

  const { data, error } = await supabase.rpc("redeem_pilot_code", {
    p_code: code,
    p_company_name: companyName,
    p_full_name: typeof fullName === "string" && fullName.trim() ? fullName : null,
  });
  if (error) {
    // The RPC raises human-readable messages ("already been used", "Invalid access
    // code", "already belongs to a company") as P0001 — surface them; they're safe to show. Anything else is a database
    // failure whose text is not for a visitor (review 2026-12-14): logged, and a plain retry message.
    if (error.code === "P0001") return NextResponse.json({ error: error.message }, { status: 422 });
    console.error(`[pilot/redeem] redeem failed: ${error.message}`);
    return NextResponse.json({ error: "Couldn't redeem the code just now. Try again." }, { status: 500 });
  }

  const result = (data ?? {}) as { company_id?: string; module?: string };
  const mod = result.module ?? "elostate";
  // The owner's own time zone, sent by the redeem page (2026-12-24). A new company starts on UTC (0224's default), and
  // Today, follow-up due dates and call briefs read the company zone, so a US team's day was a UTC day until someone
  // found Settings. Best effort: an unknown zone is ignored, and a failed save leaves UTC (changeable in Settings) rather
  // than failing a redemption that already used the code. Through the caller's own client: the redeemer is the new
  // company's admin, the same rule the settings route's PATCH relies on.
  let savedZone: string | null = null;
  // Case is left to the database: 0587 stores the zone list's own spelling, and the stored value is what is reported.
  const zone = isValidTz(timezone) ? timezone : null;
  if (result.company_id && zone && zone.toUpperCase() !== "UTC") {
    try {
      const { data: rows, error: tzErr } = await supabase.from("companies").update({ timezone: zone }).eq("id", result.company_id).select("id, timezone");
      if (tzErr) console.error(`[pilot/redeem] time zone not saved company=${result.company_id}: ${tzErr.message}`);
      // A write the row rules filter out returns no error and no row: not saved, and said so in the log.
      else if (!rows?.length) console.error(`[pilot/redeem] time zone not saved company=${result.company_id}: no row updated`);
      // The zone as stored: 0587 keeps the zone list's own spelling, which is what the done screen should name.
      else savedZone = typeof rows[0]?.timezone === "string" ? rows[0].timezone : zone;
    } catch (e) {
      console.error(`[pilot/redeem] time zone not saved company=${result.company_id}:`, e);
    }
  }
  return NextResponse.json({
    companyId: result.company_id ?? null,
    module: mod,
    landing: moduleLanding(mod),
    // The zone the new company now uses, or null when it stayed on UTC; the redeem page tells the owner.
    timezone: savedZone,
  });
}
