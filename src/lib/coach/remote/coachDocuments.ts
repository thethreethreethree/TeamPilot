import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { getSession } from "@/lib/data/salesCoach";
import { isSalesCall } from "@/lib/coach/v5/salesOnly";
import { hiddenFrom } from "@/lib/coach/remote/hidePhrases";
import { erasedAmong, isCallErasedRefusal } from "@/lib/coach/erasedRefusal";
import { askCoach, askCoachDeep, DEEP_BATCH, DEEP_MAX, type Citation } from "./askCoach";

/**
 * Saved documents (RSS Phase 22b, 2026-12-05; Gong F13.11; migration 0427). An Ask answer kept with a title and the calls
 * it was written from; a revision is the AI rewriting the latest version from the same calls, written as the next
 * version (append-only, §3.1). A document is its owner's (like a saved Ask chat, 0281). Every write is here, through
 * the admin client, only after the owner check and after every call was opened through the CALLER's client.
 */
export const MAX_VERSIONS = 20;
export const MAX_CONTENT = 12000;

export type DocVersion = { version: number; content: string; citations: Citation[]; instruction: string | null; createdAt: string };
export type CoachDocument = { id: string; title: string; sessionIds: string[]; createdAt: string; versions: DocVersion[] };
type Fail = { ok: false; status: 400 | 403 | 404 | 409 | 410 | 500 | 502; error: string };

const mmss = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, "0")}`;

/**
 * A version's text with each resolved [n] written as "(call label, m:ss)" — so a revision reads where the old text
 * stood without reusing its numbers (a new read numbers lines afresh). An [n] that isn't a citation stays. Pure.
 */
export function plainCitations(text: string, citations: Citation[], labelOf: (sessionId: string) => string): string {
  const byRef = new Map(citations.map((c) => [c.ref, c]));
  return text.replace(/\[(\d{1,4})\]/g, (m, n: string) => {
    const c = byRef.get(Number(n));
    if (!c) return m;
    return `(${labelOf(c.sessionId)}, ${c.atMs !== null ? mmss(c.atMs) : `line ${c.seq}`})`;
  });
}

/** Only well-formed citations that point into the document's own calls. Pure. */
export function keepCitations(raw: unknown, sessionIds: string[]): Citation[] {
  if (!Array.isArray(raw)) return [];
  const ids = new Set(sessionIds);
  const out: Citation[] = [];
  for (const c of raw.slice(0, 500)) {
    if (!c || typeof c !== "object") continue;
    const x = c as Record<string, unknown>;
    if (!Number.isInteger(x.ref) || !Number.isInteger(x.seq) || typeof x.sessionId !== "string" || !ids.has(x.sessionId)) continue;
    const atMs = typeof x.atMs === "number" && Number.isFinite(x.atMs) && x.atMs >= 0 ? x.atMs : null;
    out.push({ ref: x.ref as number, sessionId: x.sessionId, seq: x.seq as number, atMs });
  }
  return out;
}

/** The revision question: the instruction, the rules, and the previous text with its references written out. Pure. */
export function revisionQuestion(instruction: string, previous: string): string {
  return (
    `Revise the document below. Instruction: ${instruction}\n\n` +
    `Rules: change only what the instruction asks; keep everything else. Ground every point in the transcript lines above ` +
    `and cite them with their [numbers]. The document's old references are written as (call, time): they are not numbers — ` +
    `cite the matching lines above instead. Never add a fact the calls don't show. Return only the revised document.\n\n` +
    `Document:\n${previous}`
  );
}

/** Every call opened as the caller: each must open and be a sales call. Returns their labels, or why not. */
async function openAll(db: SupabaseClient, sessionIds: string[]): Promise<{ ok: true; labels: Map<string, string> } | Fail> {
  const labels = new Map<string, string>();
  for (const id of sessionIds) {
    let s: Awaited<ReturnType<typeof getSession>>;
    try {
      s = await getSession(id, db);
    } catch {
      return { ok: false, status: 500, error: "Couldn't open one of these calls — try again." };
    }
    if (!s) return { ok: false, status: 404, error: "One of these calls isn't available to you." };
    if (!isSalesCall(s.sessionKind)) return { ok: false, status: 409, error: "Documents are made from sales calls." };
    labels.set(id, `${s.clientLabel ?? "Untitled"} (${new Date(s.startedAt).toISOString().slice(0, 10)})`);
  }
  return { ok: true, labels };
}

