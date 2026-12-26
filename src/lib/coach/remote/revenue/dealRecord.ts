import { loadDealPlaybook } from "./playbookSet";
import type { SupabaseClient } from "@supabase/supabase-js";
import { FIELD_KINDS, fieldChanges, valueWord, type HistoryEvent } from "./fieldHistory";
import { AccountReadError, accountDetail, contactDetail, ROLE_LABEL, type DealRole, type TimelineItem } from "./accounts";
import { replayNotes, type Element, type NoteEvent } from "./playbook";
import { replayFields, valueWord as fieldValueWord, type AiField, type FieldEvent } from "./aiFields";
import { fetchAllPagedResult } from "@/lib/supabase/paginate";

/**
 * Revenue R25a (Gong #14 / F13.8, "Ask Anything over a deal — its calls, notes and events"): the deal's own record, as
 * text for Ask Coach, read through the ASKER's client so RLS decides what they may see:
 *   - where the deal stands now (stage, amount, close date, next call);
 *   - its recorded changes (remote_prospect_events through fieldChanges — the same words the History tab uses);
 *   - emails, messages and meetings other tools logged (0438: only that they happened, when, and which tool — no words
 *     are stored, so none can be given);
 *   - its to-dos;
 *   - the notes people wrote on the deal's playbook (a person's note only; the AI's own earlier reads are left out, so
 *     the coach never cites itself as evidence);
 *   - the deal's AI fields as people set them (0470; again a person's value only, never the AI's own answer).
 * Returns "hidden" when the asker's client can't see the deal (a split co-owner reads the deal panel through the
 * service-role fallback; Ask then answers from the calls and says the record wasn't included) and "failed" on any read
 * error — never a partial record presented as the whole.
 */
export const RECORD_LIMITS = { changes: 60, activities: 60, todos: 50 } as const;

export type DealNow = { name: string | null; status: string | null; stage_label: string | null; amount: number | null; close_date: string | null; next_call_date: string | null };
export type RecordInput = {
  now: DealNow;
  events: HistoryEvent[]; // newest first
  activities: Array<{ kind: string; occurred_at: string; source: string }>; // newest first
  todos: Array<{ title: string; status: string | null; due_date: string | null }>;
  notes: Array<{ element: string; note: string; validated: boolean }>;
  fields?: Array<{ name: string; value: string; validated: boolean }>;
  /** More were logged than the latest RECORD_LIMITS read (review 2026-12-20): the record says it is cut. */
  activitiesCut?: boolean;
  todosCut?: boolean;
};

const day = (iso: string) => iso.slice(0, 10);
const money = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 0 });
const ACT: Record<string, string> = {
  email_sent: "Email sent to the customer",
  email_received: "Email received from the customer",
  message_sent: "Message sent to the customer",
  message_received: "Message received from the customer",
  meeting_held: "Meeting held",
};
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s);
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
/**
 * The to-dos in one fixed order whatever order the read returned them in: due date (none last), then title, then status.
 * The research report's basis hashes this text, so an edit to one to-do that only moved the rows around read as a
 * changed record and offered a paid re-run for nothing (review round 44).
 */
function todoOrder(a: RecordInput["todos"][number], b: RecordInput["todos"][number]): number {
  if (a.due_date !== b.due_date) return a.due_date == null ? 1 : b.due_date == null ? -1 : cmp(a.due_date, b.due_date);
  return cmp(a.title, b.title) || cmp(a.status ?? "", b.status ?? "");
}

