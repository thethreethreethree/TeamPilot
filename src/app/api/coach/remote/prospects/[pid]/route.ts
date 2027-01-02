import { dealTypeOf } from "@/lib/coach/remote/revenue/dealType";
import { contractOf } from "@/lib/coach/remote/revenue/dealContract";
import { optedOutContacts } from "@/lib/coach/remote/engage/optOut";
import { after, NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { readBody } from "@/lib/api/validate";
import { isTaskClosed } from "@/lib/tasks/statusLabels";
import { eventValue } from "@/lib/coach/remote/macroMode";
import { AccountReadError, contactsOfDeal, DEAL_ROLES } from "@/lib/coach/remote/revenue/accounts";
import { dealAttendance, type Attendance } from "@/lib/coach/remote/revenue/dealAttendance";
import { fetchAllPagedIn, fetchAllPagedResult } from "@/lib/supabase/paginate";
import { recommendedContacts, type Suggested } from "@/lib/coach/remote/revenue/recommendedContacts";
import { splitsFor } from "@/lib/coach/remote/revenue/dealSplits";
import { hiddenFrom } from "@/lib/coach/remote/hidePhrases";
import { runAgentsForStage, runAgentsForCallLinked, fireCallOutcomeOnLink, runAgentsForContactAdded, runAgentsForFieldChanged, fieldChanged, stageChanged, changeFireKey } from "@/lib/coach/remote/engage/agents";
import { CATEGORY_REASONS, DEAL_CATEGORIES, LABEL_ID, categoryValue, parseCategoryList } from "@/lib/coach/remote/revenue/dealCategory";
import { IsoDaySchema } from "@/lib/datetime/isoDay";
import { runAtRiskAgentsNow } from "@/lib/coach/remote/revenue/daily";


// Linking a call runs call-added agents after the reply, which may read the playbook (an AI call): the playbook
// route's time, not the default (review 2026-11-28).
export const maxDuration = 90;
/**
 * /api/coach/remote/prospects/:pid — one prospect in the Remote Sales pipeline (Macro Mode, 0303).
 *   GET  → { prospect, history, calls, todos, activities } — activities: emails, messages and meetings other tools logged
 *          on the deal (0438, F4.7), newest 100, facts only
 *   POST { action: "set", kind, value }   — a new fact (stage/amount/next call/name/organization/source/expected close date, 0320) as an EVENT (§3.1)
 *        { action: "link", sessionId }    — this call belongs to this prospect (last call date is derived from links)
 *        { action: "todo", title, due, assigneeId? } — a to-do, created as a Task assigned to the prospect's rep, or to
 *                                           a teammate in the same company (C-DEAL-53)
 *        { action: "account", accountId | name | null } — the deal's account (0370): an existing one the caller can see,
 *                                          or found/made by name (rss_account_find_or_create, the key's one authority), or
 *                                          none; an 'account' EVENT
 *        { action: "contact", contactId, role } — a contact on the deal with a role, or role "removed" (0370 deal_contacts)
 *        { action: "move", toRep }         — an admin moves the deal to another rep (0457, R13 "Move whole deal"): its open
 *                                          to-dos and flow steps go with it; past calls stay with who made them
 *   GET also returns { account, contacts } (revenue Phase 1) and { moves } (0457: who moved it, from whom, to whom).
 * All reads and writes go through the caller's client: a prospect the caller cannot see is a 404 for reads and a
 * refused insert for writes (0303's policies), never a confirmation that it exists.
 */
/** The kinds read latest-first on their own (the history window is 100 events): index 0 is the forecast category. */
const LATEST = ["forecast_category", "region", "product_line", "deal_type", "contract"] as const;
const Set_ = z.object({
  action: z.literal("set"),
  kind: z.enum(["name", "organization", "stage", "amount", "next_call", "source", "close_date", "forecast_category", "region", "product_line", "deal_type", "contract"]),
  value: z.union([
    z.string().max(120),
    z.number().min(0).max(1e10),
    z.null(),
    z.object({ status: z.enum(["open", "won", "lost"]), label: z.string().max(60).optional() }),
    // Revenue Phase 13b (0412; Gong F22.6): where the deal stands in the forecast, and why (a fixed list, never text).
    // 0462: `label` is the company entry picked (deal_category_list_current); it must be on the list and map to `category`.
    z.object({ category: z.enum(DEAL_CATEGORIES), reason: z.enum(CATEGORY_REASONS), label: z.string().regex(LABEL_ID).optional() }).strict(),
    // 0325: a next call with the rep's local time, as the deal drawer sends it. eventValue checks the date and the time;
    // without this shape the union refused every drawer save with a 400 (audit 2026-12-15).
    z.object({ date: z.string().max(10), time: z.string().max(5).nullable().optional() }).strict(),
  ]),
});
const Link = z.object({ action: z.literal("link"), sessionId: z.string().uuid() });
const Todo = z.object({ action: z.literal("todo"), title: z.string().trim().min(1).max(200), due: IsoDaySchema.nullable(), assigneeId: z.string().uuid().optional() });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const Account = z.object({
  action: z.literal("account"),
  accountId: z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i).nullable().optional(),
  name: z.string().trim().min(1).max(120).optional(),
});
const Contact = z.object({
  action: z.literal("contact"),
  contactId: z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i),
  role: z.enum([...DEAL_ROLES, "removed"]),
});
// Revenue phase 10 (0394): the deal's split — 1–5 owners, whole percents summing to 100, the rep always one (the
// database checks it; one entry, the rep at 100, clears it). The rep or a manager the tree allows (0394's policy).
const Split = z.object({
  action: z.literal("split"),
  shares: z.array(z.object({ userId: z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i), pct: z.number().int().min(1).max(100) })).min(1).max(5),
});
const Move = z.object({ action: z.literal("move"), toRep: z.string().regex(UUID) });
const Body = z.discriminatedUnion("action", [Set_, Link, Todo, Account, Contact, Split, Move]);

