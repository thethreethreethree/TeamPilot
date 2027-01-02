import "server-only";
import { NextResponse, after } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { eventValue } from "@/lib/coach/remote/macroMode";
import { recordApiUsage, type ApiCaller } from "./publicApi";
import { runAtRiskAgentsNow } from "@/lib/coach/remote/revenue/daily";

/**
 * POST /api/v1/meetings (0435; Engage plan E26; Gong F31.4) — a key with the "meetings" scope books a deal's next call:
 *   { dealId, date: "YYYY-MM-DD" | null, time?: "HH:MM" } → { ok }
 * Written as the pipeline writes it: a 'next_call' event (appended, §3.1), its value checked by the app's own
 * eventValue (a real calendar date; the rep's local time optional; null clears). Pinned to the key's company; an
 * unknown deal is 404. Made by the key's maker.
 */
const Body = z.object({
  dealId: z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i),
  date: z.string().nullable(),
  time: z.string().optional(),
});
const ROUTE = "/api/v1/meetings";

export async function bookMeeting(req: Request, caller: ApiCaller): Promise<NextResponse> {
  const done = async (body: Record<string, unknown>, status: number) => {
    await recordApiUsage(caller, ROUTE, status);
    return NextResponse.json(body, { status });
  };
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return done({ error: "Send JSON." }, 400);
  }
  const parsed = Body.safeParse(raw);
  if (!parsed.success) return done({ error: "Send {dealId, date: \"YYYY-MM-DD\" or null, time?: \"HH:MM\"}." }, 400);
  const { dealId, date, time } = parsed.data;
  if (date === null && time) return done({ error: "A time needs a date." }, 400);
  const value = eventValue("next_call", date === null ? null : time ? { date, time } : date);
  if (!value) return done({ error: "Use a real date (YYYY-MM-DD) and, if any, a time as HH:MM." }, 400);
  const admin = createAdminClient();
  const { data: deal, error: dErr } = await admin.from("remote_prospects").select("id, company_id").eq("company_id", caller.companyId).eq("id", dealId).maybeSingle();
  if (dErr) return done({ error: "Couldn't read the deal." }, 500);
  if (!deal) return done({ error: "No such deal." }, 404);
  const { error } = await admin.from("remote_prospect_events").insert({ prospect_id: dealId, company_id: caller.companyId, kind: "next_call", value, actor_id: caller.createdBy });
  if (error) {
    console.error(`[api meetings] book failed company=${caller.companyId}: ${error.message}`);
    return done({ error: "Couldn't save the next call." }, 500);
  }
  // A next call booked after the close date can turn the deal at risk: its at-risk agents are checked after the reply,
  // as a save on the pipeline does (C-AI-60, review round 76).
  after(() => runAtRiskAgentsNow(admin, { companyId: caller.companyId, prospectId: dealId }));
  return done({ ok: true, nextCall: value }, 200);
}
