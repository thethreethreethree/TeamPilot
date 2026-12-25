import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { researchReportCoach } from "@/lib/claude";
import { CONVERSATION_IS_DATA } from "@/lib/care/toolPrompts";
import { claimOnce, releaseOnce, releaseStaleOnce, type OnceResult } from "@/lib/coach/remote/onceClaims";
import { numberedTranscript } from "../followThrough";
import { callsBlock, type CallLines } from "./playbook";
import { loadDealCalls } from "./dealCalls";
import { accountCalls } from "./accountCalls";
import { AccountReadError, accountDetail, contactsOfDeal } from "./accounts";
import { accountRecordText, loadDealRecord } from "./dealRecord";
import { briefVerdicts } from "./briefAccess";
import {
  RESEARCH_CALLS,
  RESEARCH_CONTACTS,
  RESEARCH_LINES,
  RESEARCH_SYSTEM,
  asReport,
  contactsText,
  numberRecord,
  parseResearchReport,
  researchBasis,
  researchClaimKey,
  researchMessage,
  type ResearchReportBody,
} from "./researchReport";

/**
 * The research report (C-AI-31 / C-AI-11): gathering what it reads, writing it once, reading it back — the one place
 * each is decided, for the deal route and the account route alike (CLAUDE.md §2.2).
 *
 *   gather*  — the calls and the record, read through the CALLER's client (prospects', accounts', calls', transcripts'
 *              and contacts' RLS, the tree, hidden calls), so a report only ever reads what this person may open.
 *   write    — once per basis: a stored report for the same basis is returned; otherwise the paid run is CLAIMED first
 *              (once_claims scope "ai_run"), so a second press, a second tab or a reload while it runs never pays twice;
 *              a run that made nothing gives the claim back, so the person can try again.
 *   read     — the newest stored report this reader may see: none of the calls it read hidden from them or outside
 *              their reach, and every deal whose record it read still theirs to open.
 */
export type Subject = "deal" | "account";
export type Gathered = {
  calls: Array<CallLines & { version: number }>;
  linked: number;
  recordText: string;
  prospectIds: string[];
  contactIds: string[];
  /**
   * What a report on these calls and this record is read from (researchBasis), worked out once here: the route's
   * staleness check and the stored row both use this one value (CLAUDE.md §2.2). The record text holds no word that
   * depends on who is reading (no "deals you can see", no viewer's totals), so every viewer of the same calls and record
   * gets the same basis and finds the same saved report (review round 44).
   */
  basis: string;
};
export type GatherResult = Gathered | "hidden" | "failed";

/** A stale claim older than this was left by a run that died part-way (the route's maxDuration is 120s). */
export const STALE_RUN_MS = 180_000;

export async function gatherDeal(db: SupabaseClient, pid: string): Promise<GatherResult> {
  const [dc, rec] = await Promise.all([loadDealCalls(db, pid, { maxCalls: RESEARCH_CALLS, maxLines: RESEARCH_LINES }), loadDealRecord(db, pid)]);
  if (dc === "failed" || rec === "failed") return "failed";
  if (rec === "hidden") return "hidden";
  let contacts: Awaited<ReturnType<typeof contactsOfDeal>>;
  try {
    contacts = await contactsOfDeal(db, pid);
  } catch (e) {
    if (!(e instanceof AccountReadError)) console.error("[research] deal contacts read threw:", e);
    return "failed";
  }
  const listed = contacts.slice(0, RESEARCH_CONTACTS);
  return withBasis({
    calls: dc.calls,
    linked: dc.linked,
    recordText: `${rec.text}\n\n${contactsText(listed, contacts.length)}`,
    prospectIds: [pid],
    contactIds: listed.map((c) => c.id),
  });
}

/** The gathered calls and record, with the basis worked out from them once (CLAUDE.md §2.2). */
function withBasis(g: Omit<Gathered, "basis">): Gathered {
  return { ...g, basis: researchBasis(g.calls, g.recordText) };
}

