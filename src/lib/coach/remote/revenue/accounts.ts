import type { SupabaseClient } from "@supabase/supabase-js";
import { churnedRenewal } from "./churned";
import { wonAtOf } from "./onboarding";
import { isTaskClosed } from "@/lib/tasks/statusLabels";
import { lastContactAt } from "../dealRisk";
import { fetchAllPaged, fetchAllPagedIn, fetchAllPagedResult } from "@/lib/supabase/paginate";
import { rankOf, type Rank } from "./rank";
import { activityLevel, activityScore, disengaging, type Disengaging, type Level } from "./activity";
import { latestDealTypes } from "./dealType";

/**
 * Accounts and contacts (revenue Phase 1, 0370; Gong M21). Every read here goes through the CALLER's client, so 0370's
 * RLS decides what exists for them: an account they can't see is absent, never an error that confirms it exists.
 * A failed read throws (AccountReadError): the routes turn it into a 500, never into an empty list (noFailedReadAsEmpty).
 */
export class AccountReadError extends Error {}

export type AccountRow = {
  id: string;
  name: string;
  createdAt: string;
  openDeals: number;
  openAmount: number;
  wonDeals: number;
  lostDeals: number;
  lastCallAt: string | null;
  /** E36: the newest customer reply or meeting another tool logged on any of the account's deals (0438/0439). */
  lastReplyAt: string | null;
  contacts: number;
  reps: string[];
  /** Revenue Phase 4 (0375; Gong F21.4): engagement over the last 90 days, from two-way calls. */
  activity: { level: Level; score: number; calls90: number };
  /** C-ACCT-10: was engaged and has gone quiet (activity.disengaging's stated rule), or null. */
  disengaging: Disengaging | null;
  /** 0541 (C-CS-08): the latest close date of a won deal — onboarding's stall clock (onboarding.wonAtOf). */
  wonAt: string | null;
} & AccountSegments;

/**
 * C-ACCT-02 (Gong account boards by segment: renewals, churned, by value). From the account's deals and their deal type
 * (0476), stated so it can be checked:
 *   · wonAmount: the summed amount of its won deals (the value it has brought);
 *   · renewalDueOn: the earliest close date of its open renewal deals (null = no open renewal, or none dated);
 *   · churned: no open deal, and its most recently added renewal deal was lost.
 */
export type AccountSegments = { wonAmount: number; renewalDueOn: string | null; churned: boolean };
export function accountSegments(deals: Array<{ id: string; status: string; amount: number | null; close_date: string | null; created_at: string }>, typeOf: Map<string, string>): AccountSegments {
  const renewals = deals.filter((d) => typeOf.get(d.id) === "renewal");
  const due = renewals.filter((d) => d.status === "open" && d.close_date).map((d) => d.close_date!.slice(0, 10)).sort()[0] ?? null;
  return {
    wonAmount: deals.filter((d) => d.status === "won").reduce((s, d) => s + Number(d.amount ?? 0), 0),
    renewalDueOn: due,
    // The one churn rule (churned.ts), shared with Why customers churned.
    churned: churnedRenewal(deals.map((d) => ({ id: d.id, status: d.status, createdAt: d.created_at, renewal: typeOf.get(d.id) === "renewal" }))) !== null,
  };
}

export type ContactRow = { id: string; name: string; title: string | null; rank: Rank; accountId: string | null; email?: string | null; phone?: string | null };

const CAP = 1000;
/** The newest call links an account page reads. */
const ACCOUNT_CALL_LINKS = 1000;

type ProspectLite = { id: string; rep_id: string; account_id: string | null; status: string; amount: number | null; last_call_at: string | null; last_reply_at?: string | null; name: string | null; stage_label: string | null; close_date: string | null; created_at: string };

const PROSPECT_COLS = "id, rep_id, account_id, status, amount, last_call_at, last_reply_at, name, stage_label, close_date, created_at";

/**
 * The deals behind the accounts list. Review 2026-12-14: this was the newest 1000 deals the caller could see, so every
 * per-account figure (open, won, last call, churned, renewal, disengaging) of an account whose deals were older read as
 * zero, and on "mine" such an account dropped off the list. Now: a rep scope reads ALL that rep's deals; the team scope
 * reads every deal of the accounts actually listed. Paged by id; a failed page throws, never a short count.
 */
async function prospectsFor(db: SupabaseClient, scope: { repId?: string; accountIds?: string[] }): Promise<ProspectLite[]> {
  try {
    if (scope.repId) {
      const repId = scope.repId;
      return await fetchAllPaged<ProspectLite>(
        (from, to) => db.from("remote_prospects_current").select(PROSPECT_COLS).not("account_id", "is", null).eq("rep_id", repId).order("id").range(from, to),
        { label: "rep account deals" },
      );
    }
    return await fetchAllPagedIn<ProspectLite>(
      scope.accountIds ?? [],
      (chunk, from, to) => db.from("remote_prospects_current").select(PROSPECT_COLS).in("account_id", chunk).order("id").range(from, to),
      { label: "account deals" },
    );
  } catch (e) {
    throw new AccountReadError(`prospects: ${e instanceof Error ? e.message : String(e)}`);
  }
}