/** The record as plain lines, dated. Pure. */
export function dealRecordText(r: RecordInput): string {
  const out: string[] = [];
  const n = r.now;
  const stage = n.status === "won" ? "Won" : n.status === "lost" ? "Lost" : n.stage_label ? `${n.stage_label} (open)` : "Open";
  out.push(`Now: stage ${stage}; amount ${n.amount == null ? "not set" : money(n.amount)}; close date ${n.close_date ?? "not set"}; next call ${n.next_call_date ?? "not booked"}.`);
  // Every change is worked out from the whole history, so the oldest one shown still says what it changed FROM; then the
  // latest RECORD_LIMITS.changes are given, and the heading says when there were more (review 2026-12-20).
  const all = fieldChanges(r.events, new Map(), { money, date: (d) => d.slice(0, 10) });
  const changes = all.slice(0, RECORD_LIMITS.changes);
  out.push("", all.length > changes.length ? `Changes (newest first; the latest ${changes.length} of ${all.length}):` : "Changes (newest first):");
  if (!changes.length) out.push("- none recorded");
  for (const c of changes) out.push(`- ${day(c.at)}: ${c.field} ${c.from ? `changed from ${c.from} to ${c.to}` : `set to ${c.to}`}`);
  out.push("", `Emails, messages and meetings logged by other tools (only that they happened; their words are not stored)${r.activitiesCut ? `; the latest ${r.activities.length}, older ones not listed` : ""}:`);
  if (!r.activities.length) out.push("- none logged");
  for (const a of r.activities) out.push(`- ${day(a.occurred_at)}: ${ACT[a.kind] ?? a.kind} (logged by ${a.source})`);
  out.push("", r.todosCut ? `To-dos (the latest ${RECORD_LIMITS.todos}; older ones not listed):` : "To-dos:");
  if (!r.todos.length) out.push("- none");
  for (const t of [...r.todos].sort(todoOrder)) out.push(`- ${clip(t.title, 200)} (${t.status ?? "To Do"}${t.due_date ? `, due ${t.due_date}` : ""})`);
  out.push("", "Playbook notes written by the team (a teammate's note, not the customer's words):");
  if (!r.notes.length) out.push("- none");
  for (const x of r.notes) out.push(`- ${x.element}${x.validated ? " (validated)" : ""}: ${clip(x.note, 1000)}`);
  if (r.fields) {
    out.push("", "The team's AI fields as people set them (a teammate's value, not the customer's words):");
    if (!r.fields.length) out.push("- none set");
    for (const x of r.fields) out.push(`- ${x.name}${x.validated ? " (validated)" : ""}: ${clip(x.value, 500)}`);
  }
  return out.join("\n");
}

type Db = SupabaseClient;

