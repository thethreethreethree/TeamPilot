import { NextRequest, NextResponse } from "next/server";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { ASK_NOTES_MAX, askCoach, askCoachDeep, askRecordOnly, DEEP_BATCH, DEEP_MAX, listChats, listRecentChats } from "@/lib/coach/remote/askCoach";
import { loadAccountRecord, loadContactRecord, loadDealRecord } from "@/lib/coach/remote/revenue/dealRecord";
import { askRunKey } from "@/lib/coach/remote/askRunKey";
import { withAiRunClaim } from "@/lib/api/aiRunClaim";
import type { RecordLabel } from "@/lib/coach/remote/askCoach";
import { readJsonObject } from "@/lib/api/readJsonObject";
import { erasedAmong } from "@/lib/coach/erasedRefusal";

const ASK_ERASED_ONE = "This call was erased at a customer's request, so there's nothing left in it to ask about.";

/**
 * /api/coach/remote/ask — Ask Coach across calls, and your saved chats (RSS Phase 6, Gong F13.8, F13.13; 0281).
 *   GET  ?sessionId= → { available, chats } — the caller's own chats that include this call.
 *   POST { sessionIds (1-10), question, chatId? } → { answer, chatId, citations } | { answer: null, suppressed }.
 *   POST { deep: true, sessionIds (11-50), question } → { answer, citations, batches } (E18; not saved; 3 a minute).
 * Every call is opened through the caller's client inside askCoach (RLS + the 0273 tree); sales calls only.
 * Revenue R25a: `prospectId` adds that deal's record (dealRecord.ts: where it stands, its changes, logged emails /
 * messages / meetings, to-dos, the team's playbook notes), read through the same client. A record the caller can't
 * see (a split co-owner) is left out and said: `recordIncluded: false`. A failed read stops before any AI call.
 * R25b: `accountId` does the same with the account's record (dealRecord.loadAccountRecord). One or the other, not both.
 * C-AI-29: `notes` (1 to 8000 characters) adds the asker's own notes to this one question, beside the calls; not stored.
 * C-AI-36 (Gong builder 4): `contactId` adds that contact's record (dealRecord.loadContactRecord: their deals and role,
 * when that changed, emails / messages / meetings logged with them), read the same way. One of the three, not two.
 * C-AI-36 (2026-12-26): no `sessionIds` with one of the three asks about the record alone (askRecordOnly), for someone
 * with no calls the asker can open: 403 when the record isn't open to them, 409 when a person has nothing on record, and
 * no AI run for either. The answer is not saved and cites no lines: `{ answer, chatId: null, citations: [], recordOnly, saved: false }`.
 * A plain Ask says `saved: false` when its best-effort save failed (review round 61), so the screen marks the answer.
 * Every POST holds a run claim while it answers (askRunKey, aiRunClaim): the same question pressed again while the first
 * is still being answered is a 409 with `building: true`, and nothing is paid for twice.
 */
// A deep question is up to six AI calls in a row (E18).
export const maxDuration = 120;

export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-ask-list", windowMs: 60_000, max: 60 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  // C-AI-28: ?recent=1 → the asker's latest saved questions across their calls (the Assistant page).
  // C-AI-32: &q= searches those chats' titles, questions and answers (2 to 100 characters).
  if (new URL(req.url).searchParams.get("recent") === "1") {
    const q = new URL(req.url).searchParams.get("q")?.trim() ?? "";
    if (q && (q.length < 2 || q.length > 100)) return NextResponse.json({ error: "Search with 2 to 100 characters." }, { status: 400 });
    const db = callerScopedDb(req) ?? (await createClient());
    return NextResponse.json(await listRecentChats(db, ctx.companyId, ctx.userId, q || undefined));
  }
  const sessionId = new URL(req.url).searchParams.get("sessionId") ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(sessionId)) return NextResponse.json({ error: "Which call?" }, { status: 400 });
  const db = callerScopedDb(req) ?? (await createClient());
  return NextResponse.json(await listChats(db, ctx.companyId, ctx.userId, sessionId));
}