/**
 * The accounts list. scope "team": every account the caller can see (a manager's tree). "mine" / a rep id: accounts
 * with at least one deal of that rep, plus (for "mine") accounts the caller made that have no deal yet.
 */
export async function listAccounts(db: SupabaseClient, me: string, scope: "mine" | "team" | string, search?: string, onlyIds?: string[]): Promise<{ accounts: AccountRow[]; capped: boolean }> {
  const repId = scope === "team" ? undefined : scope === "mine" ? me : scope;
  // A rep scope needs that rep's deals first, to know which accounts are theirs; the team scope reads deals after the list.
  let deals = repId ? await prospectsFor(db, { repId }) : [];
  type Acc = { id: string; name: string | null; created_at: string; created_by: string };
  const like = search?.trim() ? `%${search.trim().replace(/[%_\\]/g, (c) => `\\${c}`)}%` : null;
  const newest = () => {
    let q = db.from("accounts_current").select("id, name, created_at, created_by").order("created_at", { ascending: false }).order("id", { ascending: false });
    if (like) q = q.ilike("name", like);
    return q;
  };
  let accs: Acc[];
  let capped: boolean;
  if (onlyIds) {
    // Review 2026-12-20 (finding 5): Ask about the accounts a filter or search left on screen re-read the unsearched list
    // and kept those ids, so on a team past CAP accounts a searched account outside the newest CAP was dropped and Ask
    // answered "None of the filtered accounts can be read". Named ids are read by id (RLS still decides what is visible);
    // a rep scope then keeps only that rep's accounts, as its list does.
    let named: Acc[];
    try {
      named = await fetchAllPagedIn<Acc>(
        [...new Set(onlyIds)],
        (chunk, from, to) => db.from("accounts_current").select("id, name, created_at, created_by").in("id", chunk).order("id").range(from, to),
        { label: "named accounts" },
      );
    } catch (e) {
      throw new AccountReadError(`accounts: ${e instanceof Error ? e.message : String(e)}`);
    }
    if (repId) {
      const onDeal = new Set(deals.map((d) => d.account_id as string));
      named = named.filter((a) => onDeal.has(a.id) || (scope === "mine" && a.created_by === me));
    }
    accs = named;
    capped = false;
  } else if (!repId) {
    const { data, error } = await newest().limit(CAP);
    if (error) throw new AccountReadError(`accounts: ${error.message}`);
    accs = (data ?? []) as Acc[];
    capped = accs.length >= CAP;
  } else {
    // Pipeline review 2026-12-20 (finding 4): a rep scope read the company's newest CAP accounts and then kept the rep's,
    // so a rep's account older than those dropped off and "capped" counted the company's accounts. Now it reads the
    // rep's accounts by id (every account on one of their deals), plus for "mine" the accounts they made, newest CAP.
    const onDealIds = [...new Set(deals.map((d) => d.account_id as string))];
    let byDeal: Acc[];
    try {
      byDeal = await fetchAllPagedIn<Acc>(
        onDealIds,
        (chunk, from, to) => {
          let q = db.from("accounts_current").select("id, name, created_at, created_by").in("id", chunk);
          if (like) q = q.ilike("name", like);
          return q.order("id").range(from, to);
        },
        { label: "rep accounts" },
      );
    } catch (e) {
      throw new AccountReadError(`accounts: ${e instanceof Error ? e.message : String(e)}`);
    }
    let made: Acc[] = [];
    if (scope === "mine") {
      const { data, error } = await newest().eq("created_by", me).limit(CAP);
      if (error) throw new AccountReadError(`accounts: ${error.message}`);
      made = (data ?? []) as Acc[];
    }
    const all = [...new Map([...byDeal, ...made].map((a) => [a.id, a])).values()].sort((x, y) => (x.created_at < y.created_at ? 1 : x.created_at > y.created_at ? -1 : x.id < y.id ? 1 : -1));
    capped = all.length > CAP || made.length >= CAP;
    accs = all.slice(0, CAP);
  }
  const rows = accs;
  const ids = rows.map((a) => a.id);
  // Every listed account's figures come from all of its deals the caller can see, in every scope (review 2026-12-20): a rep
  // view used only that rep's deals, so an account a colleague still had open read as Churned, and one a colleague won
  // read as never won — not what the account page or the churn alert said. The rep's own deals only chose the accounts.
  if (ids.length) deals = await prospectsFor(db, { accountIds: ids });
  const contactCount = new Map<string, number>();
  if (ids.length) {
    // Every contact counted, paged past the 1000-row cap; a failed page throws rather than undercount.
    let cs: Array<{ account_id: string }>;
    try {
      // IN_CHUNK accounts a request (2026-12-10): up to CAP ids in one request is past the ~390-id URL limit measured on
      // production, and the whole accounts list failed.
      cs = await fetchAllPagedIn<{ account_id: string }>(
        ids,
        (chunk, from, to) => db.from("contacts_current").select("id, account_id").in("account_id", chunk).order("id").range(from, to),
        { label: "account contacts" },
      );
    } catch (e) {
      throw new AccountReadError(e instanceof Error ? e.message : String(e));
    }
    for (const c of cs) contactCount.set(c.account_id, (contactCount.get(c.account_id) ?? 0) + 1);
  }
  // Two-way calls per account in the last year (rss_account_activity_calls, 0563, as the caller), in chunks and paged by
  // (account, session) — review 2026-12-20: one row a call for 150 accounts passed the 1,000-row cap and was cut without
  // a word, so activity, "Disengaging" and "Ready for a deal" read a few of the calls. A failed read throws.
  const callsOf = new Map<string, string[]>();
  for (let i = 0; i < ids.length; i += 150) {
    const chunk = ids.slice(i, i + 150);
    const { data: act, error: actErr } = await fetchAllPagedResult<{ account_id: string; session_id: string; call_at: string }>(
      (from, to) => db.rpc("rss_account_activity_calls", { p_accounts: chunk }).order("account_id").order("session_id").range(from, to),
      { label: "account activity", maxRows: 200_000 },
    );
    if (actErr) throw new AccountReadError(`activity: ${actErr.message}`);
    for (const x of act ?? []) callsOf.set(x.account_id, [...(callsOf.get(x.account_id) ?? []), x.call_at]);
  }
  // C-ACCT-02: each deal's type (0476) for the renewal and churned segments; a failed read throws, never a guessed segment.
  let typeOf = new Map<string, string>();
  if (deals.length) {
    try {
      const evs = await fetchAllPagedIn<{ id: number; prospect_id: string; kind: string; value: unknown; created_at: string }>(
        deals.map((d) => d.id),
        (chunk, from, to) => db.from("remote_prospect_events_now").select("id, prospect_id, kind, value, created_at").eq("kind", "deal_type").in("prospect_id", chunk).order("id").range(from, to),
        { label: "account deal types" },
      );
      typeOf = latestDealTypes(evs.map((e) => ({ ...e, prospect_id: String(e.prospect_id) })));
    } catch (e) {
      throw new AccountReadError(e instanceof Error ? e.message : String(e));
    }
  }
  const todayIso = new Date().toISOString();
  const accounts = rows.map((a) => {
    const mine = deals.filter((d) => d.account_id === a.id);
    const open = mine.filter((d) => d.status === "open");
    const latest = (xs: Array<string | null | undefined>) => xs.filter((x): x is string => !!x).sort((x, y) => Date.parse(x) - Date.parse(y)).at(-1) ?? null;
    const lastCall = latest(mine.map((d) => d.last_call_at));
    const lastReply = latest(mine.map((d) => d.last_reply_at));
    return {
      id: a.id,
      name: a.name ?? "(no name)",
      createdAt: a.created_at,
      openDeals: open.length,
      openAmount: open.reduce((s, d) => s + Number(d.amount ?? 0), 0),
      wonDeals: mine.filter((d) => d.status === "won").length,
      lostDeals: mine.filter((d) => d.status === "lost").length,
      lastCallAt: lastCall,
      lastReplyAt: lastReply,
      contacts: contactCount.get(a.id) ?? 0,
      reps: [...new Set(mine.map((d) => d.rep_id))],
      activity: (() => {
        const calls = callsOf.get(a.id) ?? [];
        const score = activityScore(calls, todayIso, 90);
        return { level: activityLevel(score), score, calls90: calls.filter((c) => Date.parse(todayIso) - Date.parse(c) < 90 * 86_400_000).length };
      })(),
      disengaging: disengaging({ twoWayCallsIso: callsOf.get(a.id) ?? [], lastReplyAt: lastReply, openDeals: open.length, wonDeals: mine.filter((d) => d.status === "won").length }, todayIso),
      wonAt: wonAtOf(mine),
      ...accountSegments(mine, typeOf),
    };
  });
  // Most recent contact first — a call, or a reply/meeting another tool logged (E36; the deals' quiet rule, E29).
  const contact = (a: AccountRow) => lastContactAt({ lastCallAt: a.lastCallAt, lastReplyAt: a.lastReplyAt }) ?? a.createdAt;
  accounts.sort((x, y) => Date.parse(contact(y)) - Date.parse(contact(x)));
  // Only the account list is capped now; every listed account's figures come from all of its deals.
  return { accounts, capped };
}