/** Said when an Ask answer lists a call erased since it was written (review round 72). */
export const ANSWER_ERASED_LINE = "One of these calls was erased at a customer's request after this answer was written, so it can't be saved. Ask again for an answer without that call.";

/** Save an Ask answer as a new document (version 1). */
export async function saveDocument(args: { db: SupabaseClient; companyId: string; userId: string; title: string; sessionIds: string[]; content: string; citations: unknown }): Promise<{ ok: true; id: string } | Fail> {
  const sessionIds = [...new Set(args.sessionIds)];
  const title = args.title.trim();
  const content = args.content.trim();
  if (title.length < 1 || title.length > 120) return { ok: false, status: 400, error: "Give the document a title (up to 120 characters)." };
  if (content.length < 1 || content.length > MAX_CONTENT) return { ok: false, status: 400, error: `A document is 1 to ${MAX_CONTENT} characters.` };
  if (sessionIds.length < 1 || sessionIds.length > DEEP_MAX) return { ok: false, status: 400, error: `A document is made from 1 to ${DEEP_MAX} calls.` };
  const opened = await openAll(args.db, sessionIds);
  if (!opened.ok) return opened;
  const admin = createAdminClient();
  // A call a company phrase hides from the saver (0337) can't be kept in a document of theirs.
  let hidden: Set<string>;
  try {
    hidden = await hiddenFrom(admin, sessionIds, args.userId);
  } catch {
    return { ok: false, status: 500, error: "Couldn't check these calls — try again." };
  }
  if (sessionIds.some((id) => hidden.has(id))) return { ok: false, status: 404, error: "One of these calls isn't available to you." };
  // An Ask leaves erased calls out, so an answer still listing one was written before the erasure and may quote the
  // customer: it is never saved (review round 72). Asking again gives an answer without that call.
  const erased = await erasedAmong(admin, sessionIds);
  if (erased === null) return { ok: false, status: 500, error: "Couldn't check these calls — try again." };
  if (erased.size > 0) return { ok: false, status: 410, error: ANSWER_ERASED_LINE };
  const { data: doc, error } = await admin
    .from("coach_documents")
    .insert({ company_id: args.companyId, owner_id: args.userId, title, session_ids: sessionIds })
    .select("id")
    .maybeSingle();
  if (isCallErasedRefusal(error)) return { ok: false, status: 410, error: ANSWER_ERASED_LINE };
  if (error || !doc) return { ok: false, status: 500, error: "Couldn't save the document — try again." };
  const { error: vErr } = await admin.from("coach_document_versions").insert({
    document_id: doc.id,
    company_id: args.companyId,
    version: 1,
    content,
    citations: keepCitations(args.citations, sessionIds),
    instruction: null,
    created_by: args.userId,
  });
  // A document row with no version is never listed (listDocuments skips it), so a failed second write shows nothing.
  if (isCallErasedRefusal(vErr)) return { ok: false, status: 410, error: ANSWER_ERASED_LINE };
  if (vErr) return { ok: false, status: 500, error: "Couldn't save the document — try again." };
  return { ok: true, id: String(doc.id) };
}

/** The owner's documents with every version (newest document first), withholding any drawn from a call hidden from them (0337). */
export async function listDocuments(companyId: string, userId: string): Promise<{ available: true; documents: CoachDocument[] } | { available: false }> {
  const admin = createAdminClient();
  const { data: docs, error } = await admin
    .from("coach_documents")
    .select("id, title, session_ids, created_at")
    .eq("company_id", companyId)
    .eq("owner_id", userId)
    .order("created_at", { ascending: false })
    .order("id", { ascending: true })
    .limit(100);
  if (error) return { available: false };
  const listed = (docs ?? []) as Array<{ id: string; title: string; session_ids: string[] | null; created_at: string }>;
  let hidden: Set<string>;
  try {
    hidden = await hiddenFrom(admin, listed.flatMap((d) => d.session_ids ?? []), userId);
  } catch (e) {
    console.error(`[coachDocuments] hidden check failed: ${e instanceof Error ? e.message : String(e)}`);
    return { available: false };
  }
  const shown = listed.filter((d) => !(d.session_ids ?? []).some((id) => hidden.has(String(id))));
  if (!shown.length) return { available: true, documents: [] };
  const { data: vers, error: vErr } = await admin
    .from("coach_document_versions")
    .select("document_id, version, content, citations, instruction, created_at")
    .eq("company_id", companyId)
    .in("document_id", shown.map((d) => d.id))
    .order("document_id", { ascending: true })
    .order("version", { ascending: true });
  if (vErr) return { available: false };
  const byDoc = new Map<string, DocVersion[]>();
  for (const v of (vers ?? []) as Array<{ document_id: string; version: number; content: string; citations: Citation[] | null; instruction: string | null; created_at: string }>) {
    byDoc.set(v.document_id, [...(byDoc.get(v.document_id) ?? []), { version: v.version, content: v.content, citations: v.citations ?? [], instruction: v.instruction, createdAt: v.created_at }]);
  }
  return {
    available: true,
    documents: shown
      .filter((d) => byDoc.has(d.id))
      .map((d) => ({ id: d.id, title: d.title, sessionIds: (d.session_ids ?? []).map(String), createdAt: d.created_at, versions: byDoc.get(d.id)! })),
  };
}

