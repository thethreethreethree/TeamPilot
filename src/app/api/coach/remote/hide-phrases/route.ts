import { after, NextRequest, NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { rateLimit } from "@/lib/api/rateLimit";
import { readBody } from "@/lib/api/validate";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { recordAudit } from "@/lib/audit/recordAudit";
import { fetchAllPagedResult } from "@/lib/supabase/paginate";
import { activeHidePhrases, hiddenCallsForCompany, sameHidePhrase, scanCallForHidePhrases } from "@/lib/coach/remote/hidePhrases";
import { normHidePhrase } from "@/lib/coach/remote/hidePhraseText";
import { claimOnce, releaseOnce, releaseStaleOnce, type OnceResult } from "@/lib/coach/remote/onceClaims";

/**
 * /api/coach/remote/hide-phrases — a company admin's phrases that hide calls (0337, F33.8). Admins only.
 *   GET    → the phrases (active ones), each with how many calls it currently hides, and the hidden calls themselves
 *            (any phrase, retired or not; label, date, rep name) so an admin can open and unhide one.
 *   POST   { phrase } → added; the company's phone/video calls from the last 90 days are checked for it in the
 *          background (that phrase only). Audited. An active phrase that matches the same calls answers 200 with its own
 *          row ({ existing: true }) and adds nothing.
 *   DELETE { phraseId } → retired: no new hides; calls it already hid stay hidden until an admin unhides them. Audited.
 * Service role, every statement pinned to the admin's company.
 */
export const maxDuration = 300;
const Post = z.object({ phrase: z.string().trim().min(3).max(120) });
const Del = z.object({ phraseId: z.string().uuid() });
const BACKFILL_DAYS = 90;
const SCAN_LANES = 5;
// A hold left by an add that died part-way is replaced after this long.
const STALE_HOLD_MS = 60_000;
const HELD_ELSEWHERE =
  "Another add of this phrase started less than a minute ago and may not have finished, so it was not added a second time. Check the list: if it is not there in a minute, add it again.";

async function adminCtx(req: NextRequest) {
  const ctx = await resolveApiAuth(req);
  if (!ctx) return { res: NextResponse.json({ error: "Not authenticated." }, { status: 401 }) } as const;
  if (!ctx.isAdmin) return { res: NextResponse.json({ error: "Only a company admin can manage hide phrases." }, { status: 403 }) } as const;
  return { ctx, admin: createAdminClient() } as const;
}

export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "hide-phrases-read", windowMs: 60_000, max: 60 });
  if (limited) return limited;
  const g = await adminCtx(req);
  if ("res" in g) return g.res;
  try {
    const phrases = await activeHidePhrases(g.admin, g.ctx.companyId);
    // Paged and chunked (review 2026-11-26): a phrase can hide thousands of calls.
    const hideRows: Array<{ id: string; phrase_id: string }> = [];
    if (phrases.length) {
      const { data, error } = await fetchAllPagedResult<{ id: string; phrase_id: string }>(
        (f, t) => g.admin.from("call_hides").select("id, phrase_id").eq("company_id", g.ctx.companyId).in("phrase_id", phrases.map((p) => p.id)).order("id", { ascending: true }).range(f, t),
        { label: "hide-phrase hides", maxRows: 200_000 },
      );
      if (error) throw new Error(error.message);
      hideRows.push(...(data ?? []));
    }
    const unhidden = new Set<string>();
    for (let i = 0; i < hideRows.length; i += 150) {
      const { data, error } = await fetchAllPagedResult<{ hide_id: string }>(
        (f, t) => g.admin.from("call_unhides").select("hide_id").eq("company_id", g.ctx.companyId).in("hide_id", hideRows.slice(i, i + 150).map((h) => h.id)).order("hide_id", { ascending: true }).range(f, t),
        { label: "hide-phrase unhides", maxRows: 200_000 },
      );
      if (error) throw new Error(error.message);
      for (const u of data ?? []) unhidden.add(String(u.hide_id));
    }
    const calls = await hiddenCallsForCompany(g.admin, g.ctx.companyId);
    const repIds = [...new Set(calls.map((c) => c.repId))];
    const { data: reps, error: pErr } = repIds.length
      ? await g.admin.from("profiles").select("id, full_name").eq("company_id", g.ctx.companyId).in("id", repIds)
      : { data: [], error: null };
    if (pErr) throw new Error(pErr.message);
    const name = new Map(((reps ?? []) as Array<{ id: string; full_name: string | null }>).map((r) => [String(r.id), r.full_name]));
    return NextResponse.json({
      phrases: phrases.map((p) => ({ ...p, hiding: hideRows.filter((h) => String(h.phrase_id) === p.id && !unhidden.has(String(h.id))).length })),
      hiddenCalls: calls.map((c) => ({ sessionId: c.sessionId, label: c.label, startedAt: c.startedAt, rep: name.get(c.repId) ?? null, phrases: c.phrases })),
    });
  } catch (e) {
    console.error(`[hide-phrases] read failed company=${g.ctx.companyId}: ${e instanceof Error ? e.message : String(e)}`);
    return NextResponse.json({ error: "Couldn't load hide phrases." }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const limited = rateLimit(req, { id: "hide-phrases-write", windowMs: 60_000, max: 20 });
  if (limited) return limited;
  const g = await adminCtx(req);
  if ("res" in g) return g.res;
  const body = await readBody(req, Post);
  if (body instanceof NextResponse) return body;
  // The table has no unique key on a phrase, so an add whose answer was lost and was pressed again made the phrase twice.
  // An active phrase that matches the same calls is answered with its own row, and nothing new is written (sweep
  // 2026-12-25). A failed read refuses in words, so the page knows nothing was added.
  // Two adds of one phrase at the same moment both found it missing: the check and the insert run under a once-claim on
  // (company, phrase), given back after (0593; sweep 2026-12-25). The key holds a hash of the phrase, never its words.
  const claim = {
    scope: "hide_phrase" as const,
    key: `${g.ctx.companyId}:${createHash("sha256").update(normHidePhrase(body.phrase)).digest("hex")}`,
    companyId: g.ctx.companyId,
  };
  let held: OnceResult;
  try {
    held = await claimOnce(g.admin, claim);
    if (held === "taken" && (await releaseStaleOnce(g.admin, claim, STALE_HOLD_MS))) held = await claimOnce(g.admin, claim);
  } catch (e) {
    console.error(`[hide-phrases] claim failed company=${g.ctx.companyId}: ${e instanceof Error ? e.message : String(e)}`);
    return NextResponse.json({ error: "Couldn't add the phrase. Try again in a moment." }, { status: 500 });
  }
  let row: { id: string };
  try {
    let active: Array<{ id: string; phrase: string }>;
    try {
      active = await activeHidePhrases(g.admin, g.ctx.companyId);
    } catch (e) {
      console.error(`[hide-phrases] duplicate check failed company=${g.ctx.companyId}: ${e instanceof Error ? e.message : String(e)}`);
      return NextResponse.json({ error: "Couldn't add the phrase. Try again in a moment." }, { status: 500 });
    }
    const existing = active.find((p) => sameHidePhrase(p.phrase, body.phrase));
    if (existing) return NextResponse.json({ ok: true, phraseId: existing.id, existing: true, checking: 0 });
    // Another add of this phrase holds the claim and has not written it yet: this one writes nothing.
    // That add may also have died part-way within the last minute (its claim is replaced only after STALE_HOLD_MS), so the
    // sentence does not say it is running now (review round 42).
    if (held === "taken") return NextResponse.json({ error: HELD_ELSEWHERE }, { status: 409 });
    const { data, error } = await g.admin.from("hide_phrases").insert({ company_id: g.ctx.companyId, phrase: body.phrase, created_by: g.ctx.userId }).select("id").maybeSingle();
    if (error || !data) {
      console.error(`[hide-phrases] insert failed company=${g.ctx.companyId}: ${error?.message ?? "no row"}`);
      return NextResponse.json({ error: "Couldn't add the phrase." }, { status: 500 });
    }
    row = data as { id: string };
  } finally {
    if (held === "won") await releaseOnce(g.admin, claim);
  }
  await recordAudit(g.admin, { companyId: g.ctx.companyId, actorId: g.ctx.userId, action: "call.hide_phrase_add", objectType: "company", objectId: g.ctx.companyId, meta: { phraseId: row.id, phrase: body.phrase } });
  // Recent calls are checked for this phrase only, after the response; new calls are checked as transcripts land.
  const since = new Date(Date.now() - BACKFILL_DAYS * 86_400_000).toISOString();
  const { data: recent, error: rErr } = await g.admin
    .from("coaching_sessions")
    .select("id")
    .eq("company_id", g.ctx.companyId)
    .in("context", ["phone", "video"])
    .gte("started_at", since)
    .order("started_at", { ascending: false })
    .limit(500);
  // A failed read is said so (checking: null), never reported as "no recent calls"; new calls are still checked.
  if (rErr) console.error(`[hide-phrases] recent-calls read failed company=${g.ctx.companyId}: ${rErr.message}`);
  const ids = rErr ? [] : ((recent ?? []) as Array<{ id: string }>).map((r) => String(r.id));
  const only = [{ id: String(row.id), phrase: body.phrase }];
  // SCAN_LANES at a time (review 2026-12-20: one by one, 500 transcripts could outrun maxDuration and the rest went
  // unchecked without a word); a scan that fails is counted in the log, so a call left unhidden is visible there.
  after(async () => {
    let next = 0;
    let failed = 0;
    await Promise.all(Array.from({ length: Math.min(SCAN_LANES, ids.length) }, async () => {
      while (next < ids.length) {
        const id = ids[next++];
        if (id && (await scanCallForHidePhrases(g.admin, id, only)) === null) failed++;
      }
    }));
    if (failed) console.error(`[hide-phrases] backfill: ${failed} of ${ids.length} recent calls couldn't be checked company=${g.ctx.companyId} phrase=${row.id}`);
  });
  return NextResponse.json({ ok: true, phraseId: row.id, checking: rErr ? null : ids.length }, { status: 201 });
}

export async function DELETE(req: NextRequest) {
  const limited = rateLimit(req, { id: "hide-phrases-write", windowMs: 60_000, max: 20 });
  if (limited) return limited;
  const g = await adminCtx(req);
  if ("res" in g) return g.res;
  const body = await readBody(req, Del);
  if (body instanceof NextResponse) return body;
  const { data: p, error: pReadErr } = await g.admin.from("hide_phrases").select("id").eq("id", body.phraseId).eq("company_id", g.ctx.companyId).maybeSingle();
  // A failed read is not a missing row (review 2026-12-14): it answered Not found.
  if (pReadErr) throw new Error(`[coach/remote/hide-phrases] read failed: ${pReadErr.message}`);
  if (!p) return NextResponse.json({ error: "Phrase not found." }, { status: 404 });
  const { error } = await g.admin.from("hide_phrase_retirements").insert({ phrase_id: body.phraseId, company_id: g.ctx.companyId, retired_by: g.ctx.userId });
  if (error && error.code !== "23505") {
    console.error(`[hide-phrases] retire failed phrase=${body.phraseId}: ${error.message}`);
    return NextResponse.json({ error: "Couldn't retire the phrase." }, { status: 500 });
  }
  // A repeat Retire (it was retired already) writes no second audit row (sweep 2026-12-25).
  if (error) return NextResponse.json({ ok: true, alreadyRetired: true });
  await recordAudit(g.admin, { companyId: g.ctx.companyId, actorId: g.ctx.userId, action: "call.hide_phrase_retire", objectType: "company", objectId: g.ctx.companyId, meta: { phraseId: body.phraseId } });
  return NextResponse.json({ ok: true });
}