export type TimelineItem =
  | { kind: "call"; at: string; sessionId: string; label: string | null; channel: string | null; dealId: string | null; contactIds: string[] }
  | { kind: "deal"; at: string; dealId: string; what: string; value: unknown }
  | { kind: "task"; at: string; dealId: string; taskId: string; title: string; done: boolean }
  | { kind: "activity"; at: string; dealId: string; what: string; source: string };

/**
 * One account: its deals, contacts, and one timeline of calls, deal changes, to-dos and emails / messages / meetings
 * logged from other tools (0438, F4.7), newest first (Gong F21.3).
 */
/** The newest deals one account page reads; past it the page says its totals cover these only. */
export const ACCOUNT_DETAIL_DEALS = 200;

export async function accountDetail(db: SupabaseClient, accountId: string) {
  const { data: acc, error } = await db.from("accounts_current").select("id, name, created_at").eq("id", accountId).maybeSingle();
  if (error) throw new AccountReadError(`account: ${error.message}`);
  if (!acc) return null;
  const { data: ds, error: dErr } = await db
    .from("remote_prospects_current")
    .select("id, rep_id, name, status, stage_label, amount, close_date, last_call_at, next_call_date, created_at")
    .eq("account_id", accountId)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(ACCOUNT_DETAIL_DEALS + 1);
  if (dErr) throw new AccountReadError(`deals: ${dErr.message}`);
  // Review 2026-12-14: the cap was silent, so a large account's totals read as complete. It stays (the timeline reads put
  // every deal id in one request), and the page now says when it was reached.
  const dealsCapped = (ds ?? []).length > ACCOUNT_DETAIL_DEALS;
  const deals = (ds ?? []).slice(0, ACCOUNT_DETAIL_DEALS) as Array<Record<string, unknown> & { id: string; rep_id: string }>;
  const dealIds = deals.map((d) => d.id);
  const people = await contactsOfAccount(db, accountId);
  // C-ENG-25 (2026-12-26): which of the account's deals each person is on now, so the account page can put them in a flow
  // (an enrolment names a deal, and only someone on it, E38). Every deal, won and lost included, as the deal panel offers
  // (review round 54: a flow is not limited to open deals), open ones first. null = the read failed: the page says it
  // couldn't check, never that they're on no deal.
  const rank = new Map(deals.map((d, i) => [d.id, (d.status === "open" ? 0 : deals.length) + i]));
  let onDeals: Map<string, string[]> | null = new Map();
  if (dealIds.length && people.length) {
    try {
      const links = await fetchAllPagedIn<{ prospect_id: string; contact_id: string; role: string }>(
        dealIds,
        (chunk, from, to) => db.from("deal_contacts_current").select("prospect_id, contact_id, role").in("prospect_id", chunk).neq("role", "removed").order("prospect_id").order("contact_id").range(from, to),
        { label: "account deal people" },
      );
      for (const l of links) onDeals.set(String(l.contact_id), [...(onDeals.get(String(l.contact_id)) ?? []), String(l.prospect_id)]);
    } catch (e) {
      console.error(`[account] deal people read failed id=${accountId}: ${e instanceof Error ? e.message : String(e)}`);
      onDeals = null;
    }
  }
  const contacts = people.map((c) => ({ ...c, dealIds: onDeals ? (onDeals.get(c.id) ?? []).sort((a, b) => (rank.get(a) ?? 0) - (rank.get(b) ?? 0)) : null }));
  const timeline: TimelineItem[] = [];
  // The call links read stop at ACCOUNT_CALL_LINKS (Accounts review 2026-12-21): said to the page, which promised "every call".
  let callsCapped = false;
  if (dealIds.length) {
    const [calls, evs, links, acts] = await Promise.all([
      // Newest links first (review 2026-12-14): ascending kept the OLDEST 1000, so a busy account lost its latest calls.
      db.from("remote_prospect_calls").select("prospect_id, session_id").in("prospect_id", dealIds).order("id", { ascending: false }).limit(ACCOUNT_CALL_LINKS + 1),
      db.from("remote_prospect_events_now").select("prospect_id, kind, value, created_at").in("prospect_id", dealIds).in("kind", ["stage", "amount", "close_date", "next_call"]).order("id", { ascending: false }).limit(500),
      db.from("remote_prospect_tasks").select("prospect_id, task_id").in("prospect_id", dealIds).order("id", { ascending: false }).limit(1000),
      db.from("deal_activities").select("prospect_id, kind, occurred_at, source").in("prospect_id", dealIds).order("occurred_at", { ascending: false }).limit(300),
    ]);
    if (calls.error || evs.error || links.error || acts.error) throw new AccountReadError(`timeline: ${(calls.error ?? evs.error ?? links.error ?? acts.error)?.message}`);
    callsCapped = (calls.data ?? []).length > ACCOUNT_CALL_LINKS;
    const callRows = ((calls.data ?? []) as Array<{ prospect_id: string; session_id: string }>).slice(0, ACCOUNT_CALL_LINKS);
    const dealOfCall = new Map(callRows.map((c) => [c.session_id, c.prospect_id]));
    const sessionIds = callRows.map((c) => c.session_id);
    const taskRows = (links.data ?? []) as Array<{ prospect_id: string; task_id: string }>;
    // Up to 1000 call ids and 1000 task ids: IN_CHUNK a request (2026-12-10: past ~390 ids the request fails —
    // measured on production — and the account page failed for an account with that many calls).
    let sessRows: Array<{ id: string; client_label: string | null; context: string | null; started_at: string }>;
    let taskData: Array<Record<string, unknown>>;
    let onCall: Array<{ contact_id: string; session_id: string }>;
    try {
      [sessRows, taskData, onCall] = await Promise.all([
        fetchAllPagedIn<{ id: string; client_label: string | null; context: string | null; started_at: string }>(
          sessionIds,
          (chunk, from, to) => db.from("coaching_sessions").select("id, client_label, context, started_at").in("id", chunk).order("id").range(from, to),
          { label: "account calls" },
        ),
        fetchAllPagedIn<Record<string, unknown>>(
          taskRows.map((t) => t.task_id),
          (chunk, from, to) => db.from("tasks").select("id, title, status, created_at").in("id", chunk).is("deleted_at", null).order("id").range(from, to),
          { label: "account tasks" },
        ),
        // C-ACCT-17: who was on each call (the people someone linked to it), so the timeline can be filtered by person.
        fetchAllPagedIn<{ contact_id: string; session_id: string }>(
          sessionIds,
          (chunk, from, to) => db.from("call_contacts_current").select("contact_id, session_id").eq("linked", true).in("session_id", chunk).order("contact_id").order("session_id").range(from, to),
          { label: "account call people" },
        ),
      ]);
    } catch (e) {
      throw new AccountReadError(`timeline detail: ${e instanceof Error ? e.message : String(e)}`);
    }
    const peopleOf = new Map<string, string[]>();
    for (const l of onCall) peopleOf.set(String(l.session_id), [...(peopleOf.get(String(l.session_id)) ?? []), String(l.contact_id)]);
    for (const s of sessRows) {
      timeline.push({ kind: "call", at: s.started_at, sessionId: s.id, label: s.client_label, channel: s.context, dealId: dealOfCall.get(s.id) ?? null, contactIds: peopleOf.get(s.id) ?? [] });
    }
    for (const e of (evs.data ?? []) as Array<{ prospect_id: string; kind: string; value: unknown; created_at: string }>) {
      timeline.push({ kind: "deal", at: e.created_at, dealId: e.prospect_id, what: e.kind, value: e.value });
    }
    for (const a of (acts.data ?? []) as Array<{ prospect_id: string; kind: string; occurred_at: string; source: string }>) {
      timeline.push({ kind: "activity", at: a.occurred_at, dealId: a.prospect_id, what: a.kind, source: a.source });
    }
    const dealOfTask = new Map(taskRows.map((t) => [t.task_id, t.prospect_id]));
    for (const t of taskData as Array<{ id: string; title: string; status: string | null; created_at: string }>) {
      timeline.push({ kind: "task", at: t.created_at, dealId: dealOfTask.get(t.id) ?? "", taskId: t.id, title: t.title, done: isTaskClosed(t.status) }); // the one verdict (§2.2); the old /done|closed|complete/ read a Cancelled to-do as open
    }
  }
  timeline.sort((a, b) => b.at.localeCompare(a.at));
  return {
    account: { id: acc.id as string, name: (acc.name as string | null) ?? "(no name)", createdAt: acc.created_at as string },
    deals,
    dealsCapped,
    contacts,
    timeline: timeline.slice(0, 300),
    // Every call read (the newest 1000 links), apart from the timeline's 300 cut (review 2026-12-20, as the contact page):
    // an account whose other tools logged 300 emails since its last call had no calls left for Ask or the person filter.
    calls: timeline.filter((i) => i.kind === "call"),
    callsCapped,
    // How many items there were before the cut, so the page can say it shows the newest.
    timelineTotal: timeline.length,
  };
}

