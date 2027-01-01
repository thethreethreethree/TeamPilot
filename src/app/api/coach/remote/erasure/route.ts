import { NextRequest, NextResponse } from "next/server";
import { topicMembersOnlyIn } from "@/lib/coach/remote/marketErasure";
import { createAdminClient } from "@/lib/supabase/admin";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { recordAudit } from "@/lib/audit/recordAudit";
import { removeRecordingAudio, removeSessionChunks } from "@/lib/coach/v5/removeRecordingAudio";
import { markAudioRemoved } from "@/lib/coach/v5/audioRemovedMark";
import {
  ERASURE_KINDS,
  ErasureInputError,
  identifierHash,
  maskedHint,
  normaliseIdentifier,
  unfinishedRequests,
  type ErasureKind,
  type ErasureRequestRow,
} from "@/lib/coach/remote/erasure";
import { readJsonObject } from "@/lib/api/readJsonObject";

/**
 * POST /api/coach/remote/erasure — erase one customer's data (RSS Phase 8, migration 0285; CLAUDE.md §3.1.1, AMD-014).
 * Company admins only.
 *   { action: "find", kind, value }              → the calls that customer is on, each with the matching line, to review;
 *                                                  and the reps' day plans that mention them (rep and day only — a plan is
 *                                                  the rep's own, 0303/A10, so its words are never shown; 0322).
 *                                                  And pipeline prospects whose name or organization mentions them
 *                                                  (0323; shown by name — the pipeline is the company's).
 *                                                  And contacts and accounts whose name (or a contact's title) mentions
 *                                                  them (0370).
 *   { action: "erase", kind, value, sessionIds, dayPlanIds?, prospectIds?, contactIds?, accountIds? } → erase the
 *                                                  confirmed calls; the identifier inside the confirmed day plans
 *                                                  (rss_erase_day_plans); the confirmed prospects' name and organization
 *                                                  (rss_erase_prospects); the confirmed contacts' and accounts' names
 *                                                  (rss_erase_contacts); Market topic-group members that appear only
 *                                                  on the erased calls (rss_erase_topic_members, 0385) — all before
 *                                                  rss_erase_sessions, which also renames the contacts on the erased
 *                                                  calls (0370).
 *
 * ERASE, IN ORDER, AND WHY:
 *   1. The search runs again here. Only calls it returns may be erased — a request can never reach a call that does
 *      not mention this customer, whatever ids the client sends.
 *   2. The request is recorded with a keyed hash and a masked hint only (the identifier is never stored).
 *   3. The audio FILES go first. Once rss_erase_sessions clears the pointer, a file that failed to delete could never
 *      be found again; so any storage failure, or a pointer we cannot read, stops here with the database untouched.
 *   4. rss_erase_sessions deletes the words and blanks the rest in one transaction, and records the completion.
 *   5. An audit row: who asked, the masked hint, how many calls.
 */
const NOT_APPLIED = "Erasure is waiting on database migrations 0284 and 0285.";
const MISSING = new Set(["PGRST205", "PGRST202", "42P01", "42883"]);

type Match = { session_id: string; started_at: string; agent_id: string; client_label: string | null; context: string; snippet: string | null };

/** How long after a call ends its finish step may still write its summary and brief (finalize maxDuration 300 s, plus a minute). */
const JUST_ENDED_MS = 6 * 60 * 1000;

export const maxDuration = 300;

/**
 * GET /api/coach/remote/erasure — erasure requests that did not finish (company admins only). A failed erase leaves
 * its request with no completion; this lists those (not the ones a later retry finished, not ones still running —
 * unfinishedRequests) so Settings → Protection can say "not finished: search again and erase". Hint, kind, who,
 * when — never the hash. Reads the newest 200 requests, which is far beyond any company's erasure volume.
 */
