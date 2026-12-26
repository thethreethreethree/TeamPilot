"use client";

import { DialPanel } from "@/components/remote-sales/DialPanel";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Building2, Loader2, Pencil, Phone, TrendingUp, User } from "lucide-react";
import { SubjectNotes } from "./SubjectNotes";
import { ContactFlows } from "./ContactFlows";
import { AskCalls } from "./AskCalls";
import { AskRecord } from "./AskRecord";
import { ContactBrief } from "./DealBrief";
import { PERSONA_FEW_CALLS, PersonaResearch } from "./PersonaResearch";
import { sendJson } from "@/lib/http/fetchJson";
import LoadFailedLine from "@/components/ui/LoadFailedLine";

/**
 * One contact (gap C-ACCT-13; Gong's contact page): name, title, email and phone (each editable, as an event), their
 * account, the deals they're on with their role, one timeline — calls they were on, joining or leaving a deal, and
 * changes to their details — and notes (0464). Every item links to where it lives, so the contact is a hub, not a dead
 * end.
 */
type Item =
  | { kind: "call"; at: string; sessionId: string; label: string | null; channel: string | null }
  | { kind: "deal"; at: string; dealId: string; role: string }
  | { kind: "change"; at: string; what: "name" | "title" | "account" | "email" | "phone" | "do_not_contact" };
type Data = {
  contact: { id: string; name: string; title: string | null; rank: string; email: string | null; phone: string | null };
  account: { id: string; name: string } | null;
  deals: Array<{ id: string; name: string | null; status: string; stage: string | null; amount: number | null; closeDate: string | null; role: string }>;
  dealNames: Record<string, string>;
  timeline: Item[];
  /** Every call read, apart from the timeline's 300 cut (review 2026-12-20); older replies lack it. */
  calls?: Array<Extract<Item, { kind: "call" }>>;
  /** Timeline items before the 300 cut. */
  timelineTotal?: number;
  /** 0465 (C-ENG-23): flag = the contact's own toggle; optedOut = the verdict (flag or a flow's opt-out), null = unchecked. */
  doNotContact?: { flag: { on: boolean; at: string } | null; optedOut: boolean | null };
};
type Field = "name" | "title" | "email" | "phone";

const RANK_WORD: Record<string, string> = { c_level: "C-level", vp: "VP", director: "Director", manager: "Manager", individual: "Individual" };
const FIELD_WORD: Record<Field | "account" | "do_not_contact", string> = { name: "Name", title: "Title", email: "Email", phone: "Phone", account: "Account", do_not_contact: "Do-not-contact" };
const STATUS: Record<string, string> = { open: "Open", won: "Won", lost: "Lost" };
const day = (s: string | null) => (s ? new Date(s.length === 10 ? `${s}T12:00:00Z` : s).toLocaleDateString(undefined, { dateStyle: "medium" }) : "—");
const money = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 0 });
// accounts.ts ROLE_LABEL's words (that module reads the database, so it isn't imported into the browser).
const ROLE_WORD: Record<string, string> = { decision_maker: "Decision maker", champion: "Champion", user: "User", other: "Other" };
const roleWord = (r: string) => (r === "removed" ? "Taken off" : ROLE_WORD[r] ?? "On the deal");