function toContact(c: { id: string; name: string | null; title: string | null; account_id: string | null; email?: string | null; phone?: string | null }): ContactRow {
  return { id: c.id, name: c.name ?? "(no name)", title: c.title, rank: rankOf(c.title), accountId: c.account_id, email: c.email ?? null, phone: c.phone ?? null };
}

/**
 * Every contact of an account, by name. Review 2026-12-20: this stopped at 500 by name with nothing saying so, so on a
 * large account the people late in the alphabet were missing from its contacts, its timeline's person filter and the
 * add-contact picker's exclusions. Paged now; a failed page throws, never a short list.
 */
export async function contactsOfAccount(db: SupabaseClient, accountId: string): Promise<ContactRow[]> {
  try {
    const rows = await fetchAllPaged<{ id: string; name: string | null; title: string | null; account_id: string | null; email: string | null; phone: string | null }>(
      (from, to) => db.from("contacts_current").select("id, name, title, account_id, email, phone").eq("account_id", accountId).order("name").order("id").range(from, to),
      { label: "account contacts", maxRows: 20_000 },
    );
    return rows.map(toContact);
  } catch (e) {
    throw new AccountReadError(`contacts: ${e instanceof Error ? e.message : String(e)}`);
  }
}

export type DealContact = ContactRow & { role: string };