export async function POST(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-ask", windowMs: 60_000, max: 20 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  let body: { sessionIds?: unknown; question?: unknown; chatId?: unknown; deep?: unknown; prospectId?: unknown; accountId?: unknown; contactId?: unknown; notes?: unknown };
  try {
    body = await readJsonObject(req);
  } catch {
    return NextResponse.json({ error: "Expected a JSON body." }, { status: 400 });
  }
  const question = typeof body.question === "string" ? body.question.trim() : "";
  if (question.length < 3 || question.length > 2000) return NextResponse.json({ error: "Ask a question (3 to 2000 characters)." }, { status: 400 });
  // C-AI-29: notes the asker adds to this one question (pasted, or a text file read in the browser); never stored.
  const notes = typeof body.notes === "string" ? body.notes.trim() : undefined;
  if (body.notes !== undefined && (notes === undefined || notes.length < 1 || notes.length > ASK_NOTES_MAX)) return NextResponse.json({ error: `Notes are 1 to ${ASK_NOTES_MAX} characters.` }, { status: 400 });
  const sessionIds = Array.isArray(body.sessionIds) ? body.sessionIds.filter((x): x is string => typeof x === "string") : [];
  const chatId = typeof body.chatId === "string" ? body.chatId : null;
  // C-AI-36: one record at most — a deal's, an account's or a contact's.
  const scopes = ([["deal", body.prospectId], ["account", body.accountId], ["contact", body.contactId]] as const).filter(([, v]) => v !== undefined);
  if (scopes.length > 1) return NextResponse.json({ error: "Ask about one deal, account or contact at a time." }, { status: 400 });
  // C-AI-36 (2026-12-26): no calls named, with a record, asks about the record alone.
  let recordOnly = body.deep !== true && !chatId && sessionIds.length === 0 && scopes.length === 1;
  // Validate the call count (and spend the deep limit) before reading any record (review fix): a refused request costs
  // no record reads.
  if (body.deep === true) {
    if (sessionIds.length <= DEEP_BATCH || sessionIds.length > DEEP_MAX) return NextResponse.json({ error: `A deep question reads ${DEEP_BATCH + 1} to ${DEEP_MAX} calls.` }, { status: 400 });
    const deepLimited = rateLimit(req, { id: "remote-ask-deep", windowMs: 60_000, max: 3 });
    if (deepLimited) return deepLimited;
  } else if (!chatId && !recordOnly && (sessionIds.length < 1 || sessionIds.length > 10)) return NextResponse.json({ error: "Ask about 1 to 10 calls." }, { status: 400 });
  const db = callerScopedDb(req) ?? (await createClient());
  // R25a: the deal's record, read as the caller, before any AI call.
  let record: string | undefined;
  let recordIncluded: boolean | undefined;
  let recordLabel: RecordLabel | undefined;
  let recordEmpty = false;
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  let scope: { kind: "deal" | "account" | "contact"; id: string } | undefined;
  if (scopes.length === 1) {
    const [kind, id] = scopes[0]!;
    const word = kind === "deal" ? "deal" : kind === "account" ? "account" : "contact";
    if (typeof id !== "string" || !UUID.test(id)) return NextResponse.json({ error: `Which ${word}?` }, { status: 400 });
    const rec = kind === "deal" ? await loadDealRecord(db, id) : kind === "account" ? await loadAccountRecord(db, id) : await loadContactRecord(db, id);
    if (rec === "failed") return NextResponse.json({ error: `Couldn't read this ${word}'s record — try again.` }, { status: 500 });
    recordLabel = kind === "deal" ? "DEAL RECORD" : kind === "account" ? "ACCOUNT RECORD" : "CONTACT RECORD";
    record = rec === "hidden" ? undefined : rec.text;
    recordEmpty = rec !== "hidden" && "empty" in rec && rec.empty === true;
    recordIncluded = rec !== "hidden";
    scope = { kind, id };
    // With no calls the record is all there is: one the asker can't open, or a person with nothing on it, runs no AI.
    if (recordOnly && rec === "hidden") return NextResponse.json({ error: `This ${word}'s record isn't open to you, and there are no calls to read.` }, { status: 403 });
    if (recordOnly && rec !== "hidden" && "empty" in rec && rec.empty) {
      return NextResponse.json({ error: kind === "account" ? "Nothing is on record for this account yet: no deal you can see and nothing logged. Add a deal to it or log a call first." : "Nothing is on record for this person yet: no deal you can see, no change and nothing logged. Add them to a deal or log a call first." }, { status: 409 });
    }
  }
  // An erased call has no words left (§3.1.1): the Ask leaves it out and says which calls it read, so its answer can be
  // saved as a document (review round 72). A failed check asks as before; the database still refuses the write for a
  // few minutes after an erasure.
  let askedIds = sessionIds;
  if (sessionIds.length > 0) {
    const erased = await erasedAmong(db, sessionIds);
    if (erased && erased.size > 0) {
      askedIds = sessionIds.filter((id) => !erased.has(id));
      if (askedIds.length === 0) {
        // A deal, account or contact whose named calls were all erased still has its record: asked about that alone, as
        // one with no calls is (cross-exam round 73). Without a record to read, it says so in a sentence about asking.
        if (record !== undefined && recordLabel && !recordEmpty && !chatId) recordOnly = true;
        else return NextResponse.json({ error: sessionIds.length === 1 ? ASK_ERASED_ONE : "These calls were erased at a customer's request, so there's nothing left in them to ask about.", erased: true }, { status: 410 });
      }
    }
  }
  // A deep Ask that erased calls bring down to 10 or fewer is answered as a regular one, over the calls left, rather than
  // refused after its deep limit was spent (supervisor round 73). Its answer is saved like any regular one.
  const deep = body.deep === true && askedIds.length > DEEP_BATCH;
  const key = askRunKey(ctx.userId, { question, sessionIds: askedIds, chatId, deep, notes, scope });
  return withAiRunClaim({ key, companyId: ctx.companyId, maxDurationSeconds: maxDuration, label: "remote-ask" }, async () => {
    if (recordOnly && record !== undefined && recordLabel) {
      const r = await askRecordOnly({ companyId: ctx.companyId, question, record, recordLabel, notes });
      if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
      if (r.suppressed) return NextResponse.json({ answer: null, suppressed: true });
      return NextResponse.json({ answer: r.answer, chatId: null, citations: [], recordIncluded: true, recordOnly: true, saved: false });
    }
    // Engage plan E18 (Gong F13.12): deep — 11 to 50 calls, 10 at a time, combined; not saved.
    if (deep) {
      const r = await askCoachDeep({ db, companyId: ctx.companyId, userId: ctx.userId, sessionIds: askedIds, question, record, recordLabel, notes });
      if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
      if (r.suppressed) return NextResponse.json({ answer: null, suppressed: true });
      return NextResponse.json({ answer: r.answer, citations: r.citations, batches: r.batches, skipped: r.skipped ?? 0, recordIncluded, sessionIds: askedIds });
    }
    const r = await askCoach({ db, companyId: ctx.companyId, userId: ctx.userId, sessionIds: askedIds, question, chatId, record, recordLabel, notes });
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
    if (r.suppressed) return NextResponse.json({ answer: null, suppressed: true });
    return NextResponse.json({ answer: r.answer, chatId: r.chatId, citations: r.citations, recordIncluded, saved: r.saved !== false, sessionIds: askedIds });
  });
}
