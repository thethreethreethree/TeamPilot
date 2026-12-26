import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { requireSalesCoachManager, salesCoachManagerOrRefusal } from "@/lib/api/requireSalesCoachManager";
import { recordAudit } from "@/lib/audit/recordAudit";
import { fetchAllPagedResult } from "@/lib/supabase/paginate";
import { readPitchPeriod } from "@/lib/coach/pitchScore/readPitchPeriod";
import { companyVisibility, repSeesOwn } from "@/lib/coach/pitchScore/scoreVisibility";
import { parseCompetition, statusOf, tallyCompetition, type CompetitionMeasure, type Tally } from "@/lib/coach/remote/competition";
import { readJsonObject } from "@/lib/api/readJsonObject";

/**
 * /api/coach/remote/competitions — Online Sales competitions (founder revision 2026-12-13; 0498).
 *
 * GET — anyone in the company: the 20 newest competitions, each with its status and, once started, live results read
 * from the same scored phone and video calls as the Leaderboard (nothing stored, so the two never disagree). Results
 * are withheld when the company's phone & video scorecard is hidden from reps (0401) — the same rule the board follows —
 * and the card says so rather than showing zeros. Managers also get the roster to set one up.
 * POST — managers: set one up. Every rep on a side must be in the caller's company. An audit row is written.
 * Service role, every read and write pinned to the caller's company.
 */
const MISSING = new Set(["PGRST205", "42P01"]);
const NOT_APPLIED = "Competitions aren't switched on for this account yet.";
const LIST = 20;

type Row = {
  id: string; title: string; measure: CompetitionMeasure; prize: string | null; starts_at: string; ends_at: string;
  side_a_name: string; side_b_name: string; side_a: string[]; side_b: string[]; created_by: string; created_at: string;
};

export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-competitions-read", windowMs: 60_000, max: 120 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const isManager = (await requireSalesCoachManager(req)) !== null;
  const admin = createAdminClient();
  const fail = (what: string, msg: string) => {
    console.error(`[competitions] ${what} read failed company=${ctx.companyId}: ${msg}`);
    return NextResponse.json({ error: "Couldn't load competitions." }, { status: 500 });
  };

  const { data, error } = await admin
    .from("remote_competitions")
    .select("id, title, measure, prize, starts_at, ends_at, side_a_name, side_b_name, side_a, side_b, created_by, created_at")
    .eq("company_id", ctx.companyId)
    .order("starts_at", { ascending: false })
    .order("id")
    .limit(LIST);
  if (error) {
    if (MISSING.has(String(error.code))) return NextResponse.json({ competitions: [], isManager, people: [], notReady: NOT_APPLIED });
    return fail("competitions", error.message);
  }
  const rows = (data ?? []) as Row[];
  const ids = rows.map((r) => r.id);
  const cancelled = new Set<string>();
  if (ids.length) {
    const c = await admin.from("remote_competition_cancels").select("competition_id").eq("company_id", ctx.companyId).in("competition_id", ids);
    if (c.error) return fail("cancels", c.error.message);
    for (const x of c.data ?? []) cancelled.add(String(x.competition_id));
  }

  let scoresShown = true;
  try {
    scoresShown = repSeesOwn((await companyVisibility(admin, ctx.companyId)).remote);
  } catch (e) {
    return fail("visibility", e instanceof Error ? e.message : String(e));
  }

  const now = Date.now();
  const competitions: Array<Record<string, unknown>> = [];
  for (const r of rows) {
    const status = statusOf({ startsAt: r.starts_at, endsAt: r.ends_at, cancelled: cancelled.has(r.id) }, now);
    let results: Tally | null = null;
    let capped = false;
    if (scoresShown && (status === "live" || status === "ended")) {
      const to = new Date(Math.min(now, Date.parse(r.ends_at))).toISOString();
      const inIt = new Set([...r.side_a, ...r.side_b]);
      // Only the competitors' calls: a company-wide read hit its bound in a busy window and cut the results short.
      // Every pitch in the window (review 2026-12-20): newest-first 900 settled a long contest on its last few days.
      const read = await readPitchPeriod({ companyId: ctx.companyId, repIds: [...inIt], from: r.starts_at, to, totalsOnly: true, module: "remote_sales" }, admin);
      if (!read) return fail("pitches", `competition=${r.id}`);
      capped = read.capped;
      results = tallyCompetition(read.pitches.filter((p) => p.repId && inIt.has(p.repId)), {
        measure: r.measure,
        sideA: { name: r.side_a_name, reps: r.side_a },
        sideB: { name: r.side_b_name, reps: r.side_b },
      });
    }
    competitions.push({
      id: r.id, title: r.title, measure: r.measure, prize: r.prize, startsAt: r.starts_at, endsAt: r.ends_at, status,
      oneOnOne: r.side_a.length === 1 && r.side_b.length === 1,
      sideA: { name: r.side_a_name, reps: r.side_a }, sideB: { name: r.side_b_name, reps: r.side_b },
      results, capped, scoresHidden: !scoresShown && status !== "upcoming" && status !== "cancelled",
      // The cancel route's own rule, returned as a verdict so the screen never offers what the server would refuse.
      canCancel: isManager && (status === "live" || status === "upcoming") && (String(r.created_by) === ctx.userId || ctx.isAdmin === true),
    });
  }

  // Names for everyone on a side, and (managers) the roster to pick from — both pinned to the company.
  const people = await fetchAllPagedResult<{ id: string; full_name: string | null }>(
    (f, t) => admin.from("profiles").select("id, full_name").eq("company_id", ctx.companyId).order("full_name").order("id").range(f, t),
    { label: "competition people", maxRows: 5_000 },
  );
  if (people.error) return fail("people", people.error.message);
  const names: Record<string, string> = {};
  for (const p of people.data ?? []) names[String(p.id)] = p.full_name ?? "Name unavailable";
  return NextResponse.json({
    competitions,
    isManager,
    names,
    people: isManager ? (people.data ?? []).map((p) => ({ id: String(p.id), name: p.full_name ?? "Name unavailable" })) : [],
    meId: ctx.userId,
  });
}

