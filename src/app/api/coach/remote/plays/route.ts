import { getScheduleSettings, todayInTz } from "@/lib/schedule/settings";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { rateLimit } from "@/lib/api/rateLimit";
import { readBody } from "@/lib/api/validate";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { requireSalesCoachManager, salesCoachManagerOrRefusal } from "@/lib/api/requireSalesCoachManager";
import { readIn } from "@/lib/supabase/paginate";
import { IsoDaySchema } from "@/lib/datetime/isoDay";
import { MAX_PLAY_MESSAGES, playIsFor, playProblem, playStatus, type LiveMessage, type SalesPlay } from "@/lib/coach/remote/salesPlays";

/**
 * /api/coach/remote/plays — sales plays (gap C-AI-48, 2027-01-02; migration 0619).
 *
 * GET           — anyone in the company: every play, newest first, with its status today (the company's calendar day),
 *                 the names of its messages, and `canManage` (the requireSalesCoachManager verdict the screen branches
 *                 on, CLAUDE.md §2.2). A play is guidance, so reps see the list too.
 * GET ?live=1   — the plays on today that are for the caller, each message with what the live guide needs: a keyword
 *                 message's phrases and side (ticked as the rep says them); a smart message is listed, not ticked.
 * POST          — managers: { name, why?, trackerIds[1–6], repIds|null, startsOn, endsOn|null } launches a play.
 *                 Through the manager's own client: 0619's insert policy is the gate and its trigger checks every
 *                 message is a live tracker of the company and every rep is in it. `clientKey` (0619 sales_plays_once):
 *                 the same press sent again answers with the first launch, never a second play.
 */
const MISSING = new Set(["PGRST205", "42P01"]);
const NOT_APPLIED = "Sales plays aren't switched on for this company yet.";

type PlayRow = { id: string; name: string; why: string | null; tracker_ids: string[]; rep_ids: string[] | null; starts_on: string; ends_on: string | null; created_at: string; created_by: string | null };

export async function GET(req: NextRequest) {
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  // Signed in first, then limited per person (cross-exam round 75): a bucket by address is one bucket for an office, and
  // signed-out requests could spend it.
  const limited = rateLimit(req, { id: `remote-plays-read:${ctx.userId}`, windowMs: 60_000, max: 120, perCaller: true });
  if (limited) return limited;
  const db = callerScopedDb(req) ?? (await createClient());
  const fail = (what: string, msg?: string) => {
    console.error(`[plays] ${what} failed company=${ctx.companyId}: ${msg ?? ""}`);
    return NextResponse.json({ error: "Couldn't load the sales plays." }, { status: 500 });
  };
  const live = req.nextUrl.searchParams.get("live") === "1";

  const { data: rows, error } = await db.from("sales_plays").select("id, name, why, tracker_ids, rep_ids, starts_on, ends_on, created_at, created_by").order("created_at", { ascending: false }).limit(200);
  if (error) {
    if (MISSING.has(String(error.code))) return NextResponse.json({ available: false, reason: NOT_APPLIED, plays: [], canManage: false });
    return fail("plays", error.message);
  }
  // The stops of these plays, by id (cross-exam round 74): a capped read of every stop in the company misses today's
  // once there are more, and a stopped play would stay on, live guide included.
  const playIds = ((rows ?? []) as PlayRow[]).map((r) => String(r.id));
  const { data: stops, error: sErr } = await readIn(playIds, (chunk) => db.from("sales_play_stops").select("play_id, stopped_at").in("play_id", chunk), { cap: playIds.length });
  if (sErr) return fail("stops", sErr.message);
  const stoppedAt = new Map(((stops ?? []) as Array<{ play_id: string; stopped_at: string }>).map((s) => [String(s.play_id), s.stopped_at]));
  const { timezone } = await getScheduleSettings(createAdminClient(), ctx.companyId);
  const today = todayInTz(timezone);
  const plays: Array<SalesPlay & { createdBy: string | null }> = ((rows ?? []) as PlayRow[]).map((r) => ({
    id: r.id,
    name: r.name,
    why: r.why,
    trackerIds: r.tracker_ids ?? [],
    repIds: r.rep_ids,
    startsOn: r.starts_on,
    endsOn: r.ends_on,
    createdAt: r.created_at,
    stoppedAt: stoppedAt.get(String(r.id)) ?? null,
    createdBy: r.created_by,
  }));
  // The list: a manager sees every play; a rep sees the plays meant for them, not who else a play was aimed at
  // (review round 76).
  const manager = live ? null : await requireSalesCoachManager(req);
  const shown = live
    ? plays.filter((p) => playStatus(p, today) === "on" && playIsFor(p, ctx.userId))
    : manager
      ? plays
      : plays.filter((p) => playIsFor(p, ctx.userId));

  // The messages, through the caller's client (every tracker of the company is readable to its people, 0276).
  const ids = [...new Set(shown.flatMap((p) => p.trackerIds))];
  // In chunks: every play's messages together can pass the ~390 ids a single request's URL holds.
  const { data: trackers, error: tErr } = await readIn(
    ids,
    (chunk) => db.from("keyword_trackers").select("id, name, phrases, side, kind, active, draft").in("id", chunk),
    { cap: ids.length },
  );
  if (tErr) return fail("messages", tErr.message);
  const byId = new Map(((trackers ?? []) as Array<{ id: string; name: string; phrases: string[] | null; side: LiveMessage["side"]; kind: string | null; active: boolean; draft: boolean | null }>).map((t) => [String(t.id), t]));

  if (live) {
    return NextResponse.json({
      available: true,
      today,
      plays: shown.map((p) => ({
        id: p.id,
        name: p.name,
        why: p.why,
        // A message switched off since the launch isn't listened for, so the guide leaves it out rather than ask for it.
        messages: p.trackerIds
          .map((id) => byId.get(id))
          .filter((t): t is NonNullable<typeof t> => !!t && t.active && !t.draft)
          .map((t) => ({ id: t.id, name: t.name, kind: t.kind === "smart" ? "smart" : "keyword", phrases: t.kind === "smart" ? [] : t.phrases ?? [], side: t.side }) satisfies LiveMessage),
      })),
    });
  }

  return NextResponse.json({
    available: true,
    today,
    canManage: !!manager,
    maxMessages: MAX_PLAY_MESSAGES,
    plays: shown.map((p) => ({
      ...p,
      // A rep learns only that a play is for everyone or for them, never who else it names (cross-exam round 77).
      repIds: manager || p.repIds === null ? p.repIds : [ctx.userId],
      status: playStatus(p, today),
      messages: p.trackerIds.map((id) => {
        const t = byId.get(id);
        return { id, name: t?.name ?? "A message you can't see", live: !!t && t.active && !t.draft };
      }),
    })),
  });
}

