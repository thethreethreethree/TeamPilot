import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAllPaged, fetchAllPagedIn } from "@/lib/supabase/paginate";
import { currentLinks } from "./bookingLink";
import { fillTemplate, replayEnrolment, type Activity, type EnrolState, type Step } from "./flows";

/**
 * Engage → Today (plan E1; Gong F26.3 to-dos): every live enrolment the caller can see, replayed into its current step
 * and when that step falls due, with the step's text filled for the person. Read through the CALLER's client (the
 * enrolments' RLS follows the deal's, so a rep sees their own and a manager their tree). A failed read throws
 * (EngageReadError), never an empty day.
 */
export class EngageReadError extends Error {}

export type TodayItem = {
  enrolmentId: string;
  flowId: string;
  flowName: string;
  prospectId: string;
  dealName: string | null;
  contactId: string;
  contactName: string | null;
  contactTitle: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  repId: string;
  state: EnrolState;
  stepIndex: number;
  stepCount: number;
  step: (Step & { text: string; subject: string }) | null;
  /** C-ENG-17: the values the step's text was filled with, so a template picked on screen fills the same way. */
  vars: { name: string | null; company: string | null; deal: string | null; myName: string | null; myManager: string | null; myBookingLink: string | null };
  dueAt: string | null;
  overdue: boolean;
  /** 0425: the step was put off until then (dueAt is that time); null when not snoozed. */
  snoozedUntil: string | null;
  /**
   * F24.3: the current email step copies the rep's manager. `email` is null when there is no manager or no address to
   * use, `failed` when it couldn't be read — the screen says so rather than opening an email without the copy.
   */
  copy: { how: "cc" | "bcc"; email: string | null; failed: boolean } | null;
  /**
   * E34: a customer reply or a meeting held was logged on the deal (0438/0439, from another tool) after this enrolment's
   * last action — the next step may no longer be wanted. Logged activities are per deal, not per person, so the flow
   * isn't ended for them; the rep is told and decides ("They replied"). null when there's none since.
   */
  replyLoggedAt: string | null;
  /**
   * E37: the contact was taken off the deal (latest deal_contacts row is "removed") while still in this flow. Taking
   * someone off a deal doesn't end their flow — the rep may still be working them — so the step says so and the rep
   * decides. The time they were taken off; null when they're on the deal, never were linked, or the flow has ended.
   */
  offDealAt: string | null;
  /** C-ENG-11: the deal's amount and the customer's last logged reply, for "most important first" (priority.ts). */
  dealAmount: number | null;
  dealLastReplyAt: string | null;
  /** C-ENG-10: the deal's account, for "By account" on Today. A name that can't be read (not visible) is null, the id kept. */
  accountId: string | null;
  accountName: string | null;
};

