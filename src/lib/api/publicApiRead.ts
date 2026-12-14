import "server-only";
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { hiddenInCompanyFrom } from "@/lib/coach/remote/hidePhrases";
import { isAdminRole } from "@/lib/roles";
import { fetchAllPagedResult, IN_CHUNK } from "@/lib/supabase/paginate";
import { teamCallStats, type StatRow } from "@/lib/coach/remote/teamStats";
import { rubricByVersion } from "@/lib/coach/pitchScore/rubricRegistry";
import { visiblePitchIds } from "@/lib/coach/pitchScore/scoreVisibility";
import { archivedFolderIds, underArchived } from "@/lib/coach/remote/library";
import { replayEnrolment, type Activity, type Step } from "@/lib/coach/remote/engage/flows";
import { authenticateApiKey, OUTSIDE_READER, paging, recordApiUsage } from "./publicApi";
import { feedbackTotals, loadCoachingEvents, type CoachingEvent } from "@/lib/coach/remote/feedback";

/**
 * The read endpoints of /api/v1 (Engage plan E3; Gong F31.1–F31.3; the audit log F31.5), one handler. Every statement pins the key's
 * company (the service role bypasses RLS, so this filter is the tenant boundary), lists are ordered by a unique key
 * last, and calls with an active hide are left out (OUTSIDE_READER). No transcripts leave through this API.
 */
/** The lists read newest-first by (created_at, id): the only ones a cursor pages. */
const CURSOR_RESOURCES: ReadonlySet<string> = new Set(["deals", "accounts", "contacts", "users"]);

export type Resource = "deals" | "accounts" | "contacts" | "calls" | "audit" | "users" | "stats" | "scores" | "todos" | "library" | "flows" | "coaching" | "activities";

/**
 * A keyset cursor for the newest-first lists (review 2026-12-14): page offsets over a list that grows while a tool reads
 * it repeat the last row of a page on the next one. `?cursor=` (the previous answer's `next`) reads the rows strictly
 * older than the last one returned, by (created_at, id) — both fixed when a row is made. `?page` still works.
 */
type Keyset = { at: string; id: string };
const KEY_ID = /^[0-9a-zA-Z-]{1,64}$/;
const KEY_AT = /^[0-9T:.+\-Z ]{10,40}$/;
function readCursor(url: URL): Keyset | null | "bad" {
  const raw = url.searchParams.get("cursor");
  if (!raw) return null;
  try {
    const [at, id] = JSON.parse(Buffer.from(raw, "base64url").toString("utf8")) as [unknown, unknown];
    if (typeof at !== "string" || Number.isNaN(Date.parse(at)) || !KEY_AT.test(at) || typeof id !== "string" || !KEY_ID.test(id)) return "bad";
    return { at, id };
  } catch {
    return "bad";
  }
}
const cursorOf = (row: { created_at?: unknown; id?: unknown } | undefined): string | null =>
  row && typeof row.created_at === "string" && row.id != null ? Buffer.from(JSON.stringify([row.created_at, String(row.id)])).toString("base64url") : null;
/** Newest-first by (created_at, id), from the cursor when there is one, else by page offset. */
type Orderable<Q> = { order: (c: string, o: { ascending: boolean }) => Q; or: (f: string) => Q; limit: (n: number) => Q; range: (a: number, b: number) => Q };
function newestFirst<Q extends Orderable<Q>>(q: Q, ks: Keyset | null, from: number, to: number, limit: number): Q {
  const ordered = q.order("created_at", { ascending: false }).order("id", { ascending: false });
  return ks ? ordered.or(`created_at.lt."${ks.at}",and(created_at.eq."${ks.at}",id.lt.${ks.id})`).limit(limit) : ordered.range(from, to);
}