/** Revise the latest version with an instruction: the AI rewrites it from the same calls; the result is the next version. */
export async function reviseDocument(args: { db: SupabaseClient; companyId: string; userId: string; documentId: string; instruction: string }): Promise<{ ok: true; suppressed: false; version: DocVersion } | { ok: true; suppressed: true } | Fail> {
  const instruction = args.instruction.trim();
  if (instruction.length < 3 || instruction.length > 500) return { ok: false, status: 400, error: "Say what to change (3 to 500 characters)." };
  const admin = createAdminClient();
  const { data: doc, error } = await admin
    .from("coach_documents")
    .select("id, session_ids")
    .eq("company_id", args.companyId)
    .eq("owner_id", args.userId)
    .eq("id", args.documentId)
    .maybeSingle();
  if (error) return { ok: false, status: 500, error: "Couldn't open this document — try again." };
  if (!doc) return { ok: false, status: 404, error: "Document not found." };
  const sessionIds = ((doc.session_ids as string[] | null) ?? []).map(String);
  // A document drawn from a call now hidden from its owner is withheld from the list; it isn't revised either.
  let hidden: Set<string>;
  try {
    hidden = await hiddenFrom(admin, sessionIds, args.userId);
  } catch {
    return { ok: false, status: 500, error: "Couldn't check this document's calls — try again." };
  }
  if (sessionIds.some((id) => hidden.has(id))) return { ok: false, status: 404, error: "Document not found." };
  const { data: last, error: lErr } = await admin
    .from("coach_document_versions")
    .select("version, content, citations")
    .eq("company_id", args.companyId)
    .eq("document_id", args.documentId)
    .order("version", { ascending: false })
    .limit(1)
    .maybeSingle();
  // Without the latest text a revision would rewrite nothing — and be billed. Stop before the AI call.
  if (lErr || !last) return { ok: false, status: 500, error: "Couldn't load this document's text — try again." };
  const lastVersion = Number(last.version);
  if (lastVersion >= MAX_VERSIONS) return { ok: false, status: 409, error: `A document keeps up to ${MAX_VERSIONS} versions — save a new one from Ask.` };
  const opened = await openAll(args.db, sessionIds);
  if (!opened.ok) return opened;
  const previous = plainCitations(String(last.content), (last.citations as Citation[] | null) ?? [], (id) => opened.labels.get(id) ?? "call");
  const question = revisionQuestion(instruction, previous);
  const r = sessionIds.length > DEEP_BATCH
    ? await askCoachDeep({ db: args.db, companyId: args.companyId, userId: args.userId, sessionIds, question })
    : await askCoach({ db: args.db, companyId: args.companyId, userId: args.userId, sessionIds, question, chatId: null, save: false });
  if (!r.ok) return r;
  if (r.suppressed) return { ok: true, suppressed: true };
  const content = r.answer.slice(0, MAX_CONTENT);
  const citations = keepCitations(r.citations, sessionIds);
  const { data: row, error: iErr } = await admin
    .from("coach_document_versions")
    .insert({ document_id: args.documentId, company_id: args.companyId, version: lastVersion + 1, content, citations, instruction, created_by: args.userId })
    .select("version, created_at")
    .maybeSingle();
  if (iErr?.code === "23505") return { ok: false, status: 409, error: "This document was revised at the same time — reload it." };
  // The erasure deletes a document drawn from an erased call; one being revised at that moment is refused (0618).
  if (isCallErasedRefusal(iErr)) return { ok: false, status: 410, error: "One of this document's calls was erased at a customer's request, so the document is gone." };
  if (iErr || !row) return { ok: false, status: 500, error: "Couldn't save the revision — try again." };
  return { ok: true, suppressed: false, version: { version: Number(row.version), content, citations, instruction, createdAt: String(row.created_at) } };
}