export async function GET(req: NextRequest, { params }: { params: Promise<{ pid: string }> }) {
  const limited = rateLimit(req, { id: "remote-prospect-read", windowMs: 60_000, max: 120 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const { pid } = await params;
  if (!UUID.test(pid)) return NextResponse.json({ error: "Prospect not found." }, { status: 404 });
  let db = callerScopedDb(req) ?? (await createClient());
  const first = await db.from("remote_prospects_current").select("*").eq("id", pid).maybeSingle();
  const error = first.error;
  let p = first.data;
  if (error) {
    console.error(`[prospect] read failed id=${pid}: ${error.message}`);
    return NextResponse.json({ error: "Couldn't load this prospect." }, { status: 500 });
  }
  // Revenue phase 10 (0395; founder picker "Co-owners see deals they co-own"): a deal this person can't see but is named
  // in the CURRENT split of opens read only — read with the service role after that explicit check, pinned to their
  // company, calls hidden from them left out, and nothing to write with (every write below goes through RLS, which
  // doesn't know co-owners).
  let readOnly = false;
  if (!p) {
    const admin = createAdminClient();
    const { data: co, error: coErr } = await admin.rpc("rss_is_co_owner", { p_user: ctx.userId, p_prospect: pid });
    if (coErr) {
      console.error(`[prospect] co-owner check failed id=${pid}: ${coErr.message}`);
      return NextResponse.json({ error: "Couldn't load this prospect." }, { status: 500 });
    }
    if (co !== true) return NextResponse.json({ error: "Prospect not found." }, { status: 404 });
    const again = await admin.from("remote_prospects_current").select("*").eq("company_id", ctx.companyId).eq("id", pid).maybeSingle();
    if (again.error) return NextResponse.json({ error: "Couldn't load this prospect." }, { status: 500 });
    if (!again.data) return NextResponse.json({ error: "Prospect not found." }, { status: 404 });
    p = again.data;
    db = admin as unknown as typeof db;
    readOnly = true;
  }
  const [ev, calls, links, cat, acts, mv] = await Promise.all([
    db.from("remote_prospect_events_now").select("kind, value, actor_id, created_at").eq("prospect_id", pid).order("id", { ascending: false }).limit(100),
    // Review 2026-12-14: unpaged, a deal past 1000 linked calls lost the rest; paged by the identity key now.
    fetchAllPagedResult<{ session_id: string }>((f, t) => db.from("remote_prospect_calls").select("session_id, id").eq("prospect_id", pid).order("id", { ascending: true }).range(f, t), { label: "prospect calls" }),
    // Review 2026-12-20: every linked to-do, paged by the identity key (unpaged, the 1000th on was lost).
    fetchAllPagedResult<{ task_id: string }>((f, t) => db.from("remote_prospect_tasks").select("task_id, id").eq("prospect_id", pid).order("id", { ascending: true }).range(f, t), { label: "prospect tasks" }),
    // Revenue Phase 13b (0412): the deal's current forecast category, read on its own (the history window is 100 events);
    // 0463 (C-FCST-05): its region and product line the same way. Never a stage (stageEventReaders guard).
    Promise.all(LATEST.map((k) => db.from("remote_prospect_events").select("value, created_at").eq("prospect_id", pid).eq("kind", k).order("id", { ascending: false }).limit(1))),
    // 0438 (F4.7): logged by other tools through the API; pinned to the company too, for the co-owner (service-role) read.
    db.from("deal_activities").select("kind, occurred_at, source").eq("company_id", ctx.companyId).eq("prospect_id", pid).order("occurred_at", { ascending: false }).limit(100),
    // 0457: the deal's moves between reps, newest first (append-only; ids only, names from actors below).
    db.from("deal_rep_moves").select("from_rep, to_rep, moved_by, todos_moved, created_at").eq("prospect_id", pid).order("id", { ascending: false }).limit(50),
  ]);
  if (ev.error || calls.error || links.error || cat.some((c) => c.error) || acts.error || mv.error) return NextResponse.json({ error: "Couldn't load this prospect." }, { status: 500 });
  const latestValue = (i: number) => (cat[i]!.data?.[0] as { value?: unknown } | undefined)?.value;
  const forecastCategory = categoryValue(latestValue(0));
  const textOf = (v: unknown) => (v && typeof v === "object" && typeof (v as { text?: unknown }).text === "string" ? ((v as { text: string }).text) : null);
  const region = textOf(latestValue(1));
  const productLine = textOf(latestValue(2));
  // 0476 (C-DEAL-13): the deal's type, the latest event (a clear included).
  const dealType = dealTypeOf(latestValue(3));
  // 0485 (C-DEAL-26): how far its contract got, the latest event (a clear included).
  const contract = contractOf(latestValue(4));
  let sessionIds = ((calls.data ?? []) as Array<{ session_id: string }>).map((c) => c.session_id);
  if (readOnly && sessionIds.length) {
    // The service role sees every call: leave out the ones hidden from this co-owner (0337's rule, the verdict consumed).
    try {
      const hidden = await hiddenFrom(createAdminClient(), sessionIds, ctx.userId);
      sessionIds = sessionIds.filter((s) => !hidden.has(s));
    } catch {
      return NextResponse.json({ error: "Couldn't load this prospect." }, { status: 500 });
    }
  }
  const taskIds = ((links.data ?? []) as Array<{ task_id: string }>).map((l) => l.task_id);
  // Review 2026-12-14: one `.in()` of every linked call passed the URL limit near 400 calls and the deal stopped opening.
  // Chunked under it; the newest-first order is restored after the chunks are joined.
  const inChunks = <T,>(label: string, ids: string[], page: (chunk: string[], f: number, t: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>) =>
    ids.length
      ? fetchAllPagedIn<T>(ids, page, { label }).then((data) => ({ data, error: null as Error | null }), (error: unknown) => ({ data: null as T[] | null, error: error instanceof Error ? error : new Error(String(error)) }))
      : Promise.resolve({ data: [] as T[], error: null as Error | null });
  const [sess, tasks] = await Promise.all([
    inChunks<{ id: string; client_label: string | null; context: string | null; started_at: string | null; outcome: string | null }>("prospect sessions", sessionIds, (chunk, f, t) =>
      db.from("coaching_sessions").select("id, client_label, context, started_at, outcome").eq("company_id", ctx.companyId).in("id", chunk).order("id", { ascending: true }).range(f, t),
    ).then((r) => ({ ...r, data: r.data ? [...r.data].sort((a, b) => String(b.started_at ?? "").localeCompare(String(a.started_at ?? ""))) : r.data })),
    inChunks<{ id: string; title: string; status: string; due_date: string | null; assignee: string | null; assignee_user_id: string | null }>("prospect tasks", taskIds, (chunk, f, t) =>
      db.from("tasks").select("id, title, status, due_date, assignee, assignee_user_id").in("id", chunk).is("deleted_at", null).order("id", { ascending: true }).range(f, t),
    ),
  ]);
  // Not "no calls, no to-dos" (2026-11-23): a failed second read would show an empty prospect.
  if (sess.error || tasks.error) {
    console.error(`[prospect] calls/to-dos read failed id=${pid}: ${(sess.error ?? tasks.error)?.message}`);
    return NextResponse.json({ error: "Couldn't load this prospect." }, { status: 500 });
  }
  // Revenue Phase 1 (0370): the deal's account and contacts. A failed read is a 500, never "no account".
  let account: { id: string; name: string } | null = null;
  let contacts: Awaited<ReturnType<typeof contactsOfDeal>> = [];
  try {
    if (p.account_id) {
      const { data: a, error: aErr } = await db.from("accounts_current").select("id, name").eq("id", p.account_id).maybeSingle();
      if (aErr) throw new AccountReadError(aErr.message);
      if (a) account = { id: String(a.id), name: (a.name as string | null) ?? "(no name)" };
    }
    contacts = await contactsOfDeal(db, pid);
  } catch (e) {
    if (!(e instanceof AccountReadError)) throw e;
    console.error(`[prospect] account/contacts read failed id=${pid}: ${e.message}`);
    return NextResponse.json({ error: "Couldn't load this prospect." }, { status: 500 });
  }
  // C-DEAL-73: which of the deal's calls (the ones this reader can see) each contact was on. Company-pinned for the
  // co-owner's service-role read. A failed read is said on the Contacts tab (null), never "on no call".
  let attendance: Record<string, Attendance> | null = {};
  const shownCalls = ((sess.data ?? []) as Array<{ id: string; started_at: string }>).map((s) => ({ id: String(s.id), startedAt: String(s.started_at) }));
  if (contacts.length && shownCalls.length) {
    // Chunked by call (review 2026-12-13): a deal with hundreds of calls put every id in one URL, past what the gateway
    // takes. Each row belongs to one call, so no row is counted twice; paged on (contact_id, session_id), unique.
    const contactIds = contacts.map((c) => c.id);
    try {
      const links = await fetchAllPagedIn<{ contact_id: string; session_id: string }>(
        shownCalls.map((c) => c.id),
        (chunk, from, to) => db.from("call_contacts_current").select("contact_id, session_id").eq("company_id", ctx.companyId).eq("linked", true).in("session_id", chunk).in("contact_id", contactIds).order("contact_id").order("session_id").range(from, to),
        { label: "deal attendance" },
      );
      attendance = dealAttendance(contactIds, shownCalls, links.map((l) => ({ contactId: String(l.contact_id), sessionId: String(l.session_id) })));
    } catch (e) {
      console.error(`[prospect] attendance read failed id=${pid}: ${e instanceof Error ? e.message : String(e)}`);
      attendance = null;
    }
  }
  // Revenue phase 9 (F26.6): the account's people heard on its calls who aren't on this deal. A failed read is said on
  // the Contacts tab (null), never "no one to suggest", and doesn't take the deal down with it.
  let suggested: Suggested[] | null = [];
  // Not for a co-owner's read-only view: suggestions read the account's other deals and calls.
  if (account && !readOnly) {
    try {
      suggested = await recommendedContacts(db, account.id, new Set(contacts.map((c) => c.id)));
    } catch (e) {
      if (!(e instanceof AccountReadError)) throw e;
      console.error(`[prospect] suggested contacts read failed id=${pid}: ${e.message}`);
      suggested = null;
    }
  }
  // Revenue phase 8 (F23.11): who made each change, for the Activity tab's field history. Names only; a failed read
  // shows "A teammate" rather than hiding the history.
  const moves = (mv.data ?? []) as Array<{ from_rep: string; to_rep: string; moved_by: string; todos_moved: number; created_at: string }>;
  const actorIds = [...new Set([
    ...((ev.data ?? []) as Array<{ actor_id: string | null }>).map((e) => e.actor_id),
    ...moves.flatMap((m) => [m.from_rep, m.to_rep, m.moved_by]),
  ].filter((x): x is string => !!x))];
  const actorsRead = actorIds.length ? await db.from("profiles").select("id, full_name").in("id", actorIds) : { data: [], error: null };
  if (actorsRead.error) console.error(`[prospect] actor names read failed id=${pid}: ${actorsRead.error.message}`);
  const actorRows = (actorsRead.data ?? []) as Array<{ id: string; full_name: string | null }>;
  // The accounts the history names, by name where the caller can see them (accounts_current's RLS); else "an account".
  const accountIds = [...new Set(((ev.data ?? []) as Array<{ kind: string; value: { account_id?: string | null } | null }>).filter((e) => e.kind === "account" && e.value?.account_id).map((e) => String(e.value!.account_id)))];
  const accountsRead = accountIds.length ? await db.from("accounts_current").select("id, name").in("id", accountIds) : { data: [], error: null };
  if (accountsRead.error) console.error(`[prospect] account names read failed id=${pid}: ${accountsRead.error.message}`);
  const accountRows = (accountsRead.data ?? []) as Array<{ id: string; name: string | null }>;
  // 0465 (C-ENG-23): who on the deal asked not to be contacted — optOut.ts's verdict, consumed. Couldn't check → null
  // per contact (the panel says so), never "fine to contact".
  const dnc = contacts.length ? await optedOutContacts(createAdminClient(), ctx.companyId, contacts.map((c) => c.id)) : new Set<string>();
  return NextResponse.json({
    prospect: p,
    account,
    contacts: contacts.map((c) => ({ ...c, doNotContact: dnc === "failed" ? null : dnc.has(c.id) })),
    history: ev.data ?? [],
    forecastCategory,
    region,
    productLine,
    dealType,
    contract,
    suggested,
    attendance,
    readOnly,
    // Revenue phase 10 (0394): the current split (null = the rep's whole deal); a failed read is said (splitFailed),
    // never shown as "no split" (JSON would drop an undefined).
    ...(await (async () => {
      const m = await splitsFor(db, [{ id: pid, repId: String(p.rep_id) }]);
      return m === null ? { split: null, splitFailed: true } : { split: m.get(pid) ?? null, splitFailed: false };
    })()),
    actors: Object.fromEntries(actorRows.map((a) => [String(a.id), a.full_name || "Unnamed teammate"])),
    accounts: Object.fromEntries(accountRows.map((a) => [String(a.id), a.name || "(no name)"])),
    calls: ((sess.data ?? []) as Array<Record<string, unknown>>).map((s) => ({
      id: String(s.id), label: s.client_label ?? null, context: s.context, startedAt: s.started_at, outcome: s.outcome ?? null,
    })),
    // C-DEAL-53: who each to-do is for — null when it is the deal's rep's (the usual case, not repeated on every line).
    todos: ((tasks.data ?? []) as Array<{ id: string; title: string; status: string | null; due_date: string | null; assignee?: string | null; assignee_user_id?: string | null }>)
      .map((t) => ({ id: String(t.id), title: t.title, due: t.due_date, status: t.status ?? "To Do", done: isTaskClosed(t.status), forName: t.assignee_user_id && String(t.assignee_user_id) !== String(p.rep_id) ? (t.assignee ?? "A teammate") : null }))
      .sort((a, b) => Number(a.done) - Number(b.done) || (a.due ?? "9999").localeCompare(b.due ?? "9999")),
    moves: moves.map((m) => ({ from: m.from_rep, to: m.to_rep, by: m.moved_by, todosMoved: m.todos_moved, at: m.created_at })),
    activities: ((acts.data ?? []) as Array<{ kind: string; occurred_at: string; source: string }>).map((a) => ({ kind: a.kind, at: a.occurred_at, source: a.source })),
  });
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ pid: string }> }) {
  const limited = rateLimit(req, { id: "remote-prospect-write", windowMs: 60_000, max: 60 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const body = await readBody(req, Body);
  if (body instanceof NextResponse) return body;
  const { pid } = await params;
  if (!UUID.test(pid)) return NextResponse.json({ error: "Prospect not found." }, { status: 404 });
  const db = callerScopedDb(req) ?? (await createClient());
  // The deal's CURRENT rep (0457: a deal can be moved), so a new to-do goes to whoever has the deal now.
  const { data: p, error: pErr } = await db.from("remote_prospects_current").select("id, rep_id, company_id").eq("id", pid).maybeSingle();
  // A failed read is not "this deal doesn't exist" (review 2026-12-14).
  if (pErr) {
    console.error(`[prospect] write-path read failed id=${pid}: ${pErr.message}`);
    return NextResponse.json({ error: "Couldn't save that change." }, { status: 500 });
  }
  if (!p) return NextResponse.json({ error: "Prospect not found." }, { status: 404 });
  // Every saved change that can move a deal's warnings (a field, a call linked, a contact added or removed, a to-do)
  // checks its at-risk agents after the reply (review round 76: only a field did, though the screen says "when the deal
  // is edited").
  const checkAtRisk = () => after(() => runAtRiskAgentsNow(createAdminClient(), { companyId: String(p.company_id), prospectId: pid }));

  if (body.action === "set") {
    const value = eventValue(body.kind, body.value);
    if (!value) return NextResponse.json({ error: "That value doesn't fit this field." }, { status: 400 });
    // 0462: a picked entry must be on the company's list now and map to the category sent — a stale form (the list
    // changed while it was open) is refused in words, never stored as a label that means something else.
    if (body.kind === "forecast_category" && typeof (value as { label?: unknown }).label === "string") {
      const { data: cl, error: clErr } = await db.from("deal_category_list_current").select("categories").maybeSingle();
      if (clErr) return NextResponse.json({ error: "Couldn't save that change." }, { status: 500 });
      const list = parseCategoryList(cl?.categories) ?? [];
      const v = value as { category: string; label: string };
      if (!list.some((c) => c.id === v.label && c.maps_to === v.category)) return NextResponse.json({ error: "That forecast category has changed. Refresh and pick again." }, { status: 409 });
    }
    // The stage before this save, so agents fire only when the stage actually changes (saving the same stage again,
    // or editing it to itself, isn't "reaching" it).
    const before = body.kind === "stage" ? await db.from("remote_prospects_current").select("status, stage_label").eq("id", pid).maybeSingle() : null;
    // 0469 (C-AI-19): the amount or close date before this save, so "the field changed" fires only on a real change.
    const watchedField = body.kind === "amount" || body.kind === "close_date" ? body.kind : null;
    const fieldBefore = watchedField ? await db.from("remote_prospects_current").select(watchedField).eq("id", pid).maybeSingle() : null;
    // The latest event of this kind before the save: the "from" of the change's fire key, so a double save of the same
    // change runs the agents once (review 2026-12-20). A failed read leaves the key off, as before.
    const watchKind = body.kind === "stage" ? "stage" : watchedField;
    const prevEvent = watchKind
      ? await db.from("remote_prospect_events_now").select("id").eq("prospect_id", pid).eq("kind", watchKind).order("id", { ascending: false }).limit(1).maybeSingle()
      : null;
    const prevId = prevEvent && !prevEvent.error ? ((prevEvent.data as { id?: number } | null)?.id ?? null) : undefined;
    const { error } = await db.from("remote_prospect_events").insert({ prospect_id: pid, company_id: p.company_id, kind: body.kind, value, actor_id: ctx.userId });
    if (error) {
      // 0482 (C-DEAL-77): the database refused the move — the stage's checklist isn't met. Its verdict is consumed, never
      // re-derived (§2.2); the open items it names are said in words.
      if (error.code === "RSG77") return NextResponse.json(await checklistRefusal(db, (value as { label?: string }).label ?? "this stage", error.details), { status: 409 });
      console.error(`[prospect] event failed id=${pid}: ${error.message}`);
      return NextResponse.json({ error: "Couldn't save that change." }, { status: 500 });
    }
    // C-AI-60 (2027-01-02): a change can turn the deal at risk now; its at-risk agents are checked after the reply, the
    // night run's rule and fire key, so the two act once between them.
    checkAtRisk();
    // Engage plan E5 (0379): a stage change runs the company's agents whose trigger it fires, after the reply.
    if (body.kind === "stage" && before && !before.error) {
      const v = value as { status?: string; label?: string };
      if (stageChanged(before.data as { status: string; stage_label: string | null } | null, { status: String(v.status ?? "open"), label: v.label ?? null })) {
        const status = String(v.status ?? "open");
        const fireKey = prevId === undefined ? undefined : changeFireKey(pid, "stage", prevId, `${status}:${v.label ?? ""}`);
        after(() => runAgentsForStage(createAdminClient(), { companyId: String(p.company_id), prospectId: pid, status, label: v.label ?? null, fireKey }));
      }
    }
    if (watchedField && fieldBefore && !fieldBefore.error) {
      const was = (fieldBefore.data as Record<string, unknown> | null)?.[watchedField] ?? null;
      const now = watchedField === "amount" ? (value as { amount: number }).amount : (value as { date?: string }).date ?? null;
      if (fieldChanged(watchedField, was, now)) {
        const fireKey = prevId === undefined ? undefined : changeFireKey(pid, watchedField, prevId, String(now ?? ""));
        after(() => runAgentsForFieldChanged(createAdminClient(), { companyId: String(p.company_id), prospectId: pid, field: watchedField, fireKey }));
      }
    }
    return NextResponse.json({ ok: true });
  }

  if (body.action === "link") {
    const { error } = await db.from("remote_prospect_calls").insert({ prospect_id: pid, session_id: body.sessionId, company_id: p.company_id, linked_by: ctx.userId });
    if (error) {
      if (error.code === "23505") return NextResponse.json({ error: "That call already belongs to a prospect." }, { status: 409 });
      // 0304: a call joins only the pipeline of the rep who took it — RLS refuses with 42501.
      if (error.code === "42501") return NextResponse.json({ error: "Only a call this prospect's rep took can be linked to it." }, { status: 403 });
      if (error.code === "23503") return NextResponse.json({ error: "That call wasn't found." }, { status: 404 });
      // Anything else is a failure, not a refusal (review 2026-12-14).
      console.error(`[prospect] link failed id=${pid}: ${error.message}`);
      return NextResponse.json({ error: "Couldn't link that call." }, { status: 500 });
    }
    // Engage plan E12 (0392): agents whose trigger is "a call is added to a deal", after the reply.
    after(() => runAgentsForCallLinked(createAdminClient(), { companyId: String(p.company_id), prospectId: pid, sessionId: body.sessionId }));
    // C-ENG-04 (Gong builder 4): an outcome the call already has runs its outcome agents now, once per call and outcome.
    after(() => fireCallOutcomeOnLink(null, { companyId: String(p.company_id), sessionId: body.sessionId }));
    checkAtRisk();
    return NextResponse.json({ ok: true });
  }

  if (body.action === "account") {
    let accountId: string | null = body.accountId ?? null;
    if (body.name) {
      const { data: id, error: fErr } = await createAdminClient().rpc("rss_account_find_or_create", { p_company: ctx.companyId, p_actor: ctx.userId, p_name: body.name });
      if (fErr || !id) {
        console.error(`[prospect] account find-or-create failed id=${pid}: ${fErr?.message ?? "no id"}`);
        return NextResponse.json({ error: "Couldn't save that account." }, { status: 500 });
      }
      accountId = String(id);
    } else if (accountId) {
      // An existing account must be one the caller can see; else it's "not found", never a confirmation it exists.
      const { data: seen, error: seenErr } = await db.from("accounts").select("id").eq("id", accountId).maybeSingle();
      if (seenErr) {
        console.error(`[prospect] account check failed id=${pid}: ${seenErr.message}`);
        return NextResponse.json({ error: "Couldn't save that account." }, { status: 500 });
      }
      if (!seen) return NextResponse.json({ error: "Account not found." }, { status: 404 });
    }
    const { error } = await db.from("remote_prospect_events").insert({ prospect_id: pid, company_id: p.company_id, kind: "account", value: { account_id: accountId }, actor_id: ctx.userId });
    if (error) {
      console.error(`[prospect] account event failed id=${pid}: ${error.message}`);
      return NextResponse.json({ error: "Couldn't save that account." }, { status: 500 });
    }
    return NextResponse.json({ ok: true, accountId });
  }

  if (body.action === "split") {
    const { error } = await db.from("deal_splits").insert({ company_id: p.company_id, prospect_id: pid, shares: body.shares.map((s) => ({ user_id: s.userId, pct: s.pct })), set_by: ctx.userId });
    if (error) {
      if (error.code === "42501") return NextResponse.json({ error: "Only the deal's rep or their manager can change its split." }, { status: 403 });
      // The database's own words for a split it refuses (0394): add up to 100, the rep included, people of this company.
      if (error.code === "23514") return NextResponse.json({ error: (error.message.match(/deal split: (.+)$/)?.[1] ?? "That split doesn't add up.").replace(/^./, (c) => c.toUpperCase()) + "." }, { status: 400 });
      console.error(`[prospect] split failed id=${pid}: ${error.message}`);
      return NextResponse.json({ error: "Couldn't save the split." }, { status: 500 });
    }
    return NextResponse.json({ ok: true });
  }
  if (body.action === "move") {
    // One authority (§2.2): rss_move_deal decides who may move (a company admin whose tree allows both reps, MFA) and
    // does the whole move in one transaction, as the caller. The route only maps its verdict to a status.
    const { data: n, error } = await db.rpc("rss_move_deal", { p_prospect: pid, p_to: body.toRep });
    if (error) {
      if (error.code === "42501") return NextResponse.json({ error: (error.message.match(/move deal: (.+)$/)?.[1] ?? "Only a company admin can move a deal").replace(/^./, (c) => c.toUpperCase()) + "." }, { status: 403 });
      if (error.code === "23514") return NextResponse.json({ error: (error.message.match(/move deal: (.+)$/)?.[1] ?? "That move isn't possible").replace(/^./, (c) => c.toUpperCase()) + "." }, { status: 409 });
      console.error(`[prospect] move failed id=${pid}: ${error.message}`);
      return NextResponse.json({ error: "Couldn't move the deal." }, { status: 500 });
    }
    return NextResponse.json({ ok: true, todosMoved: typeof n === "number" ? n : 0 });
  }
  if (body.action === "contact") {
    const { error } = await db.from("deal_contacts").insert({ prospect_id: pid, contact_id: body.contactId, company_id: p.company_id, role: body.role, actor_id: ctx.userId });
    if (error) {
      console.error(`[prospect] contact link failed id=${pid}: ${error.message}`);
      return NextResponse.json({ error: "Couldn't save that contact on this deal." }, { status: 500 });
    }
    // 0469 (C-AI-19): agents whose trigger is "a contact joins a deal", after the reply (a removal never fires).
    if (body.role !== "removed") after(() => runAgentsForContactAdded(createAdminClient(), { companyId: String(p.company_id), prospectId: pid, contactId: body.contactId, role: body.role }));
    checkAtRisk();
    return NextResponse.json({ ok: true });
  }

  // A to-do is a Task assigned to the prospect's rep — or to a teammate (C-DEAL-53) — so it shows in their Tasks and its
  // reminders work as any task's. A teammate must be in this company (read pinned to it); anyone else is refused.
  const admin = createAdminClient();
  const assigneeId = body.assigneeId ?? String(p.rep_id);
  // An active teammate only (review 2026-12-14): a removed member keeps a profile row, and the task would go to them.
  const { data: rep, error: repErr } = await admin.from("profiles").select("full_name").eq("company_id", p.company_id).eq("id", assigneeId).neq("status", "removed").maybeSingle();
  if (repErr) {
    console.error(`[prospect] to-do assignee read failed id=${pid}: ${repErr.message}`);
    return NextResponse.json({ error: "Couldn't check who the to-do is for." }, { status: 500 });
  }
  if (body.assigneeId && !rep) return NextResponse.json({ error: "That person isn't on your team." }, { status: 400 });
  // The default assignee is the deal's rep; a removed rep keeps their deals until moved, and a to-do for them would never
  // be seen (review 2026-12-14).
  // code: a page with no picker (the account page) says its own next step from this verdict (CLAUDE.md §2.2, review round 56).
  if (!rep) return NextResponse.json({ error: "This deal's rep is no longer on the team. Move the deal, or pick who the to-do is for.", code: "rep_gone" }, { status: 409 });
  // Review 2026-12-13: the task carries the deal's name and link, so it only goes to someone who can open the deal — the
  // database's own verdicts (rss_can_view_rep: the rep, an admin, a manager above the rep; rss_is_co_owner), consumed.
  if (body.assigneeId && assigneeId !== String(p.rep_id)) {
    const [view, co] = await Promise.all([
      admin.rpc("rss_can_view_rep", { viewer: assigneeId, rep: p.rep_id }),
      admin.rpc("rss_is_co_owner", { p_user: assigneeId, p_prospect: pid }),
    ]);
    if (view.error || co.error) {
      console.error(`[prospect] to-do assignee check failed id=${pid}: ${(view.error ?? co.error)?.message}`);
      return NextResponse.json({ error: "Couldn't check who can see this deal." }, { status: 500 });
    }
    if (view.data !== true && co.data !== true) return NextResponse.json({ error: "That person can't open this deal, so the to-do can't go to them. Pick someone who can, or add them to the deal's split." }, { status: 400 });
  }
  const { data: name } = await db.from("remote_prospects_current").select("name").eq("id", pid).maybeSingle();
  const { data: task, error } = await db
    .from("tasks")
    .insert({
      company_id: p.company_id,
      title: body.title,
      description: `Pipeline to-do for ${name?.name ?? "a prospect"}.\nProspect: /dashboard/remote-sales/pipeline?p=${pid}`,
      status: "To Do",
      priority: "Medium",
      due_date: body.due,
      assignee: (rep?.full_name as string | null) ?? null,
      assignee_user_id: assigneeId,
    })
    .select("id")
    .single();
  if (error || !task) {
    console.error(`[prospect] to-do failed id=${pid}: ${error?.message ?? "no row"}`);
    return NextResponse.json({ error: "Couldn't add the to-do." }, { status: 500 });
  }
  const { error: lErr } = await db.from("remote_prospect_tasks").insert({ prospect_id: pid, task_id: task.id, company_id: p.company_id, created_by: ctx.userId });
  if (lErr) {
    // Said, not swallowed: the task exists but is not on this prospect, so the pipeline would not show it; it is in Tasks.
    console.error(`[prospect] to-do link failed id=${pid}: ${lErr.message}`);
    return NextResponse.json({ error: "The to-do was made but couldn't be put on this deal. It's in Tasks.", taskId: String(task.id) }, { status: 500 });
  }
  checkAtRisk();
  return NextResponse.json({ ok: true, taskId: String(task.id) });
}

/** 0482: the words for a refused stage move — the tracker names the database said are still open (ids it named). */
async function checklistRefusal(db: SupabaseClient, label: string, details: string | null | undefined): Promise<{ error: string; missing: string[] }> {
  const ids = String(details ?? "").split(",").map((x) => x.trim()).filter((x) => UUID.test(x));
  let names: string[] = [];
  if (ids.length) {
    const { data } = await db.from("keyword_trackers").select("id, name").in("id", ids);
    names = ((data ?? []) as Array<{ name: string }>).map((t) => t.name).sort((a, b) => a.localeCompare(b));
  }
  const list = names.length ? names.join(", ") : "its checklist";
  return { error: `Before ${label}, this must be heard on one of the deal's calls: ${list}. A manager can change the checklist in the stage list.`, missing: names };
}
