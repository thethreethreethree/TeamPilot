import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAllPagedInResult, fetchAllPagedResult } from "@/lib/supabase/paginate";
import type { SupportAnswer } from "./supportWaiting";

/**
 * Support requests (Gong C-COM-14, 2026-12-26; migration 0602). A person sends one of their own feedback reports to
 * EloState support; support answers with a status and a note; the sender can reply with a note. Everything reads and
 * writes through the caller's own RLS client: the send policy lets only a report's author send it, in their own company,
 * and EloState support reads a report only once it was sent. The company's own triage (feedback.status) is untouched.
 */
export const SUPPORT_STATUSES = ["received", "looking_into_it", "need_more_info", "fixed", "wont_fix"] as const;
export type SupportStatus = (typeof SUPPORT_STATUSES)[number];

/** The words the filer and support both see for each status. */
export const SUPPORT_STATUS_LABELS: Record<SupportStatus, string> = {
  received: "Received",
  looking_into_it: "Looking into it",
  need_more_info: "Needs more from you",
  fixed: "Fixed",
  wont_fix: "Won't fix",
};

export type SupportEvent = { status: SupportStatus | null; note: string; bySupport: boolean; at: string };
export type SupportThread = { requestId: string; sentAt: string; status: SupportStatus | null; events: SupportEvent[] };

/** Most notes a sender or support can write in one go (0602's check). */
export const SUPPORT_NOTE_MAX = 4000;
/** The maxDuration of both routes that add to a thread; the reply box holds a lost press this long (cross-exam round 50). */
export const SUPPORT_WRITE_MAX_S = 15;

/**
 * Send a report to support. "sent" on a new row, "already" when it was sent before (the unique key: a second press, or a
 * retry after a lost answer, changes nothing), "refused" when RLS refuses (not the caller's own report), "failed" otherwise.
 */
export async function sendToSupport(
  db: SupabaseClient,
  a: { companyId: string; userId: string; feedbackId: string },
): Promise<"sent" | "already" | "refused" | "failed"> {
  const { error } = await db.from("support_requests").insert({ company_id: a.companyId, feedback_id: a.feedbackId, sent_by: a.userId });
  if (!error) return "sent";
  if (error.code === "23505") return "already";
  if (error.code === "42501") return "refused";
  console.error(`[support] send failed feedback=${a.feedbackId}: ${error.message}`);
  return "failed";
}

/** The latest status in a thread, oldest first: the last event that set one. */
export function latestStatus(events: SupportEvent[]): SupportStatus | null {
  for (let i = events.length - 1; i >= 0; i--) if (events[i]!.status) return events[i]!.status;
  return null;
}

type RequestRow = { id: string; feedback_id: string; sent_at: string };
type EventRow = { request_id: string; status: string | null; note: string; by_support: boolean; at: string };

const asStatus = (s: string | null): SupportStatus | null => ((SUPPORT_STATUSES as readonly string[]).includes(s ?? "") ? (s as SupportStatus) : null);

/** Turn rows into a thread per report. Pure, for tests. */
export function threadsByFeedback(requests: RequestRow[], events: EventRow[]): Map<string, SupportThread> {
  const byReq = new Map<string, SupportEvent[]>();
  for (const e of events) {
    const list = byReq.get(e.request_id) ?? [];
    list.push({ status: asStatus(e.status), note: e.note, bySupport: e.by_support, at: e.at });
    byReq.set(e.request_id, list);
  }
  const out = new Map<string, SupportThread>();
  for (const r of requests) {
    const ev = byReq.get(r.id) ?? [];
    out.set(r.feedback_id, { requestId: r.id, sentAt: r.sent_at, status: latestStatus(ev), events: ev });
  }
  return out;
}

