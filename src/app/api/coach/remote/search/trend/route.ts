import { NextRequest, NextResponse } from "next/server";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { searchTrend } from "@/lib/coach/remote/searchTrend";
import { getScheduleSettings } from "@/lib/schedule/settings";
import { createAdminClient } from "@/lib/supabase/admin";
import { dayInZone } from "@/lib/datetime/dayOf";

/**
 * GET /api/coach/remote/search/trend?q=&saidBy=rep|customer&weeks=4..26 — how often a phrase was said on phone and video
 * sales calls, week by week (gap C-CI-90). Read entirely through the CALLER's client, with Search's own word match; see
 * src/lib/coach/remote/searchTrend.ts. A window too big to read whole is refused with a way out, never cut short.
 */
export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-search-trend", windowMs: 60_000, max: 20 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const sp = new URL(req.url).searchParams;
  const q = (sp.get("q") ?? "").trim();
  if (!q) return NextResponse.json({ error: "Which words?" }, { status: 400 });
  if (q.length > 200) return NextResponse.json({ error: "Keep the search under 200 characters." }, { status: 400 });
  const said = sp.get("saidBy");
  if (said && said !== "rep" && said !== "customer" && said !== "all") return NextResponse.json({ error: "Said by whom?" }, { status: 400 });
  const weeks = sp.get("weeks") ? Number(sp.get("weeks")) : 12;
  if (!Number.isInteger(weeks) || weeks < 4 || weeks > 26) return NextResponse.json({ error: "Pick 4 to 26 weeks." }, { status: 400 });
  try {
    // The company's weeks: its time zone and first day of the week (as Team stats and adoption read them).
    const { timezone: timeZone, workweekStart: weekStart } = await getScheduleSettings(createAdminClient(), ctx.companyId);
    const out = await searchTrend(callerScopedDb(req) ?? (await createClient()), {
      q,
      saidBy: said === "rep" || said === "customer" ? said : undefined,
      weeks,
      today: dayInZone(new Date().toISOString(), timeZone),
      timeZone,
      weekStart,
    });
    return NextResponse.json({ weeks: out });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error(`[search-trend] failed user=${ctx.userId}: ${msg}`);
    if (/exceeded/.test(msg)) return NextResponse.json({ error: "Too many calls or matching lines to count in that window. Pick fewer weeks or more specific words." }, { status: 413 });
    return NextResponse.json({ error: "Couldn't build the trend." }, { status: 500 });
  }
}