export async function loadDealRecord(db: Db, pid: string): Promise<{ text: string } | "hidden" | "failed"> {
  try {
    const now = await db.from("remote_prospects_current").select("name, status, stage_label, amount, close_date, next_call_date").eq("id", pid).maybeSingle();
    if (now.error) return "failed";
    if (!now.data) return "hidden";
    const [ev, acts, links, pb, fs] = await Promise.all([
      // The deal's whole change history (review 2026-12-20: the newest 60 events of every kind lost a change's "from").
      fetchAllPagedResult<HistoryEvent & { id: number }>(
        (f, t) => db.from("remote_prospect_events_now").select("id, kind, value, actor_id, created_at").eq("prospect_id", pid).in("kind", FIELD_KINDS).order("id", { ascending: false }).range(f, t),
        { label: "deal record changes", maxRows: 20_000 },
      ),
      // One more than shown, to know there were more.
      db.from("deal_activities").select("kind, occurred_at, source").eq("prospect_id", pid).order("occurred_at", { ascending: false }).order("id", { ascending: false }).limit(RECORD_LIMITS.activities + 1),
      db.from("remote_prospect_tasks").select("task_id").eq("prospect_id", pid).order("id", { ascending: false }).limit(RECORD_LIMITS.todos + 1),
      // 0511: the deal's type's playbook, else the company default (playbookSet.loadDealPlaybook — §2.2).
      loadDealPlaybook(db, pid).then((data) => ({ data, error: null as { code?: string } | null }), (e: unknown) => ({ data: null, error: { code: String((e as { code?: string }).code ?? ""), message: e instanceof Error ? e.message : String(e) } })),
      db.from("deal_ai_fields_current").select("fields").maybeSingle(),
    ]);
    if (ev.error || acts.error || links.error) return "failed";
    // No playbook chosen (or the table not there yet) is "no notes"; any other failure is a failure.
    if (pb.error && !["PGRST205", "42P01"].includes(String(pb.error.code))) return "failed";
    if (fs.error && !["PGRST205", "42P01"].includes(String(fs.error.code))) return "failed";
    const linkRows = (links.data ?? []) as Array<{ task_id: string }>;
    const taskIds = linkRows.slice(0, RECORD_LIMITS.todos).map((l) => l.task_id);
    const actRows = (acts.data ?? []) as RecordInput["activities"];
    // Ordered, so the read itself is stable too (dealRecordText also sorts them; review round 44).
    const tasks = taskIds.length ? await db.from("tasks").select("title, status, due_date").in("id", taskIds).is("deleted_at", null).order("id") : { data: [], error: null };
    if (tasks.error) return "failed";
    let notes: RecordInput["notes"] = [];
    if (pb.data) {
      const elements = (pb.data as { elements: Element[] }).elements ?? [];
      // The whole note history, paged as the playbook route reads it: a capped read would drop the newest notes.
      const playbookId = (pb.data as { id: number }).id;
      const ne = await fetchAllPagedResult<{ element: number; action: NoteEvent["action"]; note: string | null; ai: NoteEvent["ai"]; actor_id: string; created_at: string }>(
        (f, t) => db.from("deal_element_notes").select("element, action, note, ai, actor_id, created_at").eq("prospect_id", pid).eq("playbook_id", playbookId).order("id", { ascending: true }).range(f, t),
        { label: "deal element notes", maxRows: 20_000 },
      );
      if (ne.error) return "failed";
      const events: NoteEvent[] = ((ne.data ?? []) as Array<{ element: number; action: NoteEvent["action"]; note: string | null; ai: NoteEvent["ai"]; actor_id: string; created_at: string }>).map((e) => ({ element: e.element, action: e.action, note: e.note, ai: e.ai, actorId: e.actor_id, at: e.created_at }));
      notes = replayNotes(events, elements.length)
        .filter((v) => v.note)
        .map((v) => ({ element: elements[v.element]?.name ?? `Element ${v.element + 1}`, note: v.note!, validated: v.state === "validated" }));
    }
    let fields: RecordInput["fields"];
    if (fs.data) {
      const list = ((fs.data as { fields: AiField[] }).fields ?? []) as AiField[];
      const fe = await fetchAllPagedResult<{ field_id: string; field_type: FieldEvent["fieldType"]; action: FieldEvent["action"]; value: FieldEvent["value"]; actor_id: string; created_at: string }>(
        (f, t) => db.from("deal_ai_field_values").select("field_id, field_type, action, value, actor_id, created_at").eq("prospect_id", pid).order("id", { ascending: true }).range(f, t),
        { label: "deal AI field values", maxRows: 20_000 },
      );
      if (fe.error) return "failed";
      const events: FieldEvent[] = (fe.data ?? []).map((e) => ({ fieldId: e.field_id, fieldType: e.field_type, action: e.action, value: e.value, cites: null, actorId: e.actor_id, at: e.created_at }));
      fields = replayFields(events, list)
        .map((v, i) => ({ v, f: list[i]! }))
        .filter(({ v }) => v.value)
        .map(({ v, f }) => ({ name: f.name, value: fieldValueWord(v.value), validated: v.state === "validated" }));
    }
    const text = dealRecordText({
      now: now.data as DealNow,
      events: (ev.data ?? []) as HistoryEvent[],
      activities: actRows.slice(0, RECORD_LIMITS.activities),
      activitiesCut: actRows.length > RECORD_LIMITS.activities,
      todos: (tasks.data ?? []) as RecordInput["todos"],
      todosCut: linkRows.length > RECORD_LIMITS.todos,
      notes,
      fields,
    });
    return { text };
  } catch {
    return "failed";
  }
}

/**
 * Revenue R25b: an account's record for Ask — the same reader the account page uses (accountDetail, through the asker's
 * client: the deals and timeline they may see), as text: each deal and where it stands (newest 50), then the newest 80
 * deal changes, logged emails / messages / meetings and to-dos across them. Playbook notes stay per deal (a deal's Ask).
 */
export const ACCOUNT_LIMITS = { deals: 50, items: 80 } as const;
type AccountDeal = { id: string; name?: unknown; status?: unknown; stage_label?: unknown; amount?: unknown; close_date?: unknown; next_call_date?: unknown };

/**
 * `neutral` (the research report, review round 44): no count of the deals this reader can see and no "N older deals",
 * since that text is hashed into the report's basis, and two people who see different numbers of deals but the same
 * newest ones would each get a different basis and a needless paid re-run. Ask keeps the reader's own count.
 */