export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-erasure-list", windowMs: 60_000, max: 30 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  if (!ctx.isAdmin) return NextResponse.json({ error: "Only a company admin can see erasure requests." }, { status: 403 });

  const admin = createAdminClient();
  const { data: reqs, error: qErr } = await admin
    .from("erasure_requests")
    .select("id, match_hash, match_kind, match_hint, requested_by, created_at")
    .eq("company_id", ctx.companyId)
    .order("created_at", { ascending: false })
    .limit(200);
  if (qErr) {
    if (MISSING.has(String(qErr.code))) return NextResponse.json({ error: NOT_APPLIED }, { status: 503 });
    console.error(`[erasure] request list failed company=${ctx.companyId}: ${qErr.message}`);
    return NextResponse.json({ error: "Couldn't read erasure requests." }, { status: 500 });
  }
  const rows = (reqs ?? []) as ErasureRequestRow[];
  if (rows.length === 0) return NextResponse.json({ unfinished: [] });

  const { data: done, error: cErr } = await admin
    .from("erasure_completions")
    .select("request_id")
    .eq("company_id", ctx.companyId)
    .in("request_id", rows.map((r) => r.id));
  if (cErr) {
    // A failed read is not "none finished" — that would flag every erasure as failed (the confident-zero shape).
    console.error(`[erasure] completion list failed company=${ctx.companyId}: ${cErr.message}`);
    return NextResponse.json({ error: "Couldn't read erasure requests." }, { status: 500 });
  }
  const completed = new Set(((done ?? []) as Array<{ request_id: string }>).map((d) => String(d.request_id)));
  const unfinished = unfinishedRequests(rows, completed, Date.now());

  const askerIds = [...new Set(unfinished.map((u) => u.requestedBy))];
  const { data: people } = askerIds.length
    ? await admin.from("profiles").select("id, full_name").eq("company_id", ctx.companyId).in("id", askerIds)
    : { data: [] };
  const names = new Map(((people ?? []) as Array<{ id: string; full_name: string | null }>).map((p) => [String(p.id), p.full_name]));
  return NextResponse.json({
    unfinished: unfinished.map((u) => ({ id: u.id, kind: u.kind, hint: u.hint, createdAt: u.createdAt, requestedBy: names.get(u.requestedBy) ?? null })),
  });
}