export function RemoteContact({ id }: { id: string }) {
  const [d, setD] = useState<Data | null>(null);
  const [state, setState] = useState<"loading" | "ok" | "missing" | "failed">("loading");
  const [editing, setEditing] = useState<Field | null>(null);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  // A saved change whose refresh failed: the page says so with Try again, which reads it again (2026-12-24 sweep; it said
  // "refresh to see the change", which reloaded the whole page).
  const [refreshFailed, setRefreshFailed] = useState(false);
  const [kind, setKind] = useState<"all" | Item["kind"]>("all");

  // `after` = the refresh that follows a saved change (review 2026-12-20): if only that refresh fails, the page keeps what
  // it shows and says the change was saved, rather than turning into "Couldn't load this contact".
  const load = useCallback(async (after = false) => {
    const failed = () => (after ? setRefreshFailed(true) : setState("failed"));
    try {
      const r = await fetch(`/api/coach/remote/contacts/${id}`, { cache: "no-store" });
      if (r.status === 404) return setState("missing");
      if (!r.ok) return failed();
      setD((await r.json()) as Data);
      setState("ok");
      setRefreshFailed(false);
    } catch {
      failed();
    }
  }, [id]);
  useEffect(() => {
    void load();
  }, [load]);

  const save = async () => {
    if (!editing) return;
    setBusy(true);
    setMsg(null);
    try {
      const v = value.trim();
      // A cleared title, email or phone is null; a name can't be cleared (the route refuses it).
      // sendJson (review 2026-12-20): a dropped connection is a message, not an unhandled rejection that showed nothing.
      const r = await sendJson(`/api/coach/remote/contacts/${id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: editing, value: v || (editing === "name" ? "" : null) }) });
      const j = r.j as { error?: string };
      if (!r.ok) { if (r.unknown) await load(true); return setMsg(r.status === 400 ? `That ${FIELD_WORD[editing].toLowerCase()} doesn't look right.` : j.error ?? "Couldn't save that change."); }
      setEditing(null);
      await load(true);
    } finally {
      setBusy(false);
    }
  };

  const setDnc = async (on: boolean) => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await sendJson(`/api/coach/remote/contacts/${id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: "do_not_contact", value: on }) });
      const j = r.j as { error?: string };
      if (!r.ok) { if (r.unknown) await load(true); return setMsg(j.error ?? "Couldn't save that change."); }
      await load(true);
    } finally {
      setBusy(false);
    }
  };

  if (state === "loading") return <p className="flex items-center gap-2 text-xs text-muted"><Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> Loading…</p>;
  if (state === "missing") return <p className="text-xs text-secondary">This contact doesn&apos;t exist or isn&apos;t one you can open. <Link href="/dashboard/remote-sales/accounts" className="text-primary underline-offset-2 hover:underline">Back to accounts</Link></p>;
  if (state === "failed" || !d) return <LoadFailedLine onRetry={() => load()} className="text-xs text-secondary">Couldn&apos;t load this contact.</LoadFailedLine>;

  const c = d.contact;
  // The calls come from their own list (review 2026-12-20), so many recent edits can't push them out of Calls, the brief
  // or Ask the way they could out of the 300-item timeline.
  const callItems = d.calls ?? d.timeline.filter((i): i is Extract<Item, { kind: "call" }> => i.kind === "call");
  const shown = kind === "call" ? callItems : d.timeline.filter((i) => kind === "all" || i.kind === kind);
  const calls = callItems.map((i) => ({ sessionId: i.sessionId, label: `${day(i.at)}${i.label ? ` · ${i.label}` : ""}` }));
  const fieldRow = (f: Field, current: string | null) => (
    <div key={f} className="flex flex-wrap items-center gap-2 text-xs">
      <span className="w-14 text-muted">{FIELD_WORD[f]}</span>
      {editing === f ? (
        <>
          <input autoFocus value={value} onChange={(e) => setValue(e.currentTarget.value)} maxLength={f === "email" ? 254 : f === "phone" ? 30 : 80} aria-label={FIELD_WORD[f]} type={f === "email" ? "email" : f === "phone" ? "tel" : "text"} className="min-w-0 flex-1 rounded-lg border border-default bg-base px-2 py-1 text-xs text-primary" />
          <button type="button" disabled={busy || (f === "name" && !value.trim())} onClick={() => void save()} className="rounded-lg border border-default px-2 py-1 text-xs text-primary disabled:opacity-50">Save</button>
          <button type="button" onClick={() => { setEditing(null); setMsg(null); }} className="px-1 text-xs text-muted hover:text-primary">Cancel</button>
        </>
      ) : (
        <>
          <span className={current ? "text-primary" : "text-muted"}>{current || "—"}</span>
          <button type="button" onClick={() => { setEditing(f); setValue(current ?? ""); setMsg(null); }} aria-label={`Edit ${FIELD_WORD[f].toLowerCase()}`} className="text-muted hover:text-primary"><Pencil className="h-3 w-3" aria-hidden /></button>
        </>
      )}
    </div>
  );

  return (
    <div className="space-y-4">
      <Link href={d.account ? `/dashboard/remote-sales/accounts/${d.account.id}` : "/dashboard/remote-sales/accounts"} className="inline-flex items-center gap-1 text-xs text-secondary hover:text-primary">
        <ArrowLeft className="h-3.5 w-3.5" aria-hidden /> {d.account ? d.account.name : "Accounts"}
      </Link>
      <header className="space-y-2 rounded-xl border border-default bg-surface p-4">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="flex items-center gap-1.5 text-base font-semibold text-primary"><User className="h-4 w-4 text-brand" aria-hidden /> {c.name}</h2>
          {RANK_WORD[c.rank] && <span className="rounded-full bg-brand/10 px-1.5 py-0.5 text-[10px] text-primary">{RANK_WORD[c.rank]}</span>}
          {d.account && (
            <Link href={`/dashboard/remote-sales/accounts/${d.account.id}`} className="inline-flex items-center gap-1 text-xs text-secondary hover:text-primary hover:underline"><Building2 className="h-3.5 w-3.5" aria-hidden /> {d.account.name}</Link>
          )}
        </div>
        <div className="space-y-1">
          {fieldRow("name", c.name)}
          {fieldRow("title", c.title)}
          {fieldRow("email", c.email)}
          {fieldRow("phone", c.phone)}
        </div>
        {/* Dial from EloState (D13): only once the do-not-contact check came back clear (an opted-out contact, or a check
            that failed, gets no button). The call joins the deal only when there is exactly one open deal to put it on. */}
        {c.phone && d.doNotContact?.optedOut === false && (() => {
          const open = d.deals.filter((x) => x.status === "open");
          return <DialPanel embedded={{ to: c.phone, label: c.name, dealId: open.length === 1 ? open[0]!.id : null }} />;
        })()}
        {/* 0465 (C-ENG-23): the verdict is shown as it is; the toggle is only the contact's own flag. */}
        {(() => {
          const dnc = d.doNotContact;
          const flagOn = dnc?.flag?.on === true;
          return (
            <div className="flex flex-wrap items-center gap-2 border-t border-default pt-2 text-xs">
              {dnc?.optedOut === true ? (
                <span className="rounded-full border border-amber-500/40 px-2 py-0.5 font-semibold text-amber-700 dark:text-amber-300">Do not contact</span>
              ) : dnc?.optedOut === null ? (
                <span role="alert" className="text-muted">Couldn&apos;t check whether {c.name} asked not to be contacted.</span>
              ) : (
                <span className="text-muted">Can be contacted</span>
              )}
              {dnc?.optedOut === true && !flagOn && <span className="text-muted">They opted out in a flow.</span>}
              {flagOn ? (
                <button type="button" disabled={busy} onClick={() => void setDnc(false)} className="text-[11px] text-secondary underline-offset-2 hover:text-primary hover:underline">Clear do-not-contact (managers)</button>
              ) : (
                <button type="button" disabled={busy} onClick={() => void setDnc(true)} className="text-[11px] text-secondary underline-offset-2 hover:text-primary hover:underline">Mark do not contact</button>
              )}
            </div>
          );
        })()}
        {msg && <p role="alert" className="text-xs text-amber-700 dark:text-amber-300">{msg}</p>}
        {refreshFailed && (
          <LoadFailedLine onRetry={() => load(true)} className="text-xs text-amber-700 dark:text-amber-300">
            Saved. Couldn&apos;t refresh this page, so the change is not shown yet.
          </LoadFailedLine>
        )}
      </header>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,20rem)]">
        <section aria-label="Timeline" className="rounded-xl border border-default bg-surface p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-primary">Timeline</h3>
            {(d.timeline.length > 0 || callItems.length > 0) && (
              <div className="flex flex-wrap items-center gap-1 text-[11px]" role="group" aria-label="Show">
                {([["all", "All"], ["call", "Calls"], ["deal", "Deals"], ["change", "Details"]] as const).map(([k, w]) => (
                  <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)} className={`rounded-full border px-2 py-0.5 ${kind === k ? "border-brand text-primary" : "border-default text-secondary hover:text-primary"}`}>{w}</button>
                ))}
              </div>
            )}
          </div>
          {(d.timelineTotal ?? 0) > d.timeline.length && kind !== "call" && (
            <p role="status" className="mt-1 text-[11px] text-muted">Showing the newest {d.timeline.length} of {d.timelineTotal}. Calls lists every call.</p>
          )}
          {d.timeline.length === 0 && callItems.length === 0 ? (
            <p className="mt-2 text-xs text-secondary">Nothing yet. Add {c.name} to a deal or a call and it will show here.</p>
          ) : (
            <ol className="mt-2 space-y-2">
              {shown.length === 0 && <li className="text-xs text-secondary">Nothing of that kind.</li>}
              {shown.map((i, n) => (
                <li key={`${i.kind}-${n}`} className="flex gap-2 text-xs">
                  <span className="mt-0.5 text-muted" aria-hidden>
                    {i.kind === "call" ? <Phone className="h-3.5 w-3.5" /> : i.kind === "deal" ? <TrendingUp className="h-3.5 w-3.5" /> : <Pencil className="h-3.5 w-3.5" />}
                  </span>
                  <span className="min-w-0">
                    {i.kind === "call" ? (
                      <Link href={`/dashboard/remote-sales/calls/${i.sessionId}`} className="text-primary hover:underline">{i.channel === "video" ? "Video call" : "Phone call"}{i.label ? ` · ${i.label}` : ""}</Link>
                    ) : i.kind === "deal" ? (
                      <Link href={`/dashboard/remote-sales/pipeline?p=${i.dealId}`} className="text-primary hover:underline">
                        {i.role === "removed" ? "Taken off" : `${roleWord(i.role)} on`} {d.dealNames[i.dealId] ?? "a deal"}
                      </Link>
                    ) : (
                      <span className="text-primary">{FIELD_WORD[i.what]} changed</span>
                    )}
                    <span className="block text-[11px] text-muted">{day(i.at)}</span>
                  </span>
                </li>
              ))}
            </ol>
          )}
        </section>

        {/* C-AI-36: Ask about this person, over the calls they were on (the account and deal Ask's box, scoped to them).
            The calls are the timeline's, so it reads only what this viewer can already open. Gong builder 4: with their
            record too — the deals they are on and what was logged with them, read as this viewer (contactId). */}
        {calls.length > 0 && (
          <div className="space-y-4 lg:col-span-2 lg:row-start-2">
            {/* C-AI-02: a brief on this person from the calls they were on — written when asked, never saved. */}
            <ContactBrief contactId={c.id} name={c.name} />
            <AskCalls
              title={`Ask about ${c.name}`}
              calls={calls}
              starters={[`What does ${c.name} care about most?`, `What has ${c.name} objected to or worried about?`, `What did we promise ${c.name}, and did we do it?`, `Where do ${c.name}'s deals stand, and what is the next step with them?`]}
              onDemand
              contactId={c.id}
            />
          </div>
        )}
        {/* C-AI-36 (2026-12-26): no calls with them yet, so Ask reads their record alone instead of not being offered. */}
        {calls.length === 0 && (
          <div className="space-y-4 lg:col-span-2 lg:row-start-2">
            <AskRecord subject={{ kind: "contact", id: c.id, name: c.name }} />
          </div>
        )}

        <div className="space-y-4">
          {/* C-ACCT-12: for someone with few or no calls, what people with the same title raised on your own calls. */}
          {callItems.length < PERSONA_FEW_CALLS && <PersonaResearch contactId={c.id} name={c.name} account={d.account?.name ?? null} />}
          <section aria-label="Deals" className="rounded-xl border border-default bg-surface p-4">
            <h3 className="text-sm font-semibold text-primary">Deals</h3>
            {d.deals.length === 0 ? <p className="mt-2 text-xs text-secondary">Not on any deal you can see.</p> : (
              <ul className="mt-2 space-y-1.5">
                {d.deals.map((x) => (
                  <li key={x.id} className="text-xs">
                    <Link href={`/dashboard/remote-sales/pipeline?p=${x.id}`} className="font-medium text-primary hover:underline">{x.name ?? "Unnamed deal"}</Link>
                    <span className="block text-[11px] text-muted">
                      {[roleWord(x.role), STATUS[x.status] ?? x.status, x.stage, x.amount != null ? money(x.amount) : null, x.closeDate ? `close ${day(x.closeDate)}` : null].filter(Boolean).join(" · ")}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
          {/* C-ENG-44: their flows and the step each is at (the to-do). */}
          <ContactFlows contactId={c.id} />
          <section aria-label="Notes" className="rounded-xl border border-default bg-surface p-4">
            <h3 className="mb-2 text-sm font-semibold text-primary">Notes</h3>
            <SubjectNotes subject="contact" id={c.id} />
          </section>
        </div>
      </div>
    </div>
  );
}