export async function readResource(req: Request, resource: Resource): Promise<NextResponse> {
  const route = `/api/v1/${resource}`;
  const caller = await authenticateApiKey(req, "read", route);
  if (caller instanceof NextResponse) return caller;
  const url = new URL(req.url);
  const { from, to, limit, page } = paging(url);
  const admin = createAdminClient();
  const done = async (body: Record<string, unknown>, status = 200) => {
    await recordApiUsage(caller, route, status);
    return NextResponse.json(body, { status });
  };
  const ks = readCursor(url);
  if (ks === "bad") return done({ error: "That cursor isn't one this API gave out." }, 400);
  // Only the newest-first lists read a cursor (review 2026-12-14). Elsewhere it was accepted and ignored, so a tool that
  // passed one got the first page forever; it is refused instead, pointing at ?page=.
  if (ks && !CURSOR_RESOURCES.has(resource)) return done({ error: `${resource} pages with ?page=, not ?cursor=.` }, 400);
  const nextOf = (rows: Array<{ created_at?: unknown; id?: unknown }>) => (rows.length === limit ? cursorOf(rows.at(-1)) : null);
  if (resource === "deals") {
    const dq = admin
      .from("remote_prospects_current")
      .select("id, rep_id, name, status, stage_label, amount, close_date, next_call_date, last_call_at, last_reply_at, last_meeting_at, account_id, created_at")
      .eq("company_id", caller.companyId);
    const { data, error } = await newestFirst(dq, ks, from, to, limit);
    if (error) return done({ error: "Couldn't read deals." }, 500);
    return done({ data: (data ?? []).map((d) => ({ id: d.id, name: d.name, status: d.status, stage: d.stage_label, amount: d.amount, closeDate: d.close_date, nextCallDate: d.next_call_date, lastCallAt: d.last_call_at, lastReplyAt: d.last_reply_at, lastMeetingAt: d.last_meeting_at, accountId: d.account_id, repId: d.rep_id, createdAt: d.created_at })), page, limit, next: nextOf(data ?? []) });
  }
  if (resource === "accounts") {
    const { data, error } = await newestFirst(admin.from("accounts_current").select("id, name, created_at").eq("company_id", caller.companyId), ks, from, to, limit);
    if (error) return done({ error: "Couldn't read accounts." }, 500);
    return done({ data: (data ?? []).map((a) => ({ id: a.id, name: a.name, createdAt: a.created_at })), page, limit, next: nextOf(data ?? []) });
  }
  if (resource === "contacts") {
    const { data, error } = await newestFirst(admin.from("contacts_current").select("id, name, title, account_id, email, phone, created_at").eq("company_id", caller.companyId), ks, from, to, limit);
    if (error) return done({ error: "Couldn't read contacts." }, 500);
    return done({ data: (data ?? []).map((c) => ({ id: c.id, name: c.name, title: c.title, accountId: c.account_id, email: c.email, phone: c.phone, createdAt: c.created_at })), page, limit, next: nextOf(data ?? []) });
  }
  if (resource === "users") {
    // The company's people (Engage plan E7; Gong F31.2): who they are in EloState, not how to reach them (no email here).
    const { data, error } = await newestFirst(admin.from("profiles").select("id, full_name, role, sales_coach_role, status, manager_id, created_at").eq("company_id", caller.companyId), ks, from, to, limit);
    if (error) return done({ error: "Couldn't read people." }, 500);
    return done({ data: (data ?? []).map((u) => ({ id: u.id, name: u.full_name, role: u.role, salesCoachRole: u.sales_coach_role, status: u.status, managerId: u.manager_id, createdAt: u.created_at })), page, limit, next: nextOf(data ?? []) });
  }
  if (resource === "coaching") {
    // Coaching activity per manager (F31.3, 2026-12-06): over 7 / 30 / 90 days, the same D8 rule and the same function
    // as the app's coaching inbox (feedbackTotals) — a manager's numbers can't differ between the API and the screen.
    // Feedback is counted by when it was given, on phone and video calls from up to 180 days before the period (as the
    // inbox does); calls with an active hide are left out (OUTSIDE_READER). Counts only: no comment text leaves.
    const days = Number(url.searchParams.get("days") ?? 30);
    if (![7, 30, 90].includes(days)) return done({ error: "`days` is 7, 30 or 90." }, 400);
    const nowMs = Date.now();
    const sinceIso = new Date(nowMs - days * 86_400_000).toISOString();
    const callsSince = new Date(nowMs - (180 + days) * 86_400_000).toISOString();
    let hiddenC: Set<string>;
    try {
      hiddenC = await hiddenInCompanyFrom(admin, caller.companyId, OUTSIDE_READER);
    } catch {
      return done({ error: "Couldn't read coaching." }, 500);
    }
    const { data: calls, error: cErr } = await fetchAllPagedResult<{ id: string }>(
      (f, t) => admin.from("coaching_sessions").select("id").eq("company_id", caller.companyId).in("context", ["phone", "video"]).gte("started_at", callsSince).order("id", { ascending: true }).range(f, t),
      { label: "api coaching calls", maxRows: 50_000 },
    );
    if (cErr) return done({ error: "Couldn't read coaching." }, 500);
    const ids = (calls ?? []).map((c) => String(c.id)).filter((id) => !hiddenC.has(id));
    const events: CoachingEvent[] = [];
    try {
      for (let i = 0; i < ids.length; i += 150) events.push(...(await loadCoachingEvents(admin, caller.companyId, ids.slice(i, i + 150))));
    } catch {
      // A failed read is an error, never "no feedback given".
      return done({ error: "Couldn't read coaching." }, 500);
    }
    const t = feedbackTotals(events, sinceIso, new Date(nowMs).toISOString());
    const managers = [...new Set([...Object.keys(t.feedbackGiven), ...Object.keys(t.callsInPerson), ...Object.keys(t.callsScoreChanged)])].sort();
    return done({
      days,
      managers: managers.map((id) => ({
        managerId: id,
        feedbackGiven: t.feedbackGiven[id] ?? 0,
        callsWithFeedback: t.callsWithFeedback[id] ?? 0,
        callsWithComments: t.callsWithComments[id] ?? 0,
        callsScoreChanged: t.callsScoreChanged[id] ?? 0,
        callsInPerson: t.callsInPerson[id] ?? 0,
      })),
      note: "Counts only, by when feedback was given; phone and video calls; calls with an active hide are left out. A manager with no feedback in the period is not listed.",
    });
  }
  if (resource === "stats") {
    // Per rep and team: calls and the interaction stats over 7 / 30 / 90 days (Engage plan E7; Gong F31.2) — the same
    // averages as the app's Team stats (teamCallStats, one rule), phone and video calls only, a call with an active hide
    // left out (OUTSIDE_READER), as everywhere in this API.
    const days = Number(url.searchParams.get("days") ?? 30);
    if (![7, 30, 90].includes(days)) return done({ error: "`days` is 7, 30 or 90." }, 400);
    const since = new Date(Date.now() - days * 86_400_000).toISOString();
    let hiddenS: Set<string>;
    try {
      hiddenS = await hiddenInCompanyFrom(admin, caller.companyId, OUTSIDE_READER);
    } catch {
      return done({ error: "Couldn't read stats." }, 500);
    }
    type R = { id: number; session_id: string; rep_id: string; transcript_version: number; talk_ratio_time: number | null; longest_rep_monologue_ms: number | null; longest_customer_story_ms: number | null; interactivity: number | null; patience_ms: number | null; rep_questions_per_hour: number | null; rep_wpm: number | null };
    const { data, error } = await fetchAllPagedResult<R>(
      (f, t) =>
        admin
          .from("session_interaction_stats")
          .select("id, session_id, rep_id, transcript_version, talk_ratio_time, longest_rep_monologue_ms, longest_customer_story_ms, interactivity, patience_ms, rep_questions_per_hour, rep_wpm, coaching_sessions!inner(started_at, context)")
          .eq("company_id", caller.companyId)
          .gte("coaching_sessions.started_at", since)
          .in("coaching_sessions.context", ["phone", "video"])
          .order("id", { ascending: true })
          .range(f, t),
      { label: "api stats", maxRows: 50_000 },
    );
    if (error) return done({ error: "Couldn't read stats." }, 500);
    const { data: people, error: pErr } = await fetchAllPagedResult<{ id: string; full_name: string | null }>(
      (f, t) => admin.from("profiles").select("id, full_name").eq("company_id", caller.companyId).order("id", { ascending: true }).range(f, t),
      { label: "api stats names", maxRows: 20_000 },
    );
    if (pErr) return done({ error: "Couldn't read stats." }, 500);
    const names = new Map(((people ?? []) as Array<{ id: string; full_name: string | null }>).map((p) => [String(p.id), p.full_name ?? "Unnamed teammate"]));
    const num = (v: unknown) => (v == null ? null : Number(v));
    const rows: StatRow[] = (data ?? []).filter((r) => !hiddenS.has(String(r.session_id))).map((r) => ({
      sessionId: String(r.session_id), repId: String(r.rep_id), version: Number(r.transcript_version),
      talkRatioTime: num(r.talk_ratio_time), longestRepMonologueMs: num(r.longest_rep_monologue_ms), longestCustomerStoryMs: num(r.longest_customer_story_ms),
      interactivity: num(r.interactivity), patienceMs: num(r.patience_ms), repQuestionsPerHour: num(r.rep_questions_per_hour),
      repWpm: num(r.rep_wpm),
    }));
    const stats = teamCallStats(rows, names);
    return done({ days, reps: stats.reps, team: stats.team, note: "Phone and video calls; calls with an active hide are left out." });
  }
  if (resource === "scores") {
    // Call scores (Engage plan E13; Gong F15.19), newest first: the stored verdict (a manager's corrections are already
    // in it, 0255) and each item's grade and points. Never the transcript, the audio, the evidence quotes or the
    // not-counting reason (free text that can quote the call); a score on a call with an active hide is left out.
    let hiddenS: Set<string>;
    try {
      hiddenS = await hiddenInCompanyFrom(admin, caller.companyId, OUTSIDE_READER);
    } catch {
      return done({ error: "Couldn't read scores." }, 500);
    }
    const { data, error } = await admin
      .from("pitch_scores")
      .select("id, session_id, rep_id, recorded_at, outcome, base, bonus, violations, total, band, qualifying, rubric_version, section_points, created_at")
      .eq("company_id", caller.companyId)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(from, to);
    if (error) return done({ error: "Couldn't read scores." }, 500);
    const unhidden = (data ?? []).filter((p) => !(p.session_id && hiddenS.has(String(p.session_id))));
    // Each scorecard's visibility setting holds here too (review 2026-12-14): the key reads as the person who made it,
    // and the database decides which scores that person may see (rss_visible_pitch_ids, §2.2) — a key outlives a role
    // change, so a maker no longer allowed "Company admins only" scores stops receiving them.
    let visible: Set<string>;
    try {
      visible = await visiblePitchIds(admin, caller.createdBy, unhidden.map((p) => String(p.id)));
    } catch {
      return done({ error: "Couldn't read scores." }, 500);
    }
    const shown = unhidden.filter((p) => visible.has(String(p.id)));
    const ids = shown.map((p) => String(p.id));
    // Paged to the end (a page of scores can carry more item rows than one read returns, max_rows=1000).
    const { data: els, error: eErr } = ids.length
      ? await fetchAllPagedResult<{ id: string; pitch_id: string; element_id: string; grade: string; points: number | string }>(
          (f, t) => admin.from("pitch_score_elements").select("id, pitch_id, element_id, grade, points").eq("company_id", caller.companyId).in("pitch_id", ids).order("id", { ascending: true }).range(f, t),
          { label: "api score items", maxRows: 20_000 },
        )
      : { data: [], error: null };
    if (eErr) return done({ error: "Couldn't read scores." }, 500);
    const byPitch = new Map<string, Array<{ element_id: string; grade: string; points: number | string }>>();
    for (const e of (els ?? []) as Array<{ pitch_id: string; element_id: string; grade: string; points: number | string }>) byPitch.set(String(e.pitch_id), [...(byPitch.get(String(e.pitch_id)) ?? []), e]);
    const num = (v: unknown) => (v == null ? null : Number(v));
    return done({
      data: shown.map((p) => {
        const rubric = rubricByVersion(p.rubric_version as string | null);
        const order = new Map([...rubric.elementsById.keys()].map((id, i) => [id, i]));
        return {
          id: p.id, callId: p.session_id, repId: p.rep_id, recordedAt: p.recorded_at, outcome: p.outcome,
          total: num(p.total), base: num(p.base), bonus: num(p.bonus), violations: num(p.violations), band: p.band, counts: p.qualifying,
          rubricVersion: p.rubric_version, sections: p.section_points ?? null, scoredAt: p.created_at,
          items: (byPitch.get(String(p.id)) ?? [])
            .sort((a, b) => (order.get(a.element_id) ?? 999) - (order.get(b.element_id) ?? 999))
            .map((e) => ({ id: e.element_id, label: rubric.elementsById.get(e.element_id)?.label ?? e.element_id, grade: e.grade, points: num(e.points) })),
        };
      }),
      page,
      limit,
      // A page can hold fewer than `limit` once hidden ones are left out (review 2026-11-28): `more` says whether to read on.
      more: (data ?? []).length === limit,
      note: "Scores on calls with an active hide, and scores the key maker may not see under the scorecard visibility setting, are left out; evidence quotes are not sent. A page may hold fewer than `limit` rows: read on while `more` is true.",
    });
  }
  if (resource === "activities") {
    // 0438 (Engage E28; Gong F4.7): emails, messages and meetings logged on deals — facts only, newest logged first.
    const { data, error } = await admin.from("deal_activities").select("id, prospect_id, kind, occurred_at, source, created_at").eq("company_id", caller.companyId).order("id", { ascending: false }).range(from, to);
    if (error) return done({ error: "Couldn't read activities." }, 500);
    const rows = (data ?? []) as Array<{ id: number; prospect_id: string; kind: string; occurred_at: string; source: string; created_at: string }>;
    return done({ data: rows.map((a) => ({ id: a.id, dealId: a.prospect_id, kind: a.kind, occurredAt: a.occurred_at, source: a.source, loggedAt: a.created_at })), page, limit });
  }
  if (resource === "todos") {
    // The to-dos on deals (Engage plan E16; Gong F31.3): a deal's link, then the task. Pages by link, newest first.
    const { data: links, error } = await admin.from("remote_prospect_tasks").select("id, prospect_id, task_id, created_at").eq("company_id", caller.companyId).order("id", { ascending: false }).range(from, to);
    if (error) return done({ error: "Couldn't read to-dos." }, 500);
    const rows = (links ?? []) as Array<{ id: number; prospect_id: string; task_id: string; created_at: string }>;
    const { data: tasks, error: tErr } = rows.length
      ? await admin.from("tasks").select("id, title, status, due_date, assignee_user_id, created_at").eq("company_id", caller.companyId).in("id", rows.map((r) => r.task_id)).is("deleted_at", null)
      : { data: [], error: null };
    if (tErr) return done({ error: "Couldn't read to-dos." }, 500);
    const byId = new Map(((tasks ?? []) as Array<{ id: string; title: string; status: string | null; due_date: string | null; assignee_user_id: string | null; created_at: string }>).map((t) => [String(t.id), t]));
    return done({
      data: rows.filter((r) => byId.has(String(r.task_id))).map((r) => {
        const t = byId.get(String(r.task_id))!;
        return { id: t.id, dealId: r.prospect_id, title: t.title, status: t.status, due: t.due_date, assigneeId: t.assignee_user_id, createdAt: t.created_at };
      }),
      page,
      limit,
      more: rows.length === limit,
      note: "Deleted to-dos are left out. A page may hold fewer than `limit` rows: read on while `more` is true.",
    });
  }
  if (resource === "library") {
    // The company library (Engage plan E16; Gong F31.3): company folders only — a person's own folders stay theirs
    // (F12.8) — with their calls, without the free-text note; archived folders, removed items and calls with an active
    // hide left out. Small enough to answer whole (folders capped, items paged to the end).
    let hiddenS: Set<string>;
    try {
      hiddenS = await hiddenInCompanyFrom(admin, caller.companyId, OUTSIDE_READER);
    } catch {
      return done({ error: "Couldn't read the library." }, 500);
    }
    const [folders, events, removals] = await Promise.all([
      // 0360: a folder's parent is its CURRENT one (library_folders_current), as the app reads it (review 2026-11-28).
      fetchAllPagedResult<{ id: string; name: string; current_parent_id: string | null; created_at: string }>((f, t) => admin.from("library_folders_current").select("id, name, current_parent_id, created_at").eq("company_id", caller.companyId).eq("is_company", true).order("id").range(f, t), { label: "api library folders", maxRows: 5000 }),
      fetchAllPagedResult<{ id: number; folder_id: string; kind: string }>((f, t) => admin.from("library_folder_events").select("id, folder_id, kind").eq("company_id", caller.companyId).in("kind", ["archive", "restore"]).order("id").range(f, t), { label: "api library folder events", maxRows: 20_000 }),
      fetchAllPagedResult<{ id: number; item_id: string }>((f, t) => admin.from("library_item_removals").select("id, item_id").eq("company_id", caller.companyId).order("id").range(f, t), { label: "api library removals", maxRows: 50_000 }),
    ]);
    if (folders.error || events.error || removals.error) return done({ error: "Couldn't read the library." }, 500);
    // The app's own rules (library.ts): a folder is archived by its latest archive/restore (0346), and everything inside
    // an archived folder is hidden with it (0353) — review 2026-11-28.
    const nodes = (folders.data ?? []).map((f) => ({ id: String(f.id), name: f.name, parent_id: f.current_parent_id ?? null, created_at: f.created_at }));
    const archived = archivedFolderIds(events.data ?? []);
    const inside = underArchived(nodes, archived);
    const live = nodes.filter((f) => !archived.has(f.id) && !inside.has(f.id));
    const ids = live.map((f) => String(f.id));
    const removed = new Set((removals.data ?? []).map((r) => String(r.item_id)));
    // Folder ids go out in slices of IN_CHUNK: one .in() of every live folder outgrew the gateway URL limit (about 400
    // uuids) and turned the whole endpoint into a 500 for a company with many folders (review 2026-12-14).
    type ItemRow = { id: string; folder_id: string; session_id: string | null; snippet_id: string | null; rep_id: string | null; created_at: string };
    const items: { data: ItemRow[]; error: unknown } = { data: [], error: null };
    for (let i = 0; i < ids.length && !items.error; i += IN_CHUNK) {
      const slice = ids.slice(i, i + IN_CHUNK);
      const part = await fetchAllPagedResult<ItemRow>((f, t) => admin.from("library_items").select("id, folder_id, session_id, snippet_id, rep_id, created_at").eq("company_id", caller.companyId).in("folder_id", slice).order("id").range(f, t), { label: "api library items", maxRows: 50_000 });
      if (part.error) items.error = part.error;
      else items.data.push(...(part.data ?? []));
    }
    if (items.error) return done({ error: "Couldn't read the library." }, 500);
    items.data.sort((a, b) => (String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0));
    const byFolder = new Map<string, Array<{ id: string; callId: string | null; snippetId: string | null; repId: string | null; addedAt: string }>>();
    for (const it of items.data ?? []) {
      if (removed.has(String(it.id)) || (it.session_id && hiddenS.has(String(it.session_id)))) continue;
      byFolder.set(String(it.folder_id), [...(byFolder.get(String(it.folder_id)) ?? []), { id: it.id, callId: it.session_id, snippetId: it.snippet_id ?? null, repId: it.rep_id, addedAt: it.created_at }]);
    }
    return done({
      data: live.map((f) => ({ id: f.id, name: f.name, parentId: f.parent_id, createdAt: f.created_at, items: byFolder.get(f.id) ?? [] })),
      note: "Company folders only; archived folders, removed items and calls with an active hide are left out.",
    });
  }
  if (resource === "flows") {
    // Company flows and every enrolment (Engage plan E16; Gong F24.7). A person's own flows are theirs; an enrolment
    // in one is listed with its flow id. Steps are the manager's text (subjects and bodies of email steps).
    const [flows, enrolments] = await Promise.all([
      // Every live company flow (review 2026-12-14): a 200 cap with no flag read as the whole list.
      fetchAllPagedResult<{ id: string; name: string; steps: unknown; owner_id: string; created_at: string }>((f, t) => admin.from("engage_flows").select("id, name, steps, owner_id, created_at").eq("company_id", caller.companyId).eq("is_company", true).is("retired_at", null).order("created_at", { ascending: false }).order("id", { ascending: false }).range(f, t), { label: "api flows", maxRows: 5000 }),
      admin.from("engage_enrolments").select("id, flow_id, prospect_id, contact_id, rep_id, created_at").eq("company_id", caller.companyId).order("created_at", { ascending: false }).order("id", { ascending: false }).range(from, to),
    ]);
    if (flows.error || enrolments.error) return done({ error: "Couldn't read flows." }, 500);
    // Each enrolment's state, step and next due time (E16 residual R2): the app's own replay (replayEnrolment) over its
    // activities and its flow's steps — any flow, personal ones too, since only the state is said, not their text.
    const ens = (enrolments.data ?? []) as Array<{ id: string; flow_id: string; prospect_id: string; contact_id: string; rep_id: string; created_at: string }>;
    const flowIds = [...new Set(ens.map((e) => String(e.flow_id)))];
    const [stepsRead, actsRead] = ens.length
      ? await Promise.all([
          admin.from("engage_flows").select("id, steps").eq("company_id", caller.companyId).in("id", flowIds),
          fetchAllPagedResult<{ id: number; enrolment_id: string; step_index: number; action: string; created_at: string; snooze_until?: string | null }>(
            (f, t) => admin.from("engage_activities").select("id, enrolment_id, step_index, action, created_at, snooze_until").eq("company_id", caller.companyId).in("enrolment_id", ens.map((e) => e.id)).order("id").range(f, t),
            { label: "api enrolment activities", maxRows: 50_000 },
          ),
        ])
      : [{ data: [], error: null }, { data: [], error: null }];
    if (stepsRead.error || actsRead.error) return done({ error: "Couldn't read flows." }, 500);
    const stepsOf = new Map(((stepsRead.data ?? []) as Array<{ id: string; steps: Step[] }>).map((f) => [String(f.id), f.steps ?? []]));
    // Business days are the company's (review 2026-12-14), as on the Today screen. A failed read is refused, not read as
    // UTC: due dates in the wrong zone would read as real ones. A company with no zone set is UTC.
    const { data: co, error: coErr } = await admin.from("companies").select("timezone").eq("id", caller.companyId).maybeSingle();
    if (coErr) return done({ error: "Couldn't read flows." }, 500);
    const zone = (co as { timezone?: string | null } | null)?.timezone || "UTC";
    const actsOf = new Map<string, Activity[]>();
    for (const a of actsRead.data ?? []) actsOf.set(String(a.enrolment_id), [...(actsOf.get(String(a.enrolment_id)) ?? []), { stepIndex: a.step_index, action: a.action as Activity["action"], createdAt: a.created_at, snoozeUntil: a.snooze_until ?? null }]);
    return done({
      flows: (flows.data ?? []).map((f) => ({ id: f.id, name: f.name, steps: f.steps, ownerId: f.owner_id, createdAt: f.created_at })),
      enrolments: ens.map((e) => {
        const r = replayEnrolment(stepsOf.get(String(e.flow_id)) ?? [], e.created_at, actsOf.get(String(e.id)) ?? [], zone);
        return { id: e.id, flowId: e.flow_id, dealId: e.prospect_id, contactId: e.contact_id, repId: e.rep_id, createdAt: e.created_at, state: r.state, step: r.stepIndex, dueAt: r.dueAt };
      }),
      page,
      limit,
      more: (enrolments.data ?? []).length === limit,
    });
  }
  if (resource === "audit") {
    // The audit log (0284; Gong F31.5) is for company admins: the key's maker must still be one (a key outlives a role
    // change, so this is checked on every request, not only when the key was made).
    const { data: maker, error: mErr } = await admin.from("profiles").select("role, status").eq("company_id", caller.companyId).eq("id", caller.createdBy).maybeSingle();
    if (mErr) return done({ error: "Couldn't read the audit log." }, 500);
    if (!maker || maker.status === "removed" || !isAdminRole(maker.role as string | null)) {
      return done({ error: "The audit log is for company admins; the person who made this key isn't one now." }, 403);
    }
    // ?before=<id> pages by id (review 2026-11-27): the log grows while a tool reads it, and page offsets would repeat
    // rows. ?page still works for the first page.
    const before = Number(url.searchParams.get("before"));
    let q = admin.from("audit_log").select("id, actor_id, action, object_type, object_id, meta, created_at").eq("company_id", caller.companyId).order("id", { ascending: false });
    q = Number.isInteger(before) && before > 0 ? q.lt("id", before).limit(limit) : q.range(from, to);
    const { data, error } = await q;
    if (error) return done({ error: "Couldn't read the audit log." }, 500);
    // What leaves keeps this API's own rule (review 2026-11-27): a row about a call with an active hide is left out, and
    // free text or secrets in the details (a hide phrase, a grant's reason, a webhook URL, an erasure hint) are removed.
    let hidden: Set<string>;
    try {
      hidden = await hiddenInCompanyFrom(admin, caller.companyId, OUTSIDE_READER);
    } catch {
      return done({ error: "Couldn't read the audit log." }, 500);
    }
    // A score override names the pitch, not the call (review 2026-12-14): map this page's pitch ids to their call so an
    // override on a hidden call is left out too.
    const pitchIds = [...new Set((data ?? []).filter((r) => r.object_type === "pitch_score" && r.object_id).map((r) => String(r.object_id)))];
    const callOfPitch = new Map<string, string | null>();
    if (pitchIds.length) {
      const { data: pitches, error: pErr } = await admin.from("pitch_scores").select("id, session_id").eq("company_id", caller.companyId).in("id", pitchIds);
      if (pErr) return done({ error: "Couldn't read the audit log." }, 500);
      for (const p of pitches ?? []) callOfPitch.set(String(p.id), p.session_id ? String(p.session_id) : null);
    }
    const onHiddenCall = (r: { object_type: string | null; object_id: string | null }) => {
      if (r.object_type === "coaching_session") return hidden.has(String(r.object_id));
      if (r.object_type === "pitch_score") {
        const call = callOfPitch.get(String(r.object_id));
        return call ? hidden.has(call) : false;
      }
      return false;
    };
    const rows = (data ?? []).filter((r) => !onHiddenCall(r));
    const last = (data ?? []).at(-1);
    return done({
      data: rows.map((r) => ({ id: r.id, at: r.created_at, action: r.action, actorId: r.actor_id, objectType: r.object_type, objectId: r.object_id, meta: auditMetaForApi(r.meta) })),
      page,
      limit,
      next: (data ?? []).length === limit && last ? `?before=${last.id}&limit=${limit}` : null,
    });
  }
  let hidden: Set<string>;
  try {
    hidden = await hiddenInCompanyFrom(admin, caller.companyId, OUTSIDE_READER);
  } catch {
    return done({ error: "Couldn't read calls." }, 500);
  }
  // Filters (F31.1, 2026-12-06): ?since / ?until (ISO times, on the call's start; until is exclusive) and ?repId.
  const filters = callFilters(url);
  if ("error" in filters) return done({ error: filters.error }, 400);
  let list = admin
    .from("coaching_sessions")
    .select("id, agent_id, context, session_kind, started_at, ended_at, outcome")
    .eq("company_id", caller.companyId)
    .in("context", ["phone", "video"]);
  if (filters.since) list = list.gte("started_at", filters.since);
  if (filters.until) list = list.lt("started_at", filters.until);
  if (filters.repId) list = list.eq("agent_id", filters.repId);
  const { data, error } = await list.order("started_at", { ascending: false }).order("id", { ascending: false }).range(from, to);
  if (error) return done({ error: "Couldn't read calls." }, 500);
  return done({
    data: (data ?? []).filter((s) => !hidden.has(String(s.id))).map((s) => ({ id: s.id, repId: s.agent_id, channel: s.context, kind: s.session_kind, startedAt: s.started_at, endedAt: s.ended_at, outcome: s.outcome })),
    page,
    limit,
    more: (data ?? []).length === limit,
    note: "Calls with an active hide are left out. A page may hold fewer than `limit` rows: read on while `more` is true.",
  });
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The calls list's filters, validated (F31.1). A bad value is refused with its reason, never silently ignored. Pure. */
export function callFilters(url: URL): { since?: string; until?: string; repId?: string } | { error: string } {
  const out: { since?: string; until?: string; repId?: string } = {};
  for (const k of ["since", "until"] as const) {
    const v = url.searchParams.get(k);
    if (v === null) continue;
    const t = Date.parse(v);
    if (!Number.isFinite(t)) return { error: `${k} must be an ISO date or time, e.g. 2026-12-01 or 2026-12-01T09:00:00Z.` };
    out[k] = new Date(t).toISOString();
  }
  if (out.since && out.until && out.since >= out.until) return { error: "since must be before until." };
  const rep = url.searchParams.get("repId");
  if (rep !== null) {
    if (!UUID.test(rep)) return { error: "repId must be a user id (see /api/v1/users)." };
    out.repId = rep;
  }
  return out;
}

/**
 * GET /api/v1/calls/{id} (F31.1, 2026-12-06): one phone or video call — the list's fields plus its length, the deal it
 * is linked to, and its conversation numbers from the latest transcript version. Same gate and company pin as the
 * list; a call with an active hide, another company's call and an unknown id all answer 404 alike, so the answer never
 * says a hidden call exists. No transcript, audio, summary or quote leaves through this API.
 */
export async function readCall(req: Request, id: string): Promise<NextResponse> {
  const route = "/api/v1/calls/{id}";
  const caller = await authenticateApiKey(req, "read", route);
  if (caller instanceof NextResponse) return caller;
  const admin = createAdminClient();
  const done = async (body: Record<string, unknown>, status = 200) => {
    await recordApiUsage(caller, route, status);
    return NextResponse.json(body, { status });
  };
  const notFound = () => done({ error: "No such call." }, 404);
  if (!UUID.test(id)) return notFound();
  let hidden: Set<string>;
  try {
    hidden = await hiddenInCompanyFrom(admin, caller.companyId, OUTSIDE_READER);
  } catch {
    return done({ error: "Couldn't read the call." }, 500);
  }
  if (hidden.has(id)) return notFound();
  const { data: s, error } = await admin
    .from("coaching_sessions")
    .select("id, agent_id, context, session_kind, started_at, ended_at, outcome, audio_duration_seconds")
    .eq("company_id", caller.companyId)
    .eq("id", id)
    .in("context", ["phone", "video"])
    .maybeSingle();
  if (error) return done({ error: "Couldn't read the call." }, 500);
  if (!s) return notFound();
  const [link, stats] = await Promise.all([
    admin.from("remote_prospect_calls").select("prospect_id").eq("company_id", caller.companyId).eq("session_id", id).maybeSingle(),
    admin
      .from("session_interaction_stats")
      .select("transcript_version, talk_ratio_time, longest_rep_monologue_ms, longest_customer_story_ms, interactivity, patience_ms, rep_questions_per_hour")
      .eq("company_id", caller.companyId)
      .eq("session_id", id)
      .order("transcript_version", { ascending: false })
      .limit(1),
  ]);
  if (link.error || stats.error) return done({ error: "Couldn't read the call." }, 500);
  const st = (stats.data ?? [])[0] as Record<string, number | null> | undefined;
  return done({
    data: {
      id: s.id,
      repId: s.agent_id,
      channel: s.context,
      kind: s.session_kind,
      startedAt: s.started_at,
      endedAt: s.ended_at,
      outcome: s.outcome,
      audioSeconds: s.audio_duration_seconds ?? null,
      dealId: (link.data as { prospect_id?: string } | null)?.prospect_id ?? null,
      stats: st
        ? {
            transcriptVersion: st.transcript_version,
            repTalkShare: st.talk_ratio_time,
            longestRepMonologueMs: st.longest_rep_monologue_ms,
            longestCustomerStoryMs: st.longest_customer_story_ms,
            interactivity: st.interactivity,
            patienceMs: st.patience_ms,
            repQuestionsPerHour: st.rep_questions_per_hour,
          }
        : null,
    },
    note: "No transcript, audio, summary or quote is sent. stats is null until the call has been transcribed.",
  });
}

/** Audit details keys that hold free text or secrets: never sent through the API (the app's admin view keeps them). */
export const AUDIT_META_WITHHELD = ["phrase", "reason", "url", "hint", "note", "text", "value", "query", "name", "email"] as const;

/** An audit row's details with the withheld keys removed (one level; nested objects are dropped). Pure. */
export function auditMetaForApi(meta: unknown): Record<string, unknown> {
  if (!meta || typeof meta !== "object" || Array.isArray(meta)) return {};
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(meta as Record<string, unknown>)) {
    if ((AUDIT_META_WITHHELD as readonly string[]).includes(k)) continue;
    if (v !== null && typeof v === "object") continue;
    out[k] = v;
  }
  return out;
}