export async function gatherAccount(db: SupabaseClient, aid: string): Promise<GatherResult> {
  try {
    const [d, ac] = await Promise.all([accountDetail(db, aid), accountCalls(db, aid, undefined, { maxCalls: RESEARCH_CALLS, maxLines: RESEARCH_LINES })]);
    if (!d || !ac) return "hidden";
    if (ac.calls === "failed") return "failed";
    const listed = d.contacts.slice(0, RESEARCH_CONTACTS);
    return withBasis({
      calls: ac.calls,
      linked: ac.linked,
      // The reader-neutral account record: the basis must not change with how many deals this viewer can see.
      recordText: `${accountRecordText(d as never, { neutral: true })}\n\n${contactsText(listed, d.contacts.length)}`,
      prospectIds: d.deals.map((x) => String(x.id)),
      contactIds: listed.map((c) => c.id),
    });
  } catch (e) {
    if (!(e instanceof AccountReadError)) console.error("[research] account read threw:", e);
    return "failed";
  }
}

export type StoredReport = { id: number; report: ResearchReportBody; createdAt: string; basis: string };
export type WriteResult = (StoredReport & { stored: boolean }) | "writing" | "suppressed" | "unusable" | "failed";

const subjectColumn = (s: Subject) => (s === "deal" ? "prospect_id" : "account_id");

export async function writeResearchReport(
  admin: SupabaseClient,
  args: { subject: Subject; id: string; companyId: string; actorId: string; aiCompanyId: string; gathered: Gathered },
): Promise<WriteResult> {
  const g = args.gathered;
  const basis = g.basis;
  const stored = async (): Promise<StoredReport | null | undefined> => {
    const { data, error } = await admin
      .from("research_reports")
      .select("id, report, created_at, basis")
      .eq("company_id", args.companyId)
      .eq("subject", args.subject)
      .eq(subjectColumn(args.subject), args.id)
      .eq("basis", basis)
      .maybeSingle();
    if (error) return null;
    const report = data ? asReport(data.report) : null;
    return data && report ? { id: Number(data.id), report, createdAt: String(data.created_at), basis: String(data.basis) } : undefined;
  };
  const had = await stored();
  if (had === null) return "failed";
  if (had) return { ...had, stored: true };

  const claim = { scope: "ai_run" as const, key: researchClaimKey(args.subject, args.id, basis), companyId: args.companyId };
  let held: OnceResult;
  try {
    held = await claimOnce(admin, claim);
    if (held === "taken" && (await releaseStaleOnce(admin, claim, STALE_RUN_MS))) held = await claimOnce(admin, claim);
  } catch (e) {
    console.error(`[research] claim failed ${args.subject}=${args.id}: ${e instanceof Error ? e.message : String(e)}`);
    return "failed";
  }
  if (held === "taken") {
    // Another press, tab or person is writing this very report now — or it was saved a moment ago: read once more.
    const again = await stored();
    if (again === null) return "failed";
    return again ? { ...again, stored: true } : "writing";
  }

  const { block: recordBlock, lines: recordLines } = numberRecord(g.recordText);
  const system = RESEARCH_SYSTEM.replace("{subject}", args.subject === "deal" ? "deal" : "customer account") + CONVERSATION_IS_DATA;
  let made: WriteResult;
  try {
    const ai = await researchReportCoach({
      companyId: args.aiCompanyId,
      systemPrompt: system,
      userMessage: researchMessage(callsBlock(g.calls, numberedTranscript), recordBlock),
      sessionId: g.calls[0]!.sessionId,
    });
    if (ai.suppressed) made = "suppressed";
    else {
      const report = ai.text.trim() ? parseResearchReport(ai.text, g.calls, recordLines) : null;
      if (!report) made = "unusable";
      else {
        // A plain insert (the table's update rule refuses ON CONFLICT); a concurrent row for the same basis is read back.
        const { error } = await admin.from("research_reports").insert({
          company_id: args.companyId,
          subject: args.subject,
          [subjectColumn(args.subject)]: args.id,
          basis,
          session_ids: g.calls.map((c) => c.sessionId),
          prospect_ids: g.prospectIds.slice(0, 200),
          contact_ids: g.contactIds,
          report,
          created_by: args.actorId,
        });
        if (error && error.code !== "23505") {
          console.error(`[research] store failed ${args.subject}=${args.id}: ${error.message}`);
          made = "failed";
        } else {
          const back = await stored();
          made = back ? { ...back, stored: false } : "failed";
        }
      }
    }
  } catch (e) {
    console.error(`[research] run threw ${args.subject}=${args.id}: ${e instanceof Error ? e.message : String(e)}`);
    made = "failed";
  }
  // Nothing was saved: the claim is given back, so writing it again works. A saved report keeps it (and is found first).
  if (typeof made === "string") await releaseOnce(admin, claim);
  return made;
}