export function accountRecordText(d: { account: { name: string }; deals: AccountDeal[]; timeline: TimelineItem[] }, opts: { neutral?: boolean } = {}): string {
  const nameOf = new Map(d.deals.map((x) => [x.id, typeof x.name === "string" && x.name ? x.name : "Unnamed deal"]));
  const out: string[] = opts.neutral
    ? [`Account: ${d.account.name}.`, "", `Deals (newest first; at most ${ACCOUNT_LIMITS.deals} listed):`]
    : [`Account: ${d.account.name}. ${d.deals.length} deal${d.deals.length === 1 ? "" : "s"} you can see.`, "", "Deals (newest first):"];
  if (!d.deals.length) out.push("- none");
  for (const x of d.deals.slice(0, ACCOUNT_LIMITS.deals)) {
    const stage = x.status === "won" ? "Won" : x.status === "lost" ? "Lost" : typeof x.stage_label === "string" && x.stage_label ? `${x.stage_label} (open)` : "Open";
    out.push(`- ${nameOf.get(x.id)}: stage ${stage}; amount ${typeof x.amount === "number" ? money(x.amount) : "not set"}; close date ${x.close_date ?? "not set"}; next call ${x.next_call_date ?? "not booked"}`);
  }
  if (!opts.neutral && d.deals.length > ACCOUNT_LIMITS.deals) out.push(`- (${d.deals.length - ACCOUNT_LIMITS.deals} older deals not listed)`);
  const items = d.timeline.filter((i) => i.kind !== "call").slice(0, ACCOUNT_LIMITS.items);
  out.push("", "Deal changes, logged emails / messages / meetings (their words are not stored) and to-dos, newest first:");
  if (!items.length) out.push("- none");
  for (const i of items) {
    const deal = nameOf.get(i.dealId) ?? "a deal";
    if (i.kind === "deal") out.push(`- ${day(i.at)}: ${deal}: ${i.what.replace("_", " ")} set to ${valueWord(i.what, (i.value ?? null) as Record<string, unknown> | null, { money, date: (s) => s.slice(0, 10) })}`);
    else if (i.kind === "activity") out.push(`- ${day(i.at)}: ${deal}: ${ACT[i.what] ?? i.what} (logged by ${i.source})`);
    else if (i.kind === "task") out.push(`- ${day(i.at)}: ${deal}: to-do "${clip(i.title, 200)}" (${i.done ? "closed" : "open"})`);
  }
  return out.join("\n");
}

/** No deal the asker can see and nothing on the account's timeline but calls (which Ask reads from the transcripts). Pure. */
export function accountRecordEmpty(d: { deals: unknown[]; timeline: Array<{ kind: string }> }): boolean {
  return d.deals.length === 0 && !d.timeline.some((i) => i.kind !== "call");
}

/**
 * `empty` (review round 50): no deal the asker can see and nothing logged on the account. Ask on an account with no calls
 * answers from the record alone, so with an empty record there is nothing to read and no AI is run.
 */
export async function loadAccountRecord(db: Db, aid: string): Promise<{ text: string; empty: boolean } | "hidden" | "failed"> {
  try {
    const d = await accountDetail(db, aid);
    if (!d) return "hidden";
    return { text: accountRecordText(d as never), empty: accountRecordEmpty(d as unknown as { deals: unknown[]; timeline: Array<{ kind: string }> }) };
  } catch (e) {
    if (!(e instanceof AccountReadError)) console.error("[accountRecord] read threw:", e);
    return "failed";
  }
}

/**
 * C-AI-36 (Gong builder 4): a contact's record for Ask — the contact page's own reader (accountDetail's sibling,
 * contactDetail, through the asker's client: only the deals they may see), as text: who the person is, each deal they
 * are on with their role and where it stands, when they joined, changed role on or left a deal and when their title or
 * account changed, and the emails, messages and meetings other tools logged WITH this contact (deal_activities.contact_id,
 * 0478; the deal's own RLS decides). Logged items say only that they happened: no words are stored. Their email address
 * and phone number are left out: the coach does not need them. "hidden" when the asker can't see the contact, "failed"
 * on any read error, never a partial record.
 */
export const CONTACT_LIMITS = { deals: 50, moments: 80, activities: 60 } as const;
type ContactDeal = { id: string; name: string | null; status: string; stage: string | null; amount: number | null; closeDate: string | null; role: string };
type ContactMoment = { kind: string; at: string; dealId?: string; role?: string; what?: string };
export type ContactRecordInput = {
  contact: { name: string; title: string | null };
  account: { name: string } | null;
  deals: ContactDeal[];
  dealNames: Record<string, string>;
  timeline: ContactMoment[]; // newest first
  /** The contact page's timeline stops at its newest 300 items (calls included), so older changes may be missing. */
  timelineCut?: boolean;
  activities: Array<{ kind: string; occurred_at: string; source: string; prospect_id: string }>; // newest first
  activitiesCut?: boolean;
};