/**
 * A deal's current contacts (the latest row per contact, minus removed ones). Every one (review 2026-12-20): a cap of
 * 200 dropped the rest by contact id with nothing said, and the rescue draft refused a contact past it as "not on the
 * deal". The view holds one row per contact per deal, so contact_id is the unique paging key.
 */
export async function contactsOfDeal(db: SupabaseClient, prospectId: string): Promise<DealContact[]> {
  const links = await fetchAllPagedResult<{ contact_id: string; role: string }>(
    (f, t) => db.from("deal_contacts_current").select("contact_id, role").eq("prospect_id", prospectId).neq("role", "removed").order("contact_id").range(f, t),
    { label: "deal contacts", maxRows: 20_000 },
  );
  if (links.error) throw new AccountReadError(`deal contacts: ${links.error.message}`);
  const rows = links.data ?? [];
  if (!rows.length) return [];
  let cs: Array<{ id: string; name: string | null; title: string | null; account_id: string | null; email: string | null; phone: string | null }>;
  try {
    cs = await fetchAllPagedIn(
      [...new Set(rows.map((r) => r.contact_id))],
      (chunk, f, t) => db.from("contacts_current").select("id, name, title, account_id, email, phone").in("id", chunk).order("id").range(f, t),
      { label: "deal contact details" },
    );
  } catch (e) {
    throw new AccountReadError(`contacts: ${e instanceof Error ? e.message : String(e)}`);
  }
  const role = new Map(rows.map((r) => [r.contact_id, r.role]));
  return cs.map((c) => ({ ...toContact(c), role: role.get(c.id) ?? "other" })).sort((a, b) => a.name.localeCompare(b.name));
}