export async function listEngage(
  db: SupabaseClient,
  opts: { repId?: string; prospectId?: string; /** C-ENG-44: one person's flows, for their contact page. */ contactId?: string; managerEmails?: (ids: string[]) => Promise<Map<string, string> | "failed">; /** companies.timezone: business days are the company's. */ timeZone?: string } = {},
): Promise<TodayItem[]> {
  type Enrolment = { id: string; flow_id: string; prospect_id: string; contact_id: string; rep_id: string; created_at: string };
  let enrolments: Enrolment[];
  const COLS = "id, flow_id, prospect_id, contact_id, rep_id, created_at";
  // The Today screens (a rep's steps, the Team view) show only flows still running, so they read the running ones
  // (0555, review 2026-12-20): enrolments are never deleted, and reading them all was a dated outage past 20,000. A deal or
  // contact page reads every enrolment, ended ones included, for its history.
  const runningOnly = !opts.prospectId && !opts.contactId;
  let source = runningOnly ? "engage_enrolments_open" : "engage_enrolments";
  const read = async <T,>(page: (table: string) => Promise<T>): Promise<T> => {
    try {
      return await page(source);
    } catch (e) {
      // Until 0555 is applied the view is missing: read the table, as before, and say so once.
      if (source === "engage_enrolments_open" && /engage_enrolments_open/.test(e instanceof Error ? e.message : String(e))) {
        console.error(`[engage] engage_enrolments_open unavailable (0555 not applied?): ${e instanceof Error ? e.message : String(e)}`);
        source = "engage_enrolments";
        return page(source);
      }
      throw e;
    }
  };
  try {
    if (opts.repId && !opts.prospectId && !opts.contactId) {
      // Review 2026-12-14: a rep's view read EVERY enrolment the caller could see before filtering to the rep, and enrolments
      // are never deleted, so the 20,000-row bound was a dated outage of the rep's day screen. The rep's steps are on deals
      // they hold now (0457) or, for a deal the caller can't read, enrolled under them — read just those two sets.
      const repId = opts.repId;
      const own = await fetchAllPaged<{ id: string }>(
        (from, to) => db.from("remote_prospects_current").select("id").eq("rep_id", repId).order("id").range(from, to),
        { label: "rep deals (engage)" },
      );
      const [byDeal, byRep] = await read((t) =>
        Promise.all([
          fetchAllPagedIn<Enrolment>(own.map((d) => String(d.id)), (chunk, from, to) => db.from(t).select(COLS).in("prospect_id", chunk).order("id").range(from, to), { label: "enrolments (rep deals)" }),
          fetchAllPaged<Enrolment>((from, to) => db.from(t).select(COLS).eq("rep_id", repId).order("id").range(from, to), { label: "enrolments (enrolled by rep)" }),
        ]),
      );
      const byId = new Map<string, Enrolment>();
      for (const e of [...byDeal, ...byRep]) byId.set(e.id, e);
      enrolments = [...byId.values()].sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
    } else {
      enrolments = await read((t) => fetchAllPaged<Enrolment>((from, to) => {
        let q = db.from(t).select(COLS).order("created_at").order("id");
        // opts.repId is "whose steps": the deal's CURRENT rep (0457), so it's applied after the deals are read, below.
        if (opts.prospectId) q = q.eq("prospect_id", opts.prospectId);
        if (opts.contactId) q = q.eq("contact_id", opts.contactId);
        return q.range(from, to);
      }, { label: "enrolments", maxRows: 20_000 }));
    }
  } catch (e) {
    throw new EngageReadError(e instanceof Error ? e.message : String(e));
  }
  if (!enrolments.length) return [];
  const chunk = <T,>(xs: T[]) => Array.from({ length: Math.ceil(xs.length / 150) }, (_, i) => xs.slice(i * 150, i * 150 + 150));
  const flowIds = [...new Set(enrolments.map((e) => e.flow_id))];
  const dealIds = [...new Set(enrolments.map((e) => e.prospect_id))];
  const contactIds = [...new Set(enrolments.map((e) => e.contact_id))];
  const flows = new Map<string, { name: string; steps: Step[] }>();
  const deals = new Map<string, { name: string | null; account: string | null; lastReply: string | null; repId: string | null; amount: number | null }>();
  const contacts = new Map<string, { name: string | null; title: string | null; accountId: string | null; email: string | null; phone: string | null }>();
  const acts = new Map<string, Activity[]>();
  for (const ids of chunk(flowIds)) {
    const { data, error } = await db.from("engage_flows").select("id, name, steps").in("id", ids);
    if (error) throw new EngageReadError(`flows: ${error.message}`);
    for (const f of (data ?? []) as Array<{ id: string; name: string; steps: Step[] }>) flows.set(f.id, { name: f.name, steps: f.steps });
  }
  for (const ids of chunk(dealIds)) {
    const { data, error } = await db.from("remote_prospects_current").select("id, name, account_id, last_reply_at, rep_id, amount").in("id", ids);
    if (error) throw new EngageReadError(`deals: ${error.message}`);
    for (const d of (data ?? []) as Array<{ id: string; name: string | null; account_id: string | null; last_reply_at?: string | null; rep_id?: string | null; amount?: number | string | null }>) {
      const amount = d.amount === null || d.amount === undefined ? null : Number(d.amount);
      deals.set(d.id, { name: d.name, account: d.account_id, lastReply: d.last_reply_at ?? null, repId: d.rep_id ?? null, amount: Number.isFinite(amount) ? amount : null });
    }
  }
  // Who works a step: the deal's current rep (the view follows a move, 0457); enrolments.rep_id stays "enrolled under".
  // A deal the caller can't read falls back to the enrolling rep, as before moves existed.
  const worker = (e: (typeof enrolments)[number]) => deals.get(e.prospect_id)?.repId ?? e.rep_id;
  if (opts.repId) {
    enrolments = enrolments.filter((e) => worker(e) === opts.repId);
    if (!enrolments.length) return [];
  }
  const accountName = new Map<string, string>();
  const accIds = [...new Set([...deals.values()].map((d) => d.account).filter((x): x is string => !!x))];
  for (const ids of chunk(accIds)) {
    const { data, error } = await db.from("accounts_current").select("id, name").in("id", ids);
    if (error) throw new EngageReadError(`accounts: ${error.message}`);
    for (const a of (data ?? []) as Array<{ id: string; name: string | null }>) accountName.set(a.id, a.name ?? "");
  }
  for (const ids of chunk(contactIds)) {
    const { data, error } = await db.from("contacts_current").select("id, name, title, account_id, email, phone").in("id", ids);
    if (error) throw new EngageReadError(`contacts: ${error.message}`);
    for (const c of (data ?? []) as Array<{ id: string; name: string | null; title: string | null; account_id: string | null; email: string | null; phone: string | null }>) contacts.set(c.id, { name: c.name, title: c.title, accountId: c.account_id, email: c.email, phone: c.phone });
  }
  // E37: who was taken off their deal (latest link per deal and contact, read as the caller like the rest).
  const offDeal = new Map<string, string>();
  // Only the "removed" links are asked for, and paged in (deal, contact) order — a deal has many contacts, and an
  // unpaged read stops at the server's 1000 rows without saying so (the 2026-11-26 lesson).
  for (const ids of chunk(dealIds)) {
    let rows: Array<{ prospect_id: string; contact_id: string; role: string; created_at: string }>;
    try {
      rows = await fetchAllPaged(
        (from, to) => db.from("deal_contacts_current").select("prospect_id, contact_id, role, created_at").in("prospect_id", ids).eq("role", "removed").order("prospect_id").order("contact_id").range(from, to),
        { label: "deal contacts", maxRows: 200_000 },
      );
    } catch (e) {
      throw new EngageReadError(`deal contacts: ${e instanceof Error ? e.message : String(e)}`);
    }
    for (const l of rows) if (l.role === "removed") offDeal.set(`${l.prospect_id}:${l.contact_id}`, l.created_at);
  }
  for (const ids of chunk(enrolments.map((e) => e.id))) {
    let rows: Array<{ enrolment_id: string; step_index: number; action: Activity["action"]; created_at: string; id: number; snooze_until: string | null }>;
    try {
      rows = await fetchAllPaged((from, to) => db.from("engage_activities").select("id, enrolment_id, step_index, action, created_at, snooze_until").in("enrolment_id", ids).order("id").range(from, to), { label: "activities", maxRows: 200_000 });
    } catch (e) {
      throw new EngageReadError(e instanceof Error ? e.message : String(e));
    }
    for (const a of rows) acts.set(a.enrolment_id, [...(acts.get(a.enrolment_id) ?? []), { stepIndex: a.step_index, action: a.action, createdAt: a.created_at, snoozeUntil: a.snooze_until }]);
  }
  // The sender's side (F24.3): each rep's name and their manager's, for {my_name} / {my_manager}. Read through the
  // caller's client like everything here; a failed read leaves the placeholders visible ("[my_manager]") rather than
  // failing the whole day — the gap shows before anything is sent.
  const people = new Map<string, { name: string | null; managerId: string | null }>();
  let peopleFailed = false;
  const readPeople = async (ids: string[]) => {
    for (const part of chunk(ids)) {
      const { data, error } = await db.from("profiles").select("id, full_name, manager_id").in("id", part);
      if (error) {
        peopleFailed = true;
        return console.error(`[engage-today] people read failed: ${error.message}`);
      }
      for (const p of (data ?? []) as Array<{ id: string; full_name: string | null; manager_id: string | null }>) people.set(String(p.id), { name: p.full_name, managerId: p.manager_id });
    }
  };
  await readPeople([...new Set(enrolments.map(worker))]);
  await readPeople([...new Set([...people.values()].map((p) => p.managerId).filter((x): x is string => !!x && !people.has(x)))]);
  // 0489 (C-ENG-52): each rep's booking link, for {my_booking_link}. Same rule as the names: a failed read leaves
  // "[my_booking_link]" visible on the step rather than failing the day.
  let links = new Map<string, string>();
  try {
    const reps = [...new Set(enrolments.map(worker))];
    const rows: Array<{ id: number; user_id: string; url: string | null }> = [];
    for (const part of chunk(reps)) {
      rows.push(...(await fetchAllPaged((from, to) => db.from("engage_booking_links").select("id, user_id, url").in("user_id", part).order("id").range(from, to), { label: "booking links" })));
    }
    links = currentLinks(rows);
  } catch (e) {
    console.error(`[engage-today] booking links read failed: ${e instanceof Error ? e.message : String(e)}`);
  }
  // F24.3 preset recipients: only the managers a current email step copies are looked up (emails live in auth). Without
  // a lookup (callers that don't open email) the copy reads as failed, never as "no manager".
  const replays = new Map(enrolments.map((e) => [e.id, replayEnrolment(flows.get(e.flow_id)?.steps ?? [], e.created_at, acts.get(e.id) ?? [], opts.timeZone ?? "UTC")]));
  const copies = (e: (typeof enrolments)[number]) => {
    const r = replays.get(e.id)!;
    const step = (flows.get(e.flow_id)?.steps ?? [])[r.stepIndex];
    return step?.kind === "email" && step.copy && r.state !== "finished" && r.state !== "removed" ? step.copy : null;
  };
  const copyMgrs = [...new Set(enrolments.filter((e) => copies(e)).map((e) => people.get(worker(e))?.managerId).filter((x): x is string => !!x))];
  const emails = copyMgrs.length ? (opts.managerEmails ? await opts.managerEmails(copyMgrs) : "failed") : new Map<string, string>();
  const now = Date.now();
  return enrolments.map((e) => {
    const flow = flows.get(e.flow_id);
    const steps = flow?.steps ?? [];
    const r = replays.get(e.id)!;
    const deal = deals.get(e.prospect_id);
    const contact = contacts.get(e.contact_id);
    const company = (contact?.accountId && accountName.get(contact.accountId)) || (deal?.account && accountName.get(deal.account)) || null;
    const raw = steps[r.stepIndex];
    const rep = people.get(worker(e));
    const vars = { name: contact?.name ?? null, company, deal: deal?.name ?? null, myName: rep?.name ?? null, myManager: (rep?.managerId && people.get(rep.managerId)?.name) || null, myBookingLink: links.get(worker(e)) ?? null };
    return {
      enrolmentId: e.id,
      flowId: e.flow_id,
      flowName: flow?.name ?? "A flow",
      prospectId: e.prospect_id,
      dealName: deal?.name ?? null,
      contactId: e.contact_id,
      contactName: contact?.name ?? null,
      contactTitle: contact?.title ?? null,
      contactEmail: contact?.email ?? null,
      contactPhone: contact?.phone ?? null,
      repId: worker(e),
      state: r.state,
      stepIndex: r.stepIndex,
      stepCount: steps.length,
      step: raw && r.state !== "finished" && r.state !== "removed" ? { ...raw, subject: fillTemplate(raw.title, vars), text: fillTemplate(raw.body ?? "", vars) } : null,
      vars,
      dueAt: r.dueAt,
      overdue: !!r.dueAt && Date.parse(r.dueAt) < now,
      snoozedUntil: r.snoozedUntil,
      replyLoggedAt: (() => {
        const reply = deal?.lastReply ?? null;
        if (!reply || r.state === "finished" || r.state === "removed") return null;
        const last = [e.created_at, ...(acts.get(e.id) ?? []).map((a) => a.createdAt)].reduce((m, t) => (Date.parse(t) > Date.parse(m) ? t : m));
        return Date.parse(reply) > Date.parse(last) ? reply : null;
      })(),
      offDealAt: r.state === "finished" || r.state === "removed" ? null : offDeal.get(`${e.prospect_id}:${e.contact_id}`) ?? null,
      dealAmount: deal?.amount ?? null,
      dealLastReplyAt: deal?.lastReply ?? null,
      accountId: deal?.account ?? null,
      accountName: (deal?.account && accountName.get(deal.account)) || null,
      copy: (() => {
        const c = copies(e);
        if (!c) return null;
        const mgr = rep?.managerId ?? null;
        return { how: c === "bcc_manager" ? "bcc" : "cc", email: mgr && emails !== "failed" ? emails.get(mgr) ?? null : null, failed: peopleFailed || (!!mgr && emails === "failed") };
      })(),
    };
  });
}