const roleWord = (r: string) => (r === "removed" ? "taken off" : ROLE_LABEL[r as DealRole] ?? "on the deal");

/** The contact's record as plain lines, dated. Pure. */
export function contactRecordText(r: ContactRecordInput): string {
  const out: string[] = [`Contact: ${r.contact.name}; title ${r.contact.title ?? "not set"}; account ${r.account?.name ?? "none"}.`];
  out.push("", `Deals they are on that you can see (${r.deals.length}):`);
  if (!r.deals.length) out.push("- none");
  for (const x of r.deals.slice(0, CONTACT_LIMITS.deals)) {
    const stage = x.status === "won" ? "Won" : x.status === "lost" ? "Lost" : x.stage ? `${x.stage} (open)` : "Open";
    out.push(`- ${x.name ?? "Unnamed deal"}: their role ${roleWord(x.role)}; stage ${stage}; amount ${x.amount == null ? "not set" : money(x.amount)}; close date ${x.closeDate ?? "not set"}`);
  }
  if (r.deals.length > CONTACT_LIMITS.deals) out.push(`- (${r.deals.length - CONTACT_LIMITS.deals} more deals not listed)`);
  // Deal moments and the title or account changing; their email, phone and other detail edits carry nothing for the coach.
  const moments = r.timeline.filter((i) => i.kind === "deal" || (i.kind === "change" && (i.what === "title" || i.what === "account")));
  const shown = moments.slice(0, CONTACT_LIMITS.moments);
  out.push("", moments.length > shown.length ? `Changes (newest first; the latest ${shown.length} of ${moments.length}):` : r.timelineCut ? "Changes (newest first; older ones not listed):" : "Changes (newest first):");
  if (!shown.length) out.push("- none recorded");
  for (const i of shown) {
    const deal = i.dealId ? (r.dealNames[i.dealId] ?? "a deal") : "";
    if (i.kind === "deal") out.push(`- ${day(i.at)}: ${i.role === "removed" ? `taken off ${deal}` : `${roleWord(i.role ?? "other")} on ${deal}`}`);
    else out.push(`- ${day(i.at)}: ${i.what === "title" ? "title changed" : "account changed"}`);
  }
  out.push("", `Emails, messages and meetings other tools logged with this contact (only that they happened; their words are not stored)${r.activitiesCut ? `; the latest ${r.activities.length}, older ones not listed` : ""}:`);
  if (!r.activities.length) out.push("- none logged");
  for (const a of r.activities) out.push(`- ${day(a.occurred_at)}: ${ACT[a.kind] ?? a.kind} on ${r.dealNames[a.prospect_id] ?? "a deal"} (logged by ${a.source})`);
  return out.join("\n");
}

/**
 * `empty` (C-AI-36, 2026-12-26): nothing is on record for the person beyond their name, title and account: no deal
 * they are on that the reader can see, no deal or title/account change, nothing logged with them. Ask about someone with
 * no calls answers from the record alone, so with an empty record there is nothing to read and no AI is run.
 */
export async function loadContactRecord(db: Db, cid: string): Promise<{ text: string; empty: boolean } | "hidden" | "failed"> {
  try {
    const d = await contactDetail(db, cid);
    if (!d) return "hidden";
    // One more than shown, to know there were more.
    const acts = await db.from("deal_activities").select("kind, occurred_at, source, prospect_id").eq("contact_id", cid).order("occurred_at", { ascending: false }).order("id", { ascending: false }).limit(CONTACT_LIMITS.activities + 1);
    if (acts.error) return "failed";
    const rows = (acts.data ?? []) as ContactRecordInput["activities"];
    const moments = (d.timeline as ContactMoment[]).some((i) => i.kind === "deal" || (i.kind === "change" && (i.what === "title" || i.what === "account")));
    return {
      empty: d.deals.length === 0 && !moments && rows.length === 0,
      text: contactRecordText({
        contact: { name: d.contact.name, title: d.contact.title },
        account: d.account,
        deals: d.deals,
        dealNames: d.dealNames,
        timeline: d.timeline as ContactMoment[],
        timelineCut: d.timelineTotal > d.timeline.length,
        activities: rows.slice(0, CONTACT_LIMITS.activities),
        activitiesCut: rows.length > CONTACT_LIMITS.activities,
      }),
    };
  } catch (e) {
    if (!(e instanceof AccountReadError)) console.error("[contactRecord] read threw:", e);
    return "failed";
  }
}
