"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Building2, CheckSquare, Loader2, Mail, Phone, TrendingUp, UserPlus } from "lucide-react";
import { AddContact } from "./DealAccountContacts";
import { AskCalls } from "./AskCalls";
import { AskRecord } from "./AskRecord";
import { ResearchReport } from "./ResearchReport";
import { AccountBrief } from "./DealBrief";
import { stepDeals } from "./AccountStepTodos";
import { AccountWhitespace } from "./AccountWhitespace";
import { SubjectNotes } from "./SubjectNotes";
import { AccountOnboarding } from "./AccountOnboarding";
import { AccountContactFlow } from "./AccountContactFlow";
import { activityWord } from "@/lib/coach/remote/dealActivities";
import { sendJson } from "@/lib/http/fetchJson";
import LoadFailedLine from "@/components/ui/LoadFailedLine";

/**
 * One account (revenue Phase 1, 0370; Gong F21.2 panel + F21.3 console): the name (editable), open/won/lost totals, its
 * deals, its contacts, and one timeline of calls, deal changes, to-dos and emails / messages / meetings logged from other
 * tools (0438, F4.7), newest first. Every item links to where it
 * lives (the deal in Pipeline, the call page), so the account is a hub, not a dead end.
 */
type Deal = { id: string; name: string | null; status: string; stage_label: string | null; amount: number | null; close_date: string | null; last_call_at: string | null; next_call_date: string | null };
type Contact = { id: string; name: string; title: string | null; rank: string; /** 0465: optOut.ts's verdict; null = unchecked. */ doNotContact?: boolean | null; /** C-ENG-25: the deals they are on now, open first; null = couldn't be read. */ dealIds?: string[] | null };
type Item =
  | { kind: "call"; at: string; sessionId: string; label: string | null; channel: string | null; dealId: string | null; contactIds?: string[] }
  | { kind: "deal"; at: string; dealId: string; what: string; value: Record<string, unknown> }
  | { kind: "task"; at: string; dealId: string; taskId: string; title: string; done: boolean }
  | { kind: "activity"; at: string; dealId: string; what: string; source: string };
type Data = { account: { id: string; name: string }; deals: Deal[]; dealsCapped?: boolean; contacts: Contact[]; timeline: Item[]; /** Every call read, apart from the timeline's 300 cut. */ calls?: Item[]; timelineTotal?: number; /** More call links than the page reads. */ callsCapped?: boolean };
/** The newest call links the account page reads (accounts.ts ACCOUNT_CALL_LINKS). */
const CALL_LINKS_SHOWN = 1000;

const RANK_WORD: Record<string, string> = { c_level: "C-level", vp: "VP", director: "Director", manager: "Manager", individual: "Individual" };
const day = (s: string | null) => (s ? new Date(s.length === 10 ? `${s}T12:00:00Z` : s).toLocaleDateString(undefined, { dateStyle: "medium" }) : "—");
const money = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 0 });
const STATUS: Record<string, string> = { open: "Open", won: "Won", lost: "Lost" };

function describe(i: Extract<Item, { kind: "deal" }>, dealName: string): string {
  const v = i.value ?? {};
  if (i.what === "stage") return `${dealName}: stage ${STATUS[String(v.status)] ?? String(v.status)}${v.label ? ` · ${String(v.label)}` : ""}`;
  if (i.what === "amount") return `${dealName}: amount ${money(Number(v.amount ?? 0))}`;
  if (i.what === "close_date") return `${dealName}: expected close ${v.date ? day(String(v.date)) : "cleared"}`;
  return `${dealName}: next call ${v.date ? day(String(v.date)) : "cleared"}`;
}

/**
 * The timeline items a set of filters keeps (pure). A person keeps only the calls they were linked to — the other
 * kinds aren't tied to one person. Dates are whole days in the viewer's own calendar, inclusive at both ends.
 */