/** The support thread of each of these reports the caller can read, or "failed" (never an empty map on a failed read). */
export async function loadThreads(db: SupabaseClient, feedbackIds: string[]): Promise<Map<string, SupportThread> | "failed"> {
  if (feedbackIds.length === 0) return new Map();
  // Chunked and paged (fetchAllPagedInResult): the id list grows with the caller's list, and a long .in() is refused.
  const { data: reqs, error } = await fetchAllPagedInResult<RequestRow>(feedbackIds, (chunk, from, to) =>
    db.from("support_requests").select("id, feedback_id, sent_at").in("feedback_id", chunk).order("id").range(from, to),
  );
  if (error) {
    console.error(`[support] request read failed: ${error.message}`);
    return "failed";
  }
  const requests = reqs ?? [];
  if (requests.length === 0) return new Map();
  // A request's events all fall in one chunk, read in id order, so each thread keeps its order.
  const { data: evs, error: eErr } = await fetchAllPagedInResult<EventRow>(
    requests.map((r) => r.id),
    (chunk, from, to) => db.from("support_request_events").select("request_id, status, note, by_support, at").in("request_id", chunk).order("id", { ascending: true }).range(from, to),
  );
  if (eErr) {
    console.error(`[support] event read failed: ${eErr.message}`);
    return "failed";
  }
  return threadsByFeedback(requests, evs ?? []);
}

type SentRow = { id: string; feedback_id: string };
type AnswerRow = { request_id: string; at: string };
/** How many of a person's own reports /api/feedback lists (its `.limit(200)`); keep the two in step. */
export const MY_FEEDBACK_SHOWN = 200;

/** The latest support answer on each request. Pure, for tests. Requests support has not answered are left out. */
export function latestAnswers(requests: SentRow[], answers: AnswerRow[]): SupportAnswer[] {
  const latest = new Map<string, string>();
  for (const a of answers) {
    const cur = latest.get(a.request_id);
    if (!cur || Date.parse(a.at) > Date.parse(cur)) latest.set(a.request_id, a.at);
  }
  return requests.flatMap((r) => {
    const at = latest.get(r.id);
    return at ? [{ feedbackId: r.feedback_id, at }] : [];
  });
}

/**
 * The latest support answer on each report this person sent from this company (C-COM-14 notifications, 2026-12-26), or
 * "failed" (never an empty list on a failed read, which would hide an answer).
 */
export async function loadMyAnswers(db: SupabaseClient, userId: string, companyId: string): Promise<SupportAnswer[] | "failed"> {
  const { data: reqs, error } = await fetchAllPagedResult<SentRow>(
    (from, to) => db.from("support_requests").select("id, feedback_id").eq("sent_by", userId).eq("company_id", companyId).order("id").range(from, to),
    { label: "support requests sent" },
  );
  if (error) {
    console.error(`[support] sent-request read failed: ${error.message}`);
    return "failed";
  }
  const sent = reqs ?? [];
  if (sent.length === 0) return [];
  // Only the reports My feedback can show: /api/feedback?mine=1 lists this person's newest MY_FEEDBACK_SHOWN, and an
  // answer on an older one would keep the count up with no row to open (cross-exam round 51).
  const { data: shown, error: fErr } = await db.from("feedback").select("id").eq("company_id", companyId).eq("author_id", userId)
    .order("created_at", { ascending: false }).limit(MY_FEEDBACK_SHOWN);
  if (fErr) {
    console.error(`[support] own feedback read failed: ${fErr.message}`);
    return "failed";
  }
  const onScreen = new Set(((shown ?? []) as Array<{ id: string }>).map((f) => String(f.id)));
  const requests = sent.filter((r) => onScreen.has(String(r.feedback_id)));
  if (requests.length === 0) return [];
  const { data: evs, error: eErr } = await fetchAllPagedInResult<AnswerRow>(
    requests.map((r) => r.id),
    (chunk, from, to) => db.from("support_request_events").select("request_id, at").in("request_id", chunk).eq("by_support", true).order("id").range(from, to),
  );
  if (eErr) {
    console.error(`[support] answer read failed: ${eErr.message}`);
    return "failed";
  }
  return latestAnswers(requests, evs ?? []);
}
