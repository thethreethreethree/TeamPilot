import { NextRequest, NextResponse, after } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { fetchAllPagedInResult, fetchAllPagedResult } from "@/lib/supabase/paginate";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { requireSalesCoachManager } from "@/lib/api/requireSalesCoachManager";
import { treeFilterRepsChecked } from "@/lib/api/treeAccess";
import { readJsonObject } from "@/lib/api/readJsonObject";
import { hiddenFrom } from "@/lib/coach/remote/hidePhrases";
import { activeTrimsBySession } from "@/lib/coach/remote/trimRead";
import { playableAsset } from "@/lib/coach/remote/trimmedAudio";
import { makeMissingClipCopies, makeMissingCopies } from "@/lib/coach/remote/trimmedAudioRender";
import { clipCopyPath } from "@/lib/coach/remote/trimmedAudioRules";
import { trimTouches, type TrimRow } from "@/lib/coach/remote/trim";
import { ASSETS_BUCKET, assetUrlToStoragePath, getAssetObjectInfo, signAssetUrls } from "@/lib/storage/assets";
import { elementLabel, isBonusId, momentWindow, rankMoments, topicFor } from "@/lib/coach/remote/momentSearch";

/**
 * POST /api/coach/remote/library/moments { question, rep? } — Library → "Find a moment" (founder's Coaching mode edits,
 * 2026-12-18): every recorded phone or video call is in the library; the answer is the part of the call where the skill
 * happens, best examples first.
 *
 * WHO HEARS WHAT (founder's picker, 2026-12-18, "Just that moment"): any teammate's scored call can match, but someone who
 * can't open that call (a peer) gets only the matched minute — its own cut copy, never the whole recording — and no
 * grade. The call's rep and the managers over them get the full recording, starting at the moment, and can open the
 * call. A call hidden from the viewer (hide-by-phrase 0337, private 0418) never matches.
 */
// The newest scored phone and video calls a search looks through. Bounded by CALLS, read first, so door-to-door pitches
// and other reps' calls can't fill the window and turn "Aaron's closing" into "no moment yet" (audit 2026-12-18).
const MAX_PITCHES = 300;
const MAX_RESULTS = 12;
const PER_CALL = 1;

type ElementRow = { pitch_id: string; element_id: string; grade: string; points: number | string; timestamp_s: number | null; evidence: string | null; created_at: string };
type PitchRow = { id: string; session_id: string; rep_id: string | null };
type SessionRow = { id: string; agent_id: string | null; context: string; status: string; client_label: string | null; started_at: string; audio_asset_url: string | null };

/** The company's active people, every page (one read stops at the database's 1,000-row cap). */
function readPeople(admin: ReturnType<typeof createAdminClient>, companyId: string) {
  return fetchAllPagedResult<{ id: string; full_name: string | null }>(
    (from, to) => admin.from("profiles").select("id, full_name").eq("company_id", companyId).eq("status", "active").order("full_name").order("id").range(from, to),
    { label: "library moments people" },
  );
}

/** GET — the names for "Who do you want to look up?": the company's active people (the Leaderboard already shows them). */
export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-library-moments-people", windowMs: 60_000, max: 60 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const { data, error } = await readPeople(createAdminClient(), ctx.companyId);
  if (error) return NextResponse.json({ error: "Couldn't load your team." }, { status: 500 });
  const people = ((data ?? []) as Array<{ id: string; full_name: string | null }>)
    .filter((p) => !!p.full_name)
    .map((p) => ({ id: String(p.id), name: String(p.full_name), me: String(p.id) === ctx.userId }));
  return NextResponse.json({ people });
}