/** The contacts linked to a call (latest row per contact, linked only). */
export async function contactsOfCall(db: SupabaseClient, sessionId: string): Promise<ContactRow[]> {
  const { data: links, error } = await db.from("call_contacts_current").select("contact_id, linked").eq("session_id", sessionId).eq("linked", true).order("contact_id").limit(50);
  if (error) throw new AccountReadError(`call contacts: ${error.message}`);
  const ids = ((links ?? []) as Array<{ contact_id: string }>).map((l) => l.contact_id);
  if (!ids.length) return [];
  const { data: cs, error: cErr } = await db.from("contacts_current").select("id, name, title, account_id").in("id", ids);
  if (cErr) throw new AccountReadError(`contacts: ${cErr.message}`);
  return ((cs ?? []) as Array<{ id: string; name: string | null; title: string | null; account_id: string | null }>).map(toContact);
}

/** A row of the contacts list (C-ENG-25): who, where, and how engaged — on how many deals and calls, and the last one. */
export type ContactListRow = ContactRow & { accountName: string | null; deals: number; calls: number; lastCallAt: string | null };

/** The most contacts the list shows at once; a search narrows past it (`capped` says so). */
export const CONTACT_LIST_CAP = 200;
/**
 * How many contacts the list reads before ranking them by last call. The list shows the CONTACT_LIST_CAP most
 * recently called of these — not the first 200 by name, which hid the active contacts of a big book (review
 * 2026-12-13). Past this many, `scanCapped` says the ranking covered only the first ones by name and a search narrows.
 */
export const CONTACT_SCAN_CAP = 2000;

/**
 * Every contact the caller can see, across accounts (Gong Engage "Contacts"; gap C-ENG-25): name, title, account, how
 * many open-or-closed deals they are on now, how many calls someone linked them to, and the last of those calls. All
 * through the caller's client — a deal or call they can't see isn't counted. Sorted by last call (never-on-a-call last),
 * then name. A failed read throws (AccountReadError), never a short list.
 */
export async function listContacts(db: SupabaseClient, q: string): Promise<{ contacts: ContactListRow[]; capped: boolean; matched: number; scanCapped: boolean }> {
  type Raw = { id: string; name: string | null; title: string | null; account_id: string | null; email: string | null; phone: string | null };
  const like = q ? `%${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%` : null;
  // Paged by name then id (id last: a unique key, so no row repeats or drops between pages), one row past the scan cap.
  const all: Raw[] = [];
  const PAGE = 1000;
  while (all.length <= CONTACT_SCAN_CAP) {
    const from = all.length;
    const to = Math.min(from + PAGE, CONTACT_SCAN_CAP + 1) - 1;
    let query = db.from("contacts_current").select("id, name, title, account_id, email, phone").order("name").order("id").range(from, to);
    if (like) query = query.ilike("name", like);
    const { data, error } = await query;
    if (error) throw new AccountReadError(`contacts: ${error.message}`);
    const page = (data ?? []) as Raw[];
    all.push(...page);
    if (page.length < to - from + 1) break;
  }
  const scanCapped = all.length > CONTACT_SCAN_CAP;
  const rows = all.slice(0, CONTACT_SCAN_CAP);
  if (!rows.length) return { contacts: [], capped: false, matched: 0, scanCapped: false };
  const ids = rows.map((c) => c.id);
  const accountIds = [...new Set(rows.map((c) => c.account_id).filter((x): x is string => !!x))];
  let accs: Array<{ id: string; name: string | null }>;
  let deals: Array<{ contact_id: string; prospect_id: string; role: string }>;
  let links: Array<{ contact_id: string; session_id: string }>;
  try {
    [accs, deals, links] = await Promise.all([
      accountIds.length ? fetchAllPagedIn<{ id: string; name: string | null }>(accountIds, (chunk, from, to) => db.from("accounts_current").select("id, name").in("id", chunk).order("id").range(from, to), { label: "contact accounts" }) : Promise.resolve([]),
      fetchAllPagedIn<{ contact_id: string; prospect_id: string; role: string }>(ids, (chunk, from, to) => db.from("deal_contacts_current").select("contact_id, prospect_id, role").in("contact_id", chunk).order("contact_id").order("prospect_id").range(from, to), { label: "contact deals" }),
      fetchAllPagedIn<{ contact_id: string; session_id: string }>(ids, (chunk, from, to) => db.from("call_contacts_current").select("contact_id, session_id").eq("linked", true).in("contact_id", chunk).order("contact_id").order("session_id").range(from, to), { label: "contact calls" }),
    ]);
  } catch (e) {
    throw new AccountReadError(`contact list: ${e instanceof Error ? e.message : String(e)}`);
  }
  // Deals and calls the caller can see: the views' RLS hides a link row to a deal they can't open only through the
  // contact, so the deal and call ids are read back through their own tables.
  const dealIds = [...new Set(deals.filter((d) => d.role !== "removed").map((d) => d.prospect_id))];
  const sessionIds = [...new Set(links.map((l) => l.session_id))];
  let seenDeals: Array<{ id: string }>;
  let seenCalls: Array<{ id: string; started_at: string }>;
  try {
    [seenDeals, seenCalls] = await Promise.all([
      dealIds.length ? fetchAllPagedIn<{ id: string }>(dealIds, (chunk, from, to) => db.from("remote_prospects_current").select("id").in("id", chunk).order("id").range(from, to), { label: "contact deal access" }) : Promise.resolve([]),
      sessionIds.length ? fetchAllPagedIn<{ id: string; started_at: string }>(sessionIds, (chunk, from, to) => db.from("coaching_sessions").select("id, started_at").in("id", chunk).order("id").range(from, to), { label: "contact call access" }) : Promise.resolve([]),
    ]);
  } catch (e) {
    throw new AccountReadError(`contact list: ${e instanceof Error ? e.message : String(e)}`);
  }
  const dealOk = new Set(seenDeals.map((d) => String(d.id)));
  const callAt = new Map(seenCalls.map((c) => [String(c.id), String(c.started_at)]));
  const accName = new Map(accs.map((a) => [String(a.id), a.name ?? "(no name)"]));
  const out: ContactListRow[] = rows.map((c) => {
    const myDeals = new Set(deals.filter((d) => d.contact_id === c.id && d.role !== "removed" && dealOk.has(d.prospect_id)).map((d) => d.prospect_id));
    const times = links.filter((l) => l.contact_id === c.id && callAt.has(l.session_id)).map((l) => callAt.get(l.session_id)!);
    return { ...toContact(c), accountName: c.account_id ? accName.get(c.account_id) ?? null : null, deals: myDeals.size, calls: times.length, lastCallAt: times.length ? times.sort().at(-1)! : null };
  });
  out.sort((a, b) => (a.lastCallAt === b.lastCallAt ? a.name.localeCompare(b.name) : a.lastCallAt === null ? 1 : b.lastCallAt === null ? -1 : b.lastCallAt.localeCompare(a.lastCallAt)));
  // Ranked first, then cut: the shown 200 are the most recently called of everyone read.
  return { contacts: out.slice(0, CONTACT_LIST_CAP), capped: out.length > CONTACT_LIST_CAP || scanCapped, matched: rows.length, scanCapped };
}