const Body = z.object({
  name: z.string().max(200),
  why: z.string().max(2000).nullable().optional(),
  trackerIds: z.array(z.string().uuid()).max(20),
  repIds: z.array(z.string().uuid()).max(500).nullable(),
  startsOn: IsoDaySchema,
  endsOn: IsoDaySchema.nullable(),
  /** The page's key for this press: sent again when it couldn't tell whether the launch landed (0619 sales_plays_once). */
  clientKey: z.string().uuid(),
});

export async function POST(req: NextRequest) {
  const manager = await salesCoachManagerOrRefusal(req, "Only a manager can launch a play.");
  if (manager instanceof NextResponse) return manager;
  // Per manager, after sign-in: a per-caller bucket named without the user is one bucket for everyone (supervisor round 74).
  const limited = rateLimit(req, { id: `remote-plays-write:${manager.userId}`, windowMs: 60_000, max: 20, perCaller: true });
  if (limited) return limited;
  const body = await readBody(req, Body);
  if (body instanceof NextResponse) return body;
  const why = body.why?.trim() ? body.why.trim() : null;
  if (why && why.length > 500) return NextResponse.json({ error: "Keep the reason to 500 characters." }, { status: 400 });
  const problem = playProblem({ name: body.name, trackerIds: body.trackerIds, repIds: body.repIds, startsOn: body.startsOn, endsOn: body.endsOn });
  if (problem) return NextResponse.json({ error: problem }, { status: 400 });

  const db = callerScopedDb(req) ?? (await createClient());
  const { data, error } = await db
    .from("sales_plays")
    .insert({ company_id: manager.companyId, name: body.name.trim(), why, tracker_ids: body.trackerIds, rep_ids: body.repIds ? [...new Set(body.repIds)] : null, starts_on: body.startsOn, ends_on: body.endsOn, client_key: body.clientKey })
    .select("id")
    .single();
  if (error) {
    if (MISSING.has(String(error.code))) return NextResponse.json({ error: NOT_APPLIED }, { status: 503 });
    // The same press again (the page couldn't tell whether the first landed): that launch is the answer, not a copy.
    if (String(error.code) === "23505") {
      const { data: first, error: fErr } = await db.from("sales_plays").select("id").eq("company_id", manager.companyId).eq("client_key", body.clientKey).maybeSingle();
      if (!fErr && first) return NextResponse.json({ id: (first as { id: string }).id, already: true }, { status: 200 });
      console.error(`[plays] repeat launch read failed company=${manager.companyId}: ${fErr?.message ?? "no row"}`);
      return NextResponse.json({ error: "This play may already be launched. Look at the list before launching it again." }, { status: 409 });
    }
    // 0619's trigger names what's wrong (a message that isn't live, a rep outside the company): said plainly.
    if (String(error.code) === "23514") {
      const msg = /live tracker/.test(error.message)
        ? "One of the messages was switched off or is still a draft. Pick live messages."
        : /rep/.test(error.message)
          ? "One of the reps isn't in your company any more. Pick again."
          : "The play couldn't be launched as set. Check its messages, reps and days.";
      return NextResponse.json({ error: msg }, { status: 400 });
    }
    console.error(`[plays] launch failed company=${manager.companyId}: ${error.message}`);
    return NextResponse.json({ error: "Couldn't launch the play. Nothing was saved. Try again." }, { status: 500 });
  }
  return NextResponse.json({ id: (data as { id: string }).id }, { status: 201 });
}