export async function POST(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-erasure", windowMs: 60_000, max: 10 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  if (!ctx.isAdmin) return NextResponse.json({ error: "Only a company admin can erase a customer's data." }, { status: 403 });

  let b: { action?: unknown; kind?: unknown; value?: unknown; sessionIds?: unknown };
  try {
    b = await readJsonObject(req);
  } catch {
    return NextResponse.json({ error: "Expected a JSON body." }, { status: 400 });
  }
  const kind = (ERASURE_KINDS as readonly string[]).includes(String(b.kind)) ? (b.kind as ErasureKind) : null;
  if (!kind) return NextResponse.json({ error: "Search by phone, email or client name." }, { status: 400 });
  let normalised: string;
  try {
    normalised = normaliseIdentifier(kind, String(b.value ?? ""));
  } catch (e) {
    if (e instanceof ErasureInputError) return NextResponse.json({ error: e.message }, { status: 400 });
    throw e;
  }

  const admin = createAdminClient();
  const { data: found, error: fErr } = await admin.rpc("rss_erasure_matches", { p_company: ctx.companyId, p_kind: kind, p_value: normalised });
  if (fErr) {
    if (MISSING.has(String(fErr.code))) return NextResponse.json({ error: NOT_APPLIED }, { status: 503 });
    console.error(`[erasure] search failed company=${ctx.companyId}: ${fErr.message}`);
    return NextResponse.json({ error: "The search failed. Nothing was erased." }, { status: 500 });
  }
  const matches = (found ?? []) as Match[];
  // Day plans that mention the customer (0322). Before the migration: none, as before.
  const { data: planFound, error: pErr } = await admin.rpc("rss_erasure_day_plan_matches", { p_company: ctx.companyId, p_kind: kind, p_value: normalised });
  if (pErr && !MISSING.has(String(pErr.code))) {
    console.error(`[erasure] day-plan search failed company=${ctx.companyId}: ${pErr.message}`);
    return NextResponse.json({ error: "The search failed. Nothing was erased." }, { status: 500 });
  }
  const planMatches = ((pErr ? [] : planFound) ?? []) as Array<{ plan_id: number | string; rep_id: string; day: string }>;
  // Pipeline prospects whose name or organization mentions the customer (0323). Before the migration: none.
  const { data: prospectFound, error: prErr } = await admin.rpc("rss_erasure_prospect_matches", { p_company: ctx.companyId, p_kind: kind, p_value: normalised });
  if (prErr && !MISSING.has(String(prErr.code))) {
    console.error(`[erasure] prospect search failed company=${ctx.companyId}: ${prErr.message}`);
    return NextResponse.json({ error: "The search failed. Nothing was erased." }, { status: 500 });
  }
  const prospectMatches = ((prErr ? [] : prospectFound) ?? []) as Array<{ prospect_id: string; rep_id: string; name: string | null; organization: string | null }>;
  // Contacts and accounts that mention the customer (0370). Before the migration: none.
  const { data: peopleFound, error: ctErr } = await admin.rpc("rss_erasure_contact_matches", { p_company: ctx.companyId, p_kind: kind, p_value: normalised });
  if (ctErr && !MISSING.has(String(ctErr.code))) {
    console.error(`[erasure] contact search failed company=${ctx.companyId}: ${ctErr.message}`);
    return NextResponse.json({ error: "The search failed. Nothing was erased." }, { status: 500 });
  }
  const peopleMatches = ((ctErr ? [] : peopleFound) ?? []) as Array<{ entity: "contact" | "account"; id: string; name: string | null; detail: string | null }>;
  // Deal and account briefs whose AI text names the customer (0456). Not picked one by one: a brief is derived text,
  // so every one that names them goes, and the find step lists them first. Before the migration: none.
  const { data: briefFound, error: bfErr } = await admin.rpc("rss_erasure_brief_matches", { p_company: ctx.companyId, p_kind: kind, p_value: normalised });
  if (bfErr && !MISSING.has(String(bfErr.code))) {
    console.error(`[erasure] brief search failed company=${ctx.companyId}: ${bfErr.message}`);
    return NextResponse.json({ error: "The search failed. Nothing was erased." }, { status: 500 });
  }
  const briefsMissing = Boolean(bfErr);
  const briefMatches = ((bfErr ? [] : briefFound) ?? []) as Array<{ entity: "deal" | "account" | "deal_note" | "contact_note" | "account_note" | "playbook_note" | "ai_field" | "engage_note" | "deal_todo" | "research_report" | "personal_field"; brief_id: number | string; subject_id: string; subject_name: string | null }>;

  if (b.action === "find") {
    const repIds = [...new Set([...matches.map((m) => String(m.agent_id)), ...planMatches.map((p) => String(p.rep_id)), ...prospectMatches.map((p) => String(p.rep_id))])];
    const { data: reps } = repIds.length
      ? await admin.from("profiles").select("id, full_name").eq("company_id", ctx.companyId).in("id", repIds)
      : { data: [] };
    const names = new Map(((reps ?? []) as Array<{ id: string; full_name: string | null }>).map((r) => [String(r.id), r.full_name]));
    return NextResponse.json({
      hint: maskedHint(kind, normalised),
      capped: matches.length >= 200,
      matches: matches.map((m) => ({
        sessionId: m.session_id,
        startedAt: m.started_at,
        repName: names.get(String(m.agent_id)) ?? null,
        clientLabel: m.client_label,
        channel: m.context,
        line: m.snippet,
      })),
      dayPlans: planMatches.map((p) => ({ id: Number(p.plan_id), repName: names.get(String(p.rep_id)) ?? null, day: p.day })),
      prospects: prospectMatches.map((p) => ({ id: String(p.prospect_id), repName: names.get(String(p.rep_id)) ?? null, name: p.name, organization: p.organization })),
      contacts: peopleMatches.filter((m) => m.entity === "contact").map((m) => ({ id: String(m.id), name: m.name, title: m.detail })),
      accounts: peopleMatches.filter((m) => m.entity === "account").map((m) => ({ id: String(m.id), name: m.name })),
      briefs: briefMatches.map((m) => ({ entity: m.entity, name: m.subject_name })),
    });
  }

  if (b.action !== "erase") return NextResponse.json({ error: "Unknown action." }, { status: 400 });
  const asked = Array.isArray(b.sessionIds) ? [...new Set(b.sessionIds.filter((x): x is string => typeof x === "string"))] : [];
  const askedPlans = Array.isArray((b as { dayPlanIds?: unknown }).dayPlanIds)
    ? [...new Set(((b as { dayPlanIds: unknown[] }).dayPlanIds).map(Number).filter((x) => Number.isSafeInteger(x) && x > 0))]
    : [];
  const askedProspects = Array.isArray((b as { prospectIds?: unknown }).prospectIds)
    ? [...new Set(((b as { prospectIds: unknown[] }).prospectIds).filter((x): x is string => typeof x === "string"))]
    : [];
  const pickIds = (k: string) => {
    const v = (b as Record<string, unknown>)[k];
    return Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string"))] : [];
  };
  const askedContacts = pickIds("contactIds");
  const askedAccounts = pickIds("accountIds");
  const allowedContacts = new Set(peopleMatches.filter((m) => m.entity === "contact").map((m) => String(m.id)));
  const allowedAccounts = new Set(peopleMatches.filter((m) => m.entity === "account").map((m) => String(m.id)));
  const askedPeople = askedContacts.length + askedAccounts.length;
  const allowed = new Set(matches.map((m) => String(m.session_id)));
  const allowedPlans = new Set(planMatches.map((p) => Number(p.plan_id)));
  const allowedProspects = new Set(prospectMatches.map((p) => String(p.prospect_id)));
  const nothingPicked = asked.length === 0 && askedPlans.length === 0 && askedProspects.length === 0 && askedPeople === 0;
  if (nothingPicked && briefMatches.length === 0) {
    return NextResponse.json({ error: "Pick at least one call, day plan, prospect, contact or account to erase." }, { status: 400 });
  }
  if (asked.some((id) => !allowed.has(id)) || askedPlans.some((id) => !allowedPlans.has(id)) || askedProspects.some((id) => !allowedProspects.has(id))
      || askedContacts.some((id) => !allowedContacts.has(id)) || askedAccounts.some((id) => !allowedAccounts.has(id))) {
    return NextResponse.json({ error: "Some of those don't mention this customer. Search again and pick from the results." }, { status: 400 });
  }
  // A call still going on keeps recording, transcribing and uploading after it is erased, so its customer's words would
  // be stored again (supervisor round 67). A call that ended moments ago is still having its summary, brief and notes
  // written by the finish step (up to its 300 s budget), which would write them back after the erasure and queue them
  // for a CRM (supervisor round 68). Both are refused, nothing erased, and the calls are named so they can be unticked.
  const settledBefore = new Date(Date.now() - JUST_ENDED_MS).toISOString();
  const liveIds: string[] = [];
  const justEndedIds: string[] = [];
  for (let i = 0; i < asked.length; i += 150) {
    const chunk = asked.slice(i, i + 150);
    const { data: rows, error: lErr } = await admin
      .from("coaching_sessions")
      .select("id, status")
      .eq("company_id", ctx.companyId)
      .in("id", chunk)
      .or(`status.eq.active,ended_at.gt.${settledBefore}`);
    if (lErr) {
      console.error(`[erasure] live-call check failed company=${ctx.companyId}: ${lErr.message}`);
      return NextResponse.json({ error: "Couldn't check whether these calls have ended. Nothing was erased." }, { status: 500 });
    }
    for (const r of (rows ?? []) as Array<{ id: string; status: string | null }>) (r.status === "active" ? liveIds : justEndedIds).push(String(r.id));
  }
  const live = liveIds.length;
  if (live > 0 || justEndedIds.length > 0) {
    const error =
      live > 0
        ? `${live === 1 ? "One of these calls is" : `${live} of these calls are`} still going on, marked below. Nothing was erased: untick ${live === 1 ? "it" : "them"}, or erase once ${live === 1 ? "it has" : "they have"} ended. A call left open is normally closed by itself up to about 7 hours after it started.`
        : `${justEndedIds.length === 1 ? "One of these calls" : `${justEndedIds.length} of these calls`} ended less than 6 minutes ago, marked below, and ${justEndedIds.length === 1 ? "its" : "their"} summary may still be being written. Nothing was erased: erase again in a few minutes.`;
    return NextResponse.json({ error, liveCalls: live, liveCallIds: liveIds, justEndedIds }, { status: 409 });
  }

  let hash: string;
  try {
    hash = identifierHash(kind, normalised);
  } catch (e) {
    console.error("[erasure] cannot hash:", e);
    return NextResponse.json({ error: "Erasure isn't configured on this server. Nothing was erased." }, { status: 503 });
  }
  const hint = maskedHint(kind, normalised);
  const { data: request, error: rErr } = await admin
    .from("erasure_requests")
    .insert({ company_id: ctx.companyId, requested_by: ctx.userId, match_kind: kind, match_hash: hash, match_hint: hint })
    .select("id")
    .maybeSingle();
  if (rErr || !request) {
    if (rErr && MISSING.has(String(rErr.code))) return NextResponse.json({ error: NOT_APPLIED }, { status: 503 });
    console.error(`[erasure] request insert failed company=${ctx.companyId}: ${rErr?.message}`);
    return NextResponse.json({ error: "Couldn't record the request. Nothing was erased." }, { status: 500 });
  }

  // Every asked call is marked first (cross-exam round 66, 0610): a recorder chunk still being retried is then refused
  // by the chunk route, so no piece of the erased audio lands after it is removed. Nothing is removed before this.
  for (const id of asked) {
    const mark = await markAudioRemoved(admin, ctx.companyId, id);
    if (!mark.ok) {
      console.error(`[erasure] audio not marked removed session=${id} request=${request.id}: ${mark.message}`);
      return NextResponse.json({ error: "Couldn't prepare the calls' recordings for removal. Nothing was erased." }, { status: 500 });
    }
  }
  // Audio files first (see the header, step 3).
  const { data: withAudio, error: aErr } = await admin
    .from("coaching_sessions")
    .select("id, company_id, audio_asset_url")
    .eq("company_id", ctx.companyId)
    .in("id", asked)
    .not("audio_asset_url", "is", null);
  if (aErr) {
    console.error(`[erasure] audio lookup failed request=${request.id}: ${aErr.message}`);
    return NextResponse.json({ error: "Couldn't read the calls' recordings. Nothing was erased." }, { status: 500 });
  }
  let audioRemoved = 0;
  for (const s of (withAudio ?? []) as Array<{ id: string; company_id: string; audio_asset_url: string }>) {
    const r = await removeRecordingAudio(admin.storage, { audioAssetUrl: s.audio_asset_url, companyId: s.company_id, sessionId: s.id });
    if (!r.ok) {
      console.error(`[erasure] audio not removed session=${s.id} request=${request.id}: ${r.reason}`);
      return NextResponse.json(
        {
          error:
            r.reason === "malformed-pointer"
              ? "One call's recording is stored in a way this tool can't remove safely, so nothing was erased. Contact support."
              : "A recording couldn't be removed, so nothing else was erased. Try again.",
          audioRemovedBeforeStop: audioRemoved,
        },
        { status: r.reason === "malformed-pointer" ? 409 : 500 },
      );
    }
    audioRemoved += 1;
  }
  // Every asked call's own audio folder too — live chunks and the canonical stitched file — and strictly. A call that
  // never got a recording pointer (chunks never stitched) was skipped above, and removeRecordingAudio's chunk cleanup is
  // best-effort; neither is acceptable for an erasure (2026-11-23).
  for (const id of asked) {
    const c = await removeSessionChunks(admin.storage, { companyId: ctx.companyId, sessionId: id });
    if (!c.ok) {
      console.error(`[erasure] audio chunks not removed session=${id} request=${request.id}: ${c.message}`);
      return NextResponse.json(
        { error: "A recording couldn't be removed, so nothing else was erased. Try again.", audioRemovedBeforeStop: audioRemoved },
        { status: 500 },
      );
    }
  }

  // Briefs that name the customer (0456), before any step that can record the completion. When nothing else was
  // picked, this records it. Safe to repeat: a brief already deleted is simply not found again.
  let briefsErased = 0;
  if (!briefsMissing) {
    const { data: n, error: bE } = await admin.rpc("rss_erase_brief_mentions", {
      p_company: ctx.companyId,
      p_request: request.id,
      p_kind: kind,
      p_value: normalised,
      p_by: ctx.userId,
      p_complete: nothingPicked,
    });
    if (bE) {
      console.error(`[erasure] brief erasure failed request=${request.id}: ${bE.message}`);
      return NextResponse.json({ error: "The briefs naming this customer couldn't be erased. Try again: it is safe to repeat.", audioRemoved }, { status: 500 });
    }
    briefsErased = Number(n) || 0;
  }
  if (nothingPicked) {
    await recordAudit(admin, {
      companyId: ctx.companyId,
      actorId: ctx.userId,
      action: "erasure.request",
      objectType: "erasure_request",
      objectId: String(request.id),
      meta: { hint, kind, sessions: 0, plansErased: 0, prospectsErased: 0, peopleErased: 0, briefsErased },
    });
    return NextResponse.json({ erased: 0, plansErased: 0, prospectsErased: 0, peopleErased: 0, briefsErased, audioRemoved, hint });
  }

  // Day plans (0322): the identifier inside each confirmed plan. With no calls, this records the completion itself.
  let plansErased = 0;
  if (askedPlans.length) {
    const { data: n, error: dErr } = await admin.rpc("rss_erase_day_plans", {
      p_company: ctx.companyId,
      p_request: request.id,
      p_plans: askedPlans,
      p_kind: kind,
      p_value: normalised,
      p_by: ctx.userId,
      p_complete: asked.length === 0 && askedProspects.length === 0 && askedPeople === 0,
    });
    if (dErr) {
      console.error(`[erasure] day-plan erasure failed request=${request.id}: ${dErr.message}`);
      return NextResponse.json({ error: "The day plans couldn't be erased. Try again: it is safe to repeat.", audioRemoved }, { status: 500 });
    }
    plansErased = Number(n) || 0;
  }
  // Prospects (0323): their name and organization. Completes the request when there are no calls.
  let prospectsErased = 0;
  if (askedProspects.length) {
    const { data: n, error: prE } = await admin.rpc("rss_erase_prospects", {
      p_company: ctx.companyId,
      p_request: request.id,
      p_prospects: askedProspects,
      p_kind: kind,
      p_value: normalised,
      p_by: ctx.userId,
      p_complete: asked.length === 0 && askedPeople === 0,
    });
    if (prE) {
      console.error(`[erasure] prospect erasure failed request=${request.id}: ${prE.message}`);
      return NextResponse.json({ error: "The prospects couldn't be erased. Try again: it is safe to repeat.", audioRemoved, plansErased }, { status: 500 });
    }
    prospectsErased = Number(n) || 0;
  }
  // Contacts and accounts (0370): their name (and a contact's title). Completes the request when there are no calls.
  let peopleErased = 0;
  if (askedPeople) {
    const { data: n, error: ctE } = await admin.rpc("rss_erase_contacts", {
      p_company: ctx.companyId,
      p_request: request.id,
      p_contacts: askedContacts,
      p_accounts: askedAccounts,
      p_kind: kind,
      p_value: normalised,
      p_by: ctx.userId,
      p_complete: asked.length === 0,
    });
    if (ctE) {
      console.error(`[erasure] contact erasure failed request=${request.id}: ${ctE.message}`);
      return NextResponse.json({ error: "The contacts couldn't be erased. Try again: it is safe to repeat.", audioRemoved, plansErased, prospectsErased }, { status: 500 });
    }
    peopleErased = Number(n) || 0;
  }
  if (asked.length === 0) {
    await recordAudit(admin, {
      companyId: ctx.companyId,
      actorId: ctx.userId,
      action: "erasure.request",
      objectType: "erasure_request",
      objectId: String(request.id),
      meta: { hint, kind, sessions: 0, plansErased, prospectsErased, peopleErased, briefsErased },
    });
    return NextResponse.json({ erased: 0, plansErased, prospectsErased, peopleErased, briefsErased, audioRemoved, hint });
  }

  // Market topic groups (0385): a member that appears only on the calls being erased is blanked, decided before
  // rss_erase_sessions deletes those calls' events (marketErasure.ts, Market's own topic matcher).
  const topics = await topicMembersOnlyIn(admin, ctx.companyId, asked);
  if (topics === null) {
    return NextResponse.json({ error: "The topic groups couldn't be checked, so the calls weren't erased yet. Try again: it is safe to repeat.", audioRemoved, plansErased, prospectsErased, peopleErased }, { status: 500 });
  }
  let topicMembersErased = 0;
  if (topics.members.length) {
    const { error: tE } = await admin.rpc("rss_erase_topic_members", { p_company: ctx.companyId, p_request: request.id, p_groups: topics.groups, p_members: topics.members });
    if (tE) {
      console.error(`[erasure] topic members failed request=${request.id}: ${tE.message}`);
      return NextResponse.json({ error: "The topic groups couldn't be erased. Try again: it is safe to repeat.", audioRemoved, plansErased, prospectsErased, peopleErased }, { status: 500 });
    }
    topicMembersErased = topics.members.length;
  }

  const { data: result, error: eErr } = await admin.rpc("rss_erase_sessions", {
    p_company: ctx.companyId,
    p_request: request.id,
    p_sessions: asked,
    p_by: ctx.userId,
  });
  if (eErr) {
    console.error(`[erasure] database erasure failed request=${request.id} (audio already removed: ${audioRemoved}): ${eErr.message}`);
    return NextResponse.json(
      { error: `The recordings were removed but the rest wasn't erased. Try again: it is safe to repeat.`, audioRemoved },
      { status: 500 },
    );
  }

  await recordAudit(admin, {
    companyId: ctx.companyId,
    actorId: ctx.userId,
    action: "erasure.request",
    objectType: "erasure_request",
    objectId: String(request.id),
    meta: { hint, kind, sessions: asked.length, plansErased, prospectsErased, peopleErased, briefsErased, topicMembersErased, audioRemoved, result },
  });
  return NextResponse.json({ erased: asked.length, plansErased, prospectsErased, peopleErased, briefsErased, topicMembersErased, audioRemoved, hint, result });
}