/**
 * The newest stored report this reader may see, the one for the current basis first. "missing" when the table isn't there yet.
 * Throws nothing: a read that fails is "failed", never "no report".
 */
export async function readResearchReport(
  db: SupabaseClient,
  admin: SupabaseClient,
  args: { subject: Subject; id: string; viewerId: string; basis: string },
): Promise<StoredReport | null | "missing" | "failed"> {
  const look = async (exact: boolean): Promise<StoredReport | null | "missing" | "failed"> => {
    let q = db.from("research_reports").select("id, report, created_at, basis, session_ids, prospect_ids").eq("subject", args.subject).eq(subjectColumn(args.subject), args.id);
    if (exact) q = q.eq("basis", args.basis);
    const { data, error } = await q.order("id", { ascending: false }).limit(exact ? 1 : 20);
    if (error) {
      if (["PGRST205", "42P01"].includes(String(error.code))) return "missing";
      console.error(`[research] read failed ${args.subject}=${args.id}: ${error.message}`);
      return "failed";
    }
    const rows = (data ?? []) as Array<{ id: number; report: unknown; created_at: string; basis: string; session_ids: string[] | null; prospect_ids: string[] | null }>;
    if (!rows.length) return null;
    try {
      const callsOk = await briefVerdicts(db, admin, args.viewerId, rows.map((r) => r.session_ids ?? []));
      // Every deal whose record a report read must still be theirs to open (an account is visible through any one deal).
      const dealIds = [...new Set(rows.flatMap((r) => r.prospect_ids ?? []))];
      const seen = new Set<string>();
      for (let i = 0; i < dealIds.length; i += 150) {
        const { data: ds, error: dErr } = await db.from("remote_prospects_current").select("id").in("id", dealIds.slice(i, i + 150));
        if (dErr) throw new Error(dErr.message);
        for (const d of (ds ?? []) as Array<{ id: string }>) seen.add(String(d.id));
      }
      const i = rows.findIndex((r, k) => callsOk[k] && (r.prospect_ids ?? []).every((p) => seen.has(p)) && asReport(r.report));
      if (i < 0) return null;
      const r = rows[i]!;
      return { id: Number(r.id), report: asReport(r.report)!, createdAt: String(r.created_at), basis: String(r.basis) };
    } catch (e) {
      console.error(`[research] reader check failed ${args.subject}=${args.id}: ${e instanceof Error ? e.message : String(e)}`);
      return "failed";
    }
  };
  const exact = await look(true);
  return exact === null ? look(false) : exact;
}

/** Whether a run for this basis is being written right now (a fresh claim and no report yet). null when it can't tell. */
export async function researchWriting(admin: SupabaseClient, args: { subject: Subject; id: string; companyId: string; basis: string }): Promise<boolean | null> {
  const { data, error } = await admin
    .from("once_claims")
    .select("created_at")
    .eq("scope", "ai_run")
    .eq("key", researchClaimKey(args.subject, args.id, args.basis))
    .eq("company_id", args.companyId)
    .maybeSingle();
  if (error) {
    // No claims table yet: nothing can be being written under a claim.
    if (["PGRST205", "42P01"].includes(String(error.code))) return false;
    console.error(`[research] claim read failed ${args.subject}=${args.id}: ${error.message}`);
    return null;
  }
  if (!data) return false;
  return Date.now() - new Date(String(data.created_at)).getTime() < STALE_RUN_MS;
}