export async function POST(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-competitions-write", windowMs: 60_000, max: 20 });
  if (limited) return limited;
  const manager = await salesCoachManagerOrRefusal(req, "Only a manager can set up a competition.");
  if (manager instanceof NextResponse) return manager;
  const parsed = parseCompetition(await readJsonObject(req).catch(() => null));
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const c = parsed.value;
  const admin = createAdminClient();
  const everyone = [...c.sideA.reps, ...c.sideB.reps];
  const { data: found, error: pErr } = await admin.from("profiles").select("id").eq("company_id", manager.companyId).in("id", everyone);
  if (pErr) {
    console.error(`[competitions] roster check failed company=${manager.companyId}: ${pErr.message}`);
    return NextResponse.json({ error: "Couldn't set it up." }, { status: 500 });
  }
  if ((found ?? []).length !== everyone.length) return NextResponse.json({ error: "Unknown rep." }, { status: 400 });
  const { data, error } = await admin
    .from("remote_competitions")
    .insert({
      company_id: manager.companyId, created_by: manager.userId, title: c.title, measure: c.measure, prize: c.prize,
      starts_at: c.startsAt, ends_at: c.endsAt, side_a_name: c.sideA.name, side_b_name: c.sideB.name, side_a: c.sideA.reps, side_b: c.sideB.reps,
    })
    .select("id")
    .single();
  if (error) {
    if (MISSING.has(String(error.code))) return NextResponse.json({ error: NOT_APPLIED }, { status: 503 });
    console.error(`[competitions] insert failed company=${manager.companyId}: ${error.message}`);
    return NextResponse.json({ error: "Couldn't set it up." }, { status: 500 });
  }
  await recordAudit(admin, { companyId: manager.companyId, actorId: manager.userId, action: "competition.create", objectType: "competition", objectId: String(data.id), meta: { measure: c.measure, sides: [c.sideA.reps.length, c.sideB.reps.length] } });
  return NextResponse.json({ id: data.id }, { status: 201 });
}