export async function POST(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-library-moments", windowMs: 60_000, max: 30 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const body = (await readJsonObject(req).catch(() => null)) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ error: "Send a question." }, { status: 400 });
  const question = typeof body.question === "string" ? body.question.trim().slice(0, 300) : "";
  const rep = typeof body.rep === "string" && body.rep !== "everyone" ? body.rep : null;
  if (question.length < 2) return NextResponse.json({ error: "Say what you want to look up." }, { status: 400 });

  const admin = createAdminClient();
  const { data: people, error: pErr } = await readPeople(admin, ctx.companyId);
  if (pErr) return NextResponse.json({ error: "Couldn't search right now. Try again." }, { status: 500 });
  const nameById = new Map(((people ?? []) as Array<{ id: string; full_name: string | null }>).map((p) => [String(p.id), p.full_name ?? null]));
  if (rep && !nameById.has(rep)) return NextResponse.json({ error: "That person isn't on your team." }, { status: 400 });

  const topic = topicFor(question, [...nameById.values()].filter((n): n is string => !!n));
  // No scorecard skill in the question: said plainly, with the words that do work and where exact words are found.
  if (!topic) return NextResponse.json({ topic: null, moments: [] });

  // The calls first: the newest scored phone and video calls (one person's, when asked), whatever else the company records.
  let pq = admin
    .from("pitch_scores")
    .select("id, session_id, rep_id, coaching_sessions!inner(context)")
    .eq("company_id", ctx.companyId)
    .not("session_id", "is", null)
    .in("coaching_sessions.context", ["phone", "video"]);
  if (rep) pq = pq.eq("rep_id", rep);
  const { data: pitchData, error: pitchErr } = await pq.order("recorded_at", { ascending: false }).limit(MAX_PITCHES);
  if (pitchErr) return NextResponse.json({ error: "Couldn't search right now. Try again." }, { status: 500 });
  const pitches: PitchRow[] = ((pitchData ?? []) as PitchRow[]).map((p) => ({ id: String(p.id), session_id: String(p.session_id), rep_id: p.rep_id ?? null }));
  const pitchIds = pitches.map((p) => p.id);

  // Then the moments on those calls. Scored elements live in pitch_score_elements; bonuses (a follow-up set, an
  // icebreaker) in pitch_score_events, where a detected bonus is a "hit". A topic is at most every item of both
  // scorecards (under 70 ids).
  const elementIds = topic.elementIds.filter((id) => !isBonusId(id));
  const bonusIds = topic.elementIds.filter(isBonusId);
  const none = Promise.resolve({ data: [] as never[], error: null });
  const [elRes, bonusRes] = await Promise.all([
    elementIds.length && pitchIds.length
      ? fetchAllPagedInResult<ElementRow & { id: number }>(
          pitchIds,
          (chunk, from, to) =>
            admin
              .from("pitch_score_elements")
              .select("id, pitch_id, element_id, grade, points, timestamp_s, evidence, created_at")
              .eq("company_id", ctx.companyId)
              .in("pitch_id", chunk)
              .in("element_id", elementIds)
              .in("grade", ["hit", "partial"])
              .not("timestamp_s", "is", null)
              .order("id")
              .range(from, to),
          { label: "library moment elements", chunkSize: 150 },
        )
      : none,
    bonusIds.length && pitchIds.length
      ? fetchAllPagedInResult<Omit<ElementRow, "element_id" | "grade"> & { id: number; item_id: string }>(
          pitchIds,
          (chunk, from, to) =>
            admin
              .from("pitch_score_events")
              .select("id, pitch_id, item_id, points, timestamp_s, evidence, created_at")
              .eq("company_id", ctx.companyId)
              .eq("type", "bonus")
              .in("pitch_id", chunk)
              .in("item_id", bonusIds)
              .not("timestamp_s", "is", null)
              .order("id")
              .range(from, to),
          { label: "library moment bonuses", chunkSize: 150 },
        )
      : none,
  ]);
  if (elRes.error || bonusRes.error) return NextResponse.json({ error: "Couldn't search right now. Try again." }, { status: 500 });
  const elements: ElementRow[] = [
    ...(elRes.data ?? []),
    ...(bonusRes.data ?? []).map(({ item_id, ...b }) => ({ ...b, element_id: item_id, grade: "hit" })),
  ];
  const pitchById = new Map(pitches.map((p) => [String(p.id), p]));
  // Only the calls that have a moment: their details, hidden check and audio are read, not all 300.
  const withMoment = new Set(elements.map((e) => String(e.pitch_id)));
  const sessionIds = [...new Set(pitches.filter((p) => withMoment.has(p.id)).map((p) => p.session_id))];
  const sessions: SessionRow[] = [];
  for (let i = 0; i < sessionIds.length; i += 150) {
    const chunk = sessionIds.slice(i, i + 150);
    const { data, error } = await admin
      .from("coaching_sessions")
      .select("id, agent_id, context, status, client_label, started_at, audio_asset_url")
      .eq("company_id", ctx.companyId)
      .in("id", chunk)
      .in("context", ["phone", "video"]);
    if (error) return NextResponse.json({ error: "Couldn't search right now. Try again." }, { status: 500 });
    sessions.push(...((data ?? []) as SessionRow[]));
  }
  const sessionById = new Map(sessions.filter((s) => s.status !== "active").map((s) => [String(s.id), s]));

  // A failed hidden check hides everything rather than showing a hidden call (the library's rule).
  const hidden = await hiddenFrom(admin, [...sessionById.keys()], ctx.userId).catch(() => null);
  if (hidden === null) return NextResponse.json({ error: "Couldn't search right now. Try again." }, { status: 500 });

  const candidates = rankMoments(
    elements.flatMap((e) => {
      const p = pitchById.get(String(e.pitch_id));
      const s = p ? sessionById.get(String(p.session_id)) : undefined;
      if (!p || !s || hidden.has(String(s.id)) || e.timestamp_s == null) return [];
      return [{ e, s, repId: String(p.rep_id ?? s.agent_id ?? ""), grade: e.grade, points: Number(e.points) || 0, at: e.created_at }];
    }),
  );
  const perCall = new Map<string, number>();
  const picked = candidates.filter((c) => {
    const n = perCall.get(String(c.s.id)) ?? 0;
    if (n >= PER_CALL) return false;
    perCall.set(String(c.s.id), n + 1);
    return true;
  }).slice(0, MAX_RESULTS);

  const isManager = (await requireSalesCoachManager(req)) !== null;
  const teamReps = isManager ? await treeFilterRepsChecked(req, [...new Set(picked.map((c) => c.repId))]) : [];
  if (teamReps === null) return NextResponse.json({ error: "Couldn't check your team right now. Try again." }, { status: 503 });
  const canOpen = (repId: string) => repId === ctx.userId || teamReps.includes(repId);
  const trimsBy = picked.length ? await activeTrimsBySession(admin, ctx.companyId, picked.map((c) => String(c.s.id))) : new Map();

  const toMake: Array<{ companyId: string; sessionId: string; sourcePath: string; range: { startMs: number; endMs: number } }> = [];
  // A call the viewer can open whose cut copy (a trim elsewhere in the call) isn't made yet (review 2026-12-20): it was
  // returned with no audio and no word why, and nothing made the copy. Now it reads "being cut" and the copy is queued,
  // as the Library list does.
  const toMakeWhole: Array<{ companyId: string; sessionId: string; sourcePath: string; active: TrimRow[] }> = [];
  const rows = await Promise.all(
    picked.map(async (c) => {
      const sessionId = String(c.s.id);
      const range = momentWindow(c.e.timestamp_s as number);
      const open = canOpen(c.repId);
      const trims = trimsBy.get(sessionId) ?? [];
      const trimmed = trimTouches(range, trims);
      let asset: string | null = null;
      let preparing = false;
      if (!trimmed) {
        if (open) {
          asset = await playableAsset({ companyId: ctx.companyId, sessionId, audioAssetUrl: c.s.audio_asset_url, active: trims });
          const sourcePath = asset ? null : assetUrlToStoragePath(c.s.audio_asset_url);
          if (sourcePath && trims.length) {
            preparing = true;
            if (!toMakeWhole.some((m) => m.sessionId === sessionId)) toMakeWhole.push({ companyId: ctx.companyId, sessionId, sourcePath, active: trims });
          }
        } else {
          const sourcePath = assetUrlToStoragePath(c.s.audio_asset_url);
          const path = clipCopyPath(ctx.companyId, sessionId, range);
          if (sourcePath) {
            if (await getAssetObjectInfo(path)) asset = `${ASSETS_BUCKET}/${path}`;
            else {
              preparing = true;
              toMake.push({ companyId: ctx.companyId, sessionId, sourcePath, range });
            }
          }
        }
      }
      return {
        sessionId,
        repName: nameById.get(c.repId) ?? null,
        callLabel: c.s.client_label,
        channel: c.s.context,
        callStartedAt: c.s.started_at,
        skill: elementLabel(c.e.element_id),
        evidence: c.e.evidence,
        // Managers over the rep, and the rep, see how it was graded; a peer hears the moment only.
        grade: open ? c.e.grade : null,
        startMs: range.startMs,
        endMs: range.endMs,
        canOpenCall: open,
        clipOnly: !open,
        preparing,
        trimmed,
        asset,
      };
    }),
  );
  // Cut copies not made yet: made after answering, a few per search (ffmpeg), so the next search plays them.
  if (toMakeWhole.length) after(() => makeMissingCopies(toMakeWhole));
  if (toMake.length) after(() => makeMissingClipCopies(toMake, 3));
  const paths = rows.map((r) => assetUrlToStoragePath(r.asset));
  const signed = await signAssetUrls(paths.filter((p): p is string => !!p), 3600);
  const moments = rows.map(({ asset, ...r }, i) => {
    const p = paths[i];
    return { ...r, audioUrl: p ? signed.get(p) ?? null : asset?.startsWith("https://") ? asset : null };
  });
  // windowed: the search read the newest MAX_PITCHES scored calls and there may be older ones (review 2026-12-20), so an
  // empty answer says "not among the newest", never "none at all".
  return NextResponse.json({ topic: topic.label, moments, windowed: pitches.length >= MAX_PITCHES ? MAX_PITCHES : null });
}