export const DEAL_ROLES = ["decision_maker", "champion", "user", "other"] as const;
export type DealRole = (typeof DEAL_ROLES)[number];
export const ROLE_LABEL: Record<DealRole, string> = { decision_maker: "Decision maker", champion: "Champion", user: "User", other: "Other" };

export type ContactTimelineItem =
  | { kind: "call"; at: string; sessionId: string; label: string | null; channel: string | null }
  | { kind: "deal"; at: string; dealId: string; role: string }
  | { kind: "change"; at: string; what: ContactChange };
type ContactChange = "name" | "title" | "account" | "email" | "phone" | "do_not_contact";

/**
 * One contact (gap C-ACCT-13; Gong's contact page): who they are, their account, the deals they're on with their role,
 * and one timeline — the calls they were on, when they joined or left a deal or changed role, and changes to their
 * details — newest first. Everything through the caller's own client: a contact, deal or call they can't see isn't
 * here. Null when the contact can't be seen; a failed read throws (AccountReadError), never an empty page.
 */
export async function contactDetail(db: SupabaseClient, contactId: string) {
  const { data: c, error } = await db.from("contacts_current").select("id, name, title, account_id, email, phone, created_at").eq("id", contactId).maybeSingle();
  if (error) throw new AccountReadError(`contact: ${error.message}`);
  if (!c) return null;
  const [acc, dealLinks, changes, dncLatest] = await Promise.all([
    c.account_id ? db.from("accounts_current").select("id, name").eq("id", c.account_id).maybeSingle() : Promise.resolve({ data: null, error: null }),
    // Every row (not only the current one per deal): joining, a role change and leaving are each a moment on the timeline.
    db.from("deal_contacts").select("prospect_id, role, created_at").eq("contact_id", contactId).order("id", { ascending: false }).limit(300),
    db.from("contact_events").select("kind, value, created_at").eq("contact_id", contactId).in("kind", ["name", "title", "account", "email", "phone", "do_not_contact"]).order("id", { ascending: false }).limit(200),
    // The toggle's own latest event, read alone (review 2026-12-20): inside the 200 newest changes it went missing once
    // 200 other detail edits came after it, and the page offered "Mark do not contact" for a contact already marked.
    db.from("contact_events").select("value, created_at").eq("contact_id", contactId).eq("kind", "do_not_contact").order("id", { ascending: false }).limit(1),
  ]);
  if (acc.error || dealLinks.error || changes.error || dncLatest.error) throw new AccountReadError(`contact detail: ${(acc.error ?? dealLinks.error ?? changes.error ?? dncLatest.error)?.message}`);
  // Every call they were linked to (review 2026-12-20): the page read the newest 500 links and showed 300 calls while
  // saying "Calls lists every call", and the contacts list counted all of them. Paged; the view is one row per
  // (session, contact). A failed page throws, never a short list.
  let sessionIds: string[];
  try {
    sessionIds = (
      await fetchAllPaged<{ session_id: string }>(
        (from, to) => db.from("call_contacts_current").select("session_id").eq("contact_id", contactId).eq("linked", true).order("contact_id").order("session_id").range(from, to),
        { label: "contact calls", maxRows: 50_000 },
      )
    ).map((x) => String(x.session_id));
  } catch (e) {
    throw new AccountReadError(`contact calls: ${e instanceof Error ? e.message : String(e)}`);
  }
  const links = (dealLinks.data ?? []) as Array<{ prospect_id: string; role: string; created_at: string }>;
  // The current role per deal (review 2026-12-20): from deal_contacts_current, every deal, not from the 300 newest raw
  // rows, where a contact with many role changes lost their longest-standing deals from the list (and Dial then put a
  // call on the one open deal left showing). The raw rows stay for the timeline's moments.
  let currentRows: Array<{ prospect_id: string; role: string }>;
  try {
    currentRows = await fetchAllPaged<{ prospect_id: string; role: string }>(
      (from, to) => db.from("deal_contacts_current").select("prospect_id, role").eq("contact_id", contactId).order("prospect_id").range(from, to),
      { label: "contact deals", maxRows: 20_000 },
    );
  } catch (e) {
    throw new AccountReadError(`contact deals: ${e instanceof Error ? e.message : String(e)}`);
  }
  const current = new Map<string, string>(currentRows.map((r) => [String(r.prospect_id), r.role]));
  for (const l of links) if (!current.has(String(l.prospect_id))) current.set(String(l.prospect_id), l.role);
  // Every deal they were ever on is read (the timeline names a deal they left); the list shows the ones they're on now.
  const everDeals = [...current.keys()];
  type DealRead = { id: string; name: string | null; status: string; stage_label: string | null; amount: number | string | null; close_date: string | null };
  let dealRows: DealRead[];
  try {
    dealRows = await fetchAllPagedIn<DealRead>(
      everDeals,
      (chunk, from, to) => db.from("remote_prospects_current").select("id, name, status, stage_label, amount, close_date").in("id", chunk).order("id").range(from, to),
      { label: "contact deal rows" },
    );
  } catch (e) {
    throw new AccountReadError(`contact deals: ${e instanceof Error ? e.message : String(e)}`);
  }
  // The calls themselves, chunked (a call the caller can't open, hidden or private, isn't returned).
  type SessionRead = { id: string; client_label: string | null; context: string | null; started_at: string };
  let sessionRows: SessionRead[];
  try {
    sessionRows = await fetchAllPagedIn<SessionRead>(
      sessionIds,
      (chunk, from, to) => db.from("coaching_sessions").select("id, client_label, context, started_at").in("id", chunk).order("id").range(from, to),
      { label: "contact call rows" },
    );
  } catch (e) {
    throw new AccountReadError(`contact calls: ${e instanceof Error ? e.message : String(e)}`);
  }
  const visible = dealRows
    .map((d) => ({ id: String(d.id), name: d.name, status: d.status, stage: d.stage_label, amount: d.amount === null ? null : Number(d.amount), closeDate: d.close_date, role: current.get(String(d.id)) ?? "other" }));
  const deals = visible.filter((d) => d.role !== "removed").sort((a, b) => (a.name ?? "").localeCompare(b.name ?? ""));
  // A deal the caller can't see (another rep's) is left off the timeline too, not shown as an unnamed deal.
  const seenDeals = new Set(visible.map((d) => d.id));
  const timeline: ContactTimelineItem[] = [
    ...sessionRows.map((s) => ({ kind: "call" as const, at: s.started_at, sessionId: String(s.id), label: s.client_label, channel: s.context })),
    ...links.filter((l) => seenDeals.has(String(l.prospect_id))).map((l) => ({ kind: "deal" as const, at: l.created_at, dealId: String(l.prospect_id), role: l.role })),
    ...((changes.data ?? []) as Array<{ kind: ContactChange; created_at: string }>).map((e) => ({ kind: "change" as const, at: e.created_at, what: e.kind })),
  ].sort((a, b) => b.at.localeCompare(a.at));
  const callItems = timeline.filter((i) => i.kind === "call");
  return {
    contact: { ...toContact(c as { id: string; name: string | null; title: string | null; account_id: string | null; email: string | null; phone: string | null }), createdAt: c.created_at as string },
    account: acc.data ? { id: String((acc.data as { id: string }).id), name: ((acc.data as { name: string | null }).name) ?? "(no name)" } : null,
    deals,
    dealNames: Object.fromEntries(visible.map((d) => [d.id, d.name ?? "Unnamed deal"])),
    timeline: timeline.slice(0, 300),
    // Every call, apart from the timeline's 300 cut (review 2026-12-20): a contact with many recent edits
    // and deal moves had their calls pushed out of the timeline, which hid the brief and Ask built from them.
    calls: callItems,
    // How many timeline items there were before the 300 cut, so the page can say it shows the newest.
    timelineTotal: timeline.length,
    // 0465: the contact's own do-not-contact flag, its latest event; null = never set. The page shows the verdict from
    // optOut.ts beside it; this is only what the toggle stands at.
    doNotContactFlag: (() => {
      const f = ((dncLatest.data ?? []) as Array<{ value: { on?: unknown } | null; created_at: string }>)[0];
      return f ? { on: f.value?.on === true, at: f.created_at } : null;
    })(),
  };
}