export function filterTimeline(items: Item[], f: { kind: "all" | Item["kind"]; onlyDeal: string; person: string; fromDay: string; toDay: string }): Item[] {
  const localDay = (iso: string) => {
    const t = new Date(iso);
    return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`;
  };
  return items.filter((i) => {
    if (f.kind !== "all" && i.kind !== f.kind) return false;
    if (f.onlyDeal && i.dealId !== f.onlyDeal) return false;
    if (f.person && !(i.kind === "call" && (i.contactIds ?? []).includes(f.person))) return false;
    const dd = localDay(i.at);
    if (f.fromDay && dd < f.fromDay) return false;
    if (f.toDay && dd > f.toDay) return false;
    return true;
  });
}

export function RemoteAccount({ id }: { id: string }) {
  const [d, setD] = useState<Data | null>(null);
  const [state, setState] = useState<"loading" | "ok" | "missing" | "failed">("loading");
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState("");
  const [adding, setAdding] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  // Timeline filters (revenue Phase 12a; Gong F21.2): what kind, and which deal.
  const [kind, setKind] = useState<"all" | "call" | "deal" | "task" | "activity">("all");
  const [onlyDeal, setOnlyDeal] = useState<string>("");
  // C-ACCT-17 (Gong: "filter interactions by specific people"): only the calls a person was on, and a date range.
  const [person, setPerson] = useState<string>("");
  const [fromDay, setFromDay] = useState("");
  const [toDay, setToDay] = useState("");

  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/coach/remote/accounts/${id}`, { cache: "no-store" });
      if (r.status === 404) return setState("missing");
      if (!r.ok) return setState("failed");
      setD((await r.json()) as Data);
      setState("ok");
    } catch {
      setState("failed");
    }
  }, [id]);
  useEffect(() => {
    void load();
  }, [load]);

  const rename = async () => {
    setMsg(null);
    const r = await sendJson(`/api/coach/remote/accounts/${id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: name.trim() }) });
    const j = r.j as { error?: string };
    if (!r.ok) { if (r.unknown) await load(); return setMsg(j.error ?? "Couldn't rename this account."); }
    setRenaming(false);
    await load();
  };

  if (state === "loading") return <p className="flex items-center gap-2 text-xs text-muted"><Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> Loading…</p>;
  if (state === "missing") return <p className="text-xs text-secondary">This account doesn&apos;t exist or isn&apos;t one you can open. <Link href="/dashboard/remote-sales/accounts" className="text-primary underline-offset-2 hover:underline">Back to accounts</Link></p>;
  if (!d) return <LoadFailedLine onRetry={() => load()} className="text-xs text-secondary">Couldn&apos;t load this account.</LoadFailedLine>;

  const dealName = new Map(d.deals.map((x) => [x.id, x.name ?? "A deal"]));
  // A won or lost deal is named with its status in the flow picker (review round 54), so nobody takes it for an open one.
  const dealStatus = new Map(d.deals.map((x) => [x.id, x.status]));
  const flowDealName = (id: string) => {
    const st = dealStatus.get(id);
    return `${dealName.get(id) ?? "A deal"}${st && st !== "open" ? ` (${STATUS[st]?.toLowerCase() ?? st})` : ""}`;
  };
  // The account's calls are read apart from the timeline's newest-300 cut (review 2026-12-20): calls only, or one person's
  // calls, come from that list, so a run of logged emails can't push them off the page, Ask or the person filter.
  const callItems = d.calls ?? d.timeline.filter((i) => i.kind === "call");
  const callsOnly = kind === "call" || !!person;
  const shownTimeline = filterTimeline(callsOnly ? callItems : d.timeline, { kind, onlyDeal, person, fromDay, toDay });
  const cut = !callsOnly && (d.timelineTotal ?? d.timeline.length) > d.timeline.length;
  // People to filter by: this account's contacts who were on at least one of its calls.
  const onCalls = new Set(callItems.flatMap((i) => (i.kind === "call" ? i.contactIds ?? [] : [])));
  const callPeople = d.contacts.filter((c) => onCalls.has(c.id));
  const open = d.deals.filter((x) => x.status === "open");
  const totals = { open: open.length, openAmount: open.reduce((s, x) => s + Number(x.amount ?? 0), 0), won: d.deals.filter((x) => x.status === "won").length, lost: d.deals.filter((x) => x.status === "lost").length };

  return (
    <div className="space-y-4">
      {/* A reload after a rename or a new deal that fails keeps the account shown and says so. */}
      {state === "failed" && <LoadFailedLine onRetry={() => load()} className="text-xs text-amber-700 dark:text-amber-300">The last refresh did not finish. What is shown is from the last load and may be out of date.</LoadFailedLine>}
      <Link href="/dashboard/remote-sales/accounts" className="inline-flex items-center gap-1 text-xs text-secondary hover:text-primary"><ArrowLeft className="h-3.5 w-3.5" aria-hidden /> Accounts</Link>
      <header className="rounded-xl border border-default bg-surface p-4">
        {renaming ? (
          <div className="flex flex-wrap gap-2">
            <input autoFocus value={name} onChange={(e) => setName(e.currentTarget.value)} maxLength={120} aria-label="Account name" className="min-w-0 flex-1 rounded-lg border border-default bg-base px-2 py-1 text-sm text-primary" />
            <button type="button" disabled={!name.trim()} onClick={() => void rename()} className="rounded-lg border border-default px-2 py-1 text-xs text-primary disabled:opacity-50">Save</button>
            <button type="button" onClick={() => setRenaming(false)} className="px-2 text-xs text-muted hover:text-primary">Cancel</button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="flex items-center gap-1.5 text-base font-semibold text-primary"><Building2 className="h-4 w-4 text-brand" aria-hidden /> {d.account.name}</h2>
            <button type="button" onClick={() => { setName(d.account.name); setRenaming(true); }} className="text-[11px] text-secondary underline-offset-2 hover:text-primary hover:underline">Rename</button>
          </div>
        )}
        {msg && <p role="status" className="mt-1 text-xs text-amber-700 dark:text-amber-300">{msg}</p>}
        <dl className="mt-3 grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
          <div><dt className="text-muted">Open deals</dt><dd className="text-sm font-semibold tabular-nums text-primary">{totals.open}</dd></div>
          <div><dt className="text-muted">Open amount</dt><dd className="text-sm font-semibold tabular-nums text-primary">{totals.openAmount ? money(totals.openAmount) : "—"}</dd></div>
          <div><dt className="text-muted">Won</dt><dd className="text-sm font-semibold tabular-nums text-primary">{totals.won}</dd></div>
          <div><dt className="text-muted">Lost</dt><dd className="text-sm font-semibold tabular-nums text-primary">{totals.lost}</dd></div>
        </dl>
        {d.dealsCapped && <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">This account has more than {d.deals.length} deals. These figures and the list below cover the {d.deals.length} newest.</p>}
      </header>

      <section aria-label="Account brief" className="rounded-xl border border-default bg-surface p-4">
        {/* C-CS-13 2026-12-26: a next step becomes a to-do on one of the account's deals, open first (the page's own read, no second one). */}
        <AccountBrief accountId={id} deals={stepDeals(d.deals)} />
      </section>
      {/* C-AI-31 / C-AI-11: a deeper research report from the account's calls and its record, saved on the account. */}
      <ResearchReport subject="account" id={id} />
      {/* C-CS-08: a won customer's onboarding checklist (0541); hidden before the first win. */}
      <AccountOnboarding accountId={id} />
      {/* RSS Phase 16a (F12.1): search this account's calls with every other filter. */}
      <Link href={`/dashboard/remote-sales/search?account=${id}`} className="self-start text-xs text-brand underline-offset-2 hover:underline">
        Search this account&apos;s calls
      </Link>

      {/* C-AI-36 (2026-12-26): with no calls, Ask reads the account's record alone instead of not being offered. */}
      {!callItems.some((i) => i.kind === "call") && <AskRecord subject={{ kind: "account", id, name: d.account.name }} />}
      <AskCalls
        title="Ask about this account"
        calls={callItems.filter((i): i is Extract<Item, { kind: "call" }> => i.kind === "call").map((i) => ({ sessionId: i.sessionId, label: `${day(i.at)}${i.label ? ` · ${i.label}` : ""}`, at: i.at }))}
        starters={["What does this account care about most?", "What objections keep coming up?", "Who are the people we talk to, and what do they want?"]}
        accountId={id}
        onDemand
      />

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,20rem)]">
        <section aria-label="Timeline" className="rounded-xl border border-default bg-surface p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-primary">Timeline</h3>
            {(d.timeline.length > 0 || callItems.length > 0) && (
              <div className="flex flex-wrap items-center gap-1 text-[11px]" role="group" aria-label="Show">
                {([["all", "All"], ["call", "Calls"], ["activity", "Emails & messages"], ["deal", "Deal changes"], ["task", "To-dos"]] as const).map(([k, w]) => (
                  <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)} className={`rounded-full border px-2 py-0.5 ${kind === k ? "border-brand text-primary" : "border-default text-secondary hover:text-primary"}`}>{w}</button>
                ))}
                {callPeople.length > 0 && (
                  <select value={person} onChange={(e) => setPerson(e.currentTarget.value)} aria-label="Which person" title="Only the calls this person was on" className="rounded-lg border border-default bg-base px-1.5 py-0.5 text-primary">
                    <option value="">Everyone</option>
                    {callPeople.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                )}
                <input type="date" value={fromDay} max={toDay || undefined} onChange={(e) => setFromDay(e.currentTarget.value)} aria-label="From date" className="rounded-lg border border-default bg-base px-1.5 py-0.5 text-primary" />
                <input type="date" value={toDay} min={fromDay || undefined} onChange={(e) => setToDay(e.currentTarget.value)} aria-label="To date" className="rounded-lg border border-default bg-base px-1.5 py-0.5 text-primary" />
                {d.deals.length > 1 && (
                  <select value={onlyDeal} onChange={(e) => setOnlyDeal(e.currentTarget.value)} aria-label="Which deal" className="rounded-lg border border-default bg-base px-1.5 py-0.5 text-primary">
                    <option value="">Every deal</option>
                    {d.deals.map((x) => <option key={x.id} value={x.id}>{x.name ?? "A deal"}</option>)}
                  </select>
                )}
              </div>
            )}
          </div>
          {d.timeline.length === 0 && callItems.length === 0 ? (
            <p className="mt-2 text-xs text-secondary">Nothing yet. Link calls to this account&apos;s deals (open a call, then “Add to pipeline”) and they&apos;ll appear here.</p>
          ) : (
            <ol className="mt-2 space-y-2">
              {shownTimeline.length === 0 && <li className="text-xs text-secondary">Nothing matches{onlyDeal ? " on this deal" : ""}{person ? " with this person" : ""}{fromDay || toDay ? " in these dates" : ""}.</li>}
              {cut && <li className="text-[11px] text-muted">Showing this account&apos;s newest {d.timeline.length} of {d.timelineTotal} items{fromDay || toDay ? ", so older dates may be missing here" : ""}. {d.callsCapped ? `Calls shows the newest ${CALL_LINKS_SHOWN}; search calls above to reach further back.` : "Pick Calls to see every call, or search calls above to reach further back."}</li>}
              {callsOnly && d.callsCapped && <li className="text-[11px] text-muted">The newest {CALL_LINKS_SHOWN} calls on this account&apos;s deals. Search calls above to reach older ones.</li>}
              {person && shownTimeline.length > 0 && <li className="text-[11px] text-muted">Calls this person was on. Emails, deal changes and to-dos are not tied to one person, so they are hidden.</li>}
              {shownTimeline.map((i, n) => (
                <li key={`${i.kind}-${n}`} className="flex gap-2 text-xs">
                  <span className="mt-0.5 text-muted" aria-hidden>
                    {i.kind === "call" ? <Phone className="h-3.5 w-3.5" /> : i.kind === "task" ? <CheckSquare className="h-3.5 w-3.5" /> : i.kind === "activity" ? <Mail className="h-3.5 w-3.5" /> : <TrendingUp className="h-3.5 w-3.5" />}
                  </span>
                  <span className="min-w-0">
                    {i.kind === "call" ? (
                      <Link href={`/dashboard/remote-sales/calls/${i.sessionId}`} className="text-primary hover:underline">
                        {i.channel === "video" ? "Video call" : "Phone call"}{i.label ? ` · ${i.label}` : ""}{i.dealId ? ` · ${dealName.get(i.dealId) ?? "a deal"}` : ""}
                      </Link>
                    ) : i.kind === "activity" ? (
                      <Link href={`/dashboard/remote-sales/pipeline?p=${i.dealId}`} className="text-primary hover:underline">{activityWord(i.what)} · {dealName.get(i.dealId) ?? "A deal"} <span className="text-muted">· from {i.source}</span></Link>
                    ) : i.kind === "task" ? (
                      <Link href={`/dashboard/remote-sales/pipeline?p=${i.dealId}`} className={i.done ? "text-muted line-through hover:underline" : "text-primary hover:underline"}>To-do: {i.title}</Link>
                    ) : (
                      <Link href={`/dashboard/remote-sales/pipeline?p=${i.dealId}`} className="text-primary hover:underline">{describe(i, dealName.get(i.dealId) ?? "A deal")}</Link>
                    )}
                    <span className="block text-[11px] text-muted">{day(i.at)}</span>
                  </span>
                </li>
              ))}
            </ol>
          )}
        </section>

        <div className="space-y-4">
          <section aria-label="Deals" className="rounded-xl border border-default bg-surface p-4">
            <h3 className="text-sm font-semibold text-primary">Deals</h3>
            {d.deals.length === 0 ? <p className="mt-2 text-xs text-secondary">No deals on this account.</p> : (
              <ul className="mt-2 space-y-1.5">
                {d.deals.map((x) => (
                  <li key={x.id} className="text-xs">
                    <Link href={`/dashboard/remote-sales/pipeline?p=${x.id}`} className="font-medium text-primary hover:underline">{x.name ?? "Unnamed deal"}</Link>
                    <span className="block text-[11px] text-muted">
                      {[STATUS[x.status] ?? x.status, x.stage_label, x.amount != null ? money(Number(x.amount)) : null, x.close_date ? `close ${day(x.close_date)}` : null].filter(Boolean).join(" · ")}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* C-ACCT-22: the company's product lines this account hasn't bought yet. */}
          <AccountWhitespace accountId={d.account.id} />

          <section aria-label="Contacts" className="rounded-xl border border-default bg-surface p-4">
            <h3 className="text-sm font-semibold text-primary">Contacts</h3>
            {d.contacts.length === 0 && <p className="mt-2 text-xs text-secondary">No contacts on this account yet.</p>}
            <ul className="mt-2 space-y-1">
              {d.contacts.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center gap-1.5 text-xs">
                  <Link href={`/dashboard/remote-sales/contacts/${c.id}`} className="text-primary hover:underline">{c.name}</Link>
                  {c.title && <span className="text-muted">{c.title}</span>}
                  {RANK_WORD[c.rank] && <span className="rounded-full bg-brand/10 px-1.5 py-0.5 text-[10px] text-primary">{RANK_WORD[c.rank]}</span>}
                  {c.doNotContact === true && <span className="rounded-full border border-amber-500/40 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">Do not contact</span>}
                  {/* 0465: null = the opt-out check failed — say so, never let an unchecked contact read as contactable (same as DealAccountContacts). */}
                  {c.doNotContact === null && <span className="text-[10px] text-muted">couldn&apos;t check contact preference</span>}
                  {/* C-ENG-25 (2026-12-26): into a flow from here, on a deal they are on (won and lost too, with the status
                      named, review round 54); never for someone who asked not to be contacted or whose preference couldn't be
                      checked. */}
                  {c.dealIds === null && <span className="text-[10px] text-muted">couldn&apos;t check their deals</span>}
                  {c.doNotContact === false && (c.dealIds ?? []).length > 0 && (
                    <AccountContactFlow contactId={c.id} contactName={c.name} deals={(c.dealIds ?? []).map((x) => ({ id: x, name: flowDealName(x) }))} />
                  )}
                </li>
              ))}
            </ul>
            {d.contacts.some((c) => c.doNotContact === false && Array.isArray(c.dealIds) && c.dealIds.length === 0) && (
              <p className="mt-1 text-[11px] text-muted">
                {d.deals.length ? "To put someone else in a flow, add them to one of this account's deals first." : "Flows run on a deal: add a deal for this account to put its people in a flow."}
              </p>
            )}
            {adding ? (
              <AddContact
                accountId={d.account.id}
                withRole={false}
                // Review 2026-12-20: the search lists people NOT on this account (those are excluded), so picking one moves
                // them here — a contact_events "account" fact, through the contact route (its policy is the gate) — instead
                // of closing as "already here" with nothing changed.
                pickLabel="Add to this account"
                onPicked={async (contactId) => {
                  const r = await fetch(`/api/coach/remote/contacts/${contactId}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: "account", value: d.account.id }) }).catch(() => null);
                  const j = (r ? await r.json().catch(() => ({})) : {}) as { error?: string };
                  if (!r?.ok) throw new Error(j.error ?? "Couldn't add them to this account.");
                  setAdding(false);
                  await load();
                }}
                onCreated={async () => { setAdding(false); await load(); }}
                onError={setMsg}
                onCancel={() => setAdding(false)}
                exclude={new Set(d.contacts.map((c) => c.id))}
              />
            ) : (
              <button type="button" onClick={() => setAdding(true)} className="mt-2 inline-flex items-center gap-1 text-[11px] text-secondary underline-offset-2 hover:text-primary hover:underline">
                <UserPlus className="h-3.5 w-3.5" aria-hidden /> Add a contact
              </button>
            )}
          </section>

          {/* C-ACCT-21: notes the team shares on the account (0503) — anyone who can see the account reads and adds them. */}
          <section aria-label="Notes" className="rounded-xl border border-default bg-surface p-4">
            <h3 className="mb-2 text-sm font-semibold text-primary">Notes</h3>
            <SubjectNotes subject="account" id={d.account.id} />
          </section>
        </div>
      </div>
    </div>
  );
}
