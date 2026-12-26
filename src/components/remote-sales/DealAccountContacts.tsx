"use client";

import type { Attendance } from "@/lib/coach/remote/revenue/dealAttendance";
import { buyingCommittee } from "@/lib/coach/remote/revenue/buyingCommittee";
import { OffDealFlows } from "./OffDealFlows";
import { useEffect, useRef, useState } from "react";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import Link from "next/link";
import { Building2, UserPlus, X } from "lucide-react";
import { errorText } from "@/lib/http/errorText";
import { namingSignedOut } from "@/lib/http/signedOut";
import { sendJson } from "@/lib/http/fetchJson";

/**
 * A deal's account and contacts (revenue Phase 1, 0370; Gong F20.3 Contacts tab). Inside the Pipeline deal panel.
 *   · Account: pick one of the accounts the caller can see, or type a name (found or made by the company-wide key, so
 *     "Acme Inc." and "acme inc" are one account), or none. It links to the account page.
 *   · Contacts: the people on the deal with a role; add an existing contact of the account or a new one; remove.
 * Every change is an event through /api/coach/remote/prospects/:id; the panel reloads from the server after each.
 */
export type DealContact = { id: string; name: string; title: string | null; rank: string; role: string; email?: string | null; phone?: string | null;
  /** 0465 (C-ENG-23): optOut.ts's verdict; null = couldn't be checked. */
  doNotContact?: boolean | null };
/** Revenue phase 9 (F26.6): someone on the account heard on its calls, not on this deal. */
export type SuggestedContact = { id: string; name: string; title: string | null; rank: string; calls: number; lastCallAt: string | null };
type Option = { id: string; name: string };

const ROLES: Array<[string, string]> = [["decision_maker", "Decision maker"], ["champion", "Champion"], ["user", "User"], ["other", "Other"]];
const RANK_WORD: Record<string, string> = { c_level: "C-level", vp: "VP", director: "Director", manager: "Manager", individual: "Individual" };
const field = "rounded-lg border border-default bg-base px-2 py-1 text-xs text-primary";

export function DealAccountContacts({
  dealId,
  account,
  contacts,
  busy,
  post,
  reload,
  suggested = [],
  attendance,
}: {
  /** C-DEAL-73: which of the deal's calls each contact was on (undefined = an older server; null = couldn't read). */
  attendance?: Record<string, Attendance> | null;
  /** null = the suggestions couldn't be read (said, not hidden). */
  suggested?: SuggestedContact[] | null;
  dealId: string;
  account: { id: string; name: string } | null;
  contacts: DealContact[];
  busy: boolean;
  post: (body: Record<string, unknown>) => Promise<boolean>;
  /** Re-read the deal after a contact's email or phone is saved (that save isn't a deal event). */
  reload: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [accName, setAccName] = useState("");
  const [options, setOptions] = useState<Option[]>([]);
  const [optionsFailed, setOptionsFailed] = useState(false);
  // Try again clears the notice and runs the search once more (2026-12-24 sweep: the line had nothing to press).
  const [optionsTry, setOptionsTry] = useState(0);
  const [adding, setAdding] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!editing) return;
    let live = true;
    const t = setTimeout(() => {
      fetch(`/api/coach/remote/accounts?pick=1&q=${encodeURIComponent(accName.trim())}`, { cache: "no-store" })
        .then(async (r) => {
          if (!r.ok) throw new Error(String(r.status));
          const j = (await r.json()) as { accounts?: Option[] };
          if (!live) return;
          setOptions((j.accounts ?? []).slice(0, 8));
          setOptionsFailed(false);
        })
        .catch(() => {
          if (!live) return;
          setOptions([]);
          setOptionsFailed(true);
        });
    }, 200);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [editing, accName, optionsTry]);

  const choose = async (body: Record<string, unknown>) => {
    if (await post({ action: "account", ...body })) {
      setEditing(false);
      setAccName("");
    }
  };

  return (
    <div className="space-y-3">
      <div>
        <p className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-muted">Account</p>
        {!editing ? (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {account ? (
              <Link href={`/dashboard/remote-sales/accounts/${account.id}`} className="inline-flex items-center gap-1 text-primary hover:underline">
                <Building2 className="h-3.5 w-3.5 text-muted" aria-hidden /> {account.name}
              </Link>
            ) : (
              <span className="text-secondary">No account yet.</span>
            )}
            <button type="button" disabled={busy} onClick={() => setEditing(true)} className="text-[11px] text-secondary underline-offset-2 hover:text-primary hover:underline">
              {account ? "Change" : "Set the account"}
            </button>
          </div>
        ) : (
          <div className="space-y-1.5">
            <div className="flex flex-wrap gap-2">
              <input
                autoFocus
                value={accName}
                onChange={(e) => setAccName(e.currentTarget.value)}
                maxLength={120}
                placeholder="Company name"
                aria-label="Account name"
                className={`${field} min-w-0 flex-1`}
              />
              <button type="button" disabled={busy || !accName.trim()} onClick={() => void choose({ name: accName.trim() })} className="rounded-lg border border-default px-2 py-1 text-xs text-primary disabled:opacity-50">
                Use this name
              </button>
              {account && (
                <button type="button" disabled={busy} onClick={() => void choose({ accountId: null })} className="px-2 text-xs text-muted hover:text-primary">
                  No account
                </button>
              )}
              <button type="button" onClick={() => setEditing(false)} className="px-2 text-xs text-muted hover:text-primary">Cancel</button>
            </div>
            {options.length > 0 && (
              <ul className="flex flex-wrap gap-1.5" aria-label="Existing accounts">
                {options.map((o) => (
                  <li key={o.id}>
                    <button type="button" disabled={busy} onClick={() => void choose({ accountId: o.id })} className="rounded-full border border-default px-2 py-0.5 text-[11px] text-primary hover:border-brand">
                      {o.name}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {optionsFailed && <LoadFailedLine onRetry={() => { setOptionsFailed(false); setOptionsTry((n) => n + 1); }} className="text-[11px] text-amber-700 dark:text-amber-300">Couldn&apos;t load your accounts to pick from. Typing a name still finds the existing one.</LoadFailedLine>}
            <p className="text-[11px] text-muted">A name your company already uses (any capitals or punctuation) joins that account.</p>
          </div>
        )}
      </div>

      <div>
        <p className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-muted">Contacts</p>
        {contacts.length === 0 && <p className="text-xs text-secondary">No one on this deal yet.</p>}
        {contacts.length > 0 && <CommitteeStrip contacts={contacts} attendance={attendance} />}
        <ul className="space-y-1">
          {contacts.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-2 text-xs">
              {/* C-ACCT-13: each contact opens their own page (deals, calls, notes). */}
              <Link href={`/dashboard/remote-sales/contacts/${c.id}`} className="text-primary hover:underline">{c.name}</Link>
              {c.title && <span className="text-muted">{c.title}</span>}
              {RANK_WORD[c.rank] && <span className="rounded-full bg-brand/10 px-1.5 py-0.5 text-[10px] text-primary">{RANK_WORD[c.rank]}</span>}
              {c.doNotContact === true && <span className="rounded-full border border-amber-500/40 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">Do not contact</span>}
              {c.doNotContact === null && <span className="text-[10px] text-muted">couldn&apos;t check contact preference</span>}
              <select
                value={c.role}
                disabled={busy}
                aria-label={`${c.name}'s role on this deal`}
                onChange={(e) => void post({ action: "contact", contactId: c.id, role: e.currentTarget.value })}
                className={field}
              >
                {ROLES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
              <button type="button" disabled={busy} onClick={() => void post({ action: "contact", contactId: c.id, role: "removed" })} aria-label={`Take ${c.name} off this deal`} className="text-muted hover:text-primary">
                <X className="h-3.5 w-3.5" aria-hidden />
              </button>
              <ContactReach dealId={dealId} contact={c} onSaved={reload} />
              {attendance && attendance[c.id] && <CallMarks name={c.name} a={attendance[c.id]!} />}
            </li>
          ))}
        </ul>
        {attendance === null && contacts.length > 0 && <p role="alert" className="mt-1 text-[11px] text-muted">Couldn&apos;t check who was on this deal&apos;s calls.</p>}
        {/* E39: re-read whenever the deal's contacts change (a removal is the moment it matters). */}
        <OffDealFlows key={contacts.map((c) => `${c.id}:${c.role}`).join(",")} dealId={dealId} />
        {suggested === null ? (
          <p role="alert" className="mt-2 text-[11px] text-muted">Couldn&apos;t check who else was on this account&apos;s calls.</p>
        ) : suggested.length > 0 && (
          <div className="mt-2 rounded-lg border border-dashed border-default p-2" aria-label="Heard on this account's calls">
            <p className="text-[11px] font-semibold text-secondary">Heard on this account&apos;s calls, not on this deal</p>
            <ul className="mt-1 space-y-1">
              {suggested.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="text-primary">{c.name}</span>
                  {c.title && <span className="text-muted">{c.title}</span>}
                  {RANK_WORD[c.rank] && <span className="rounded-full bg-brand/10 px-1.5 py-0.5 text-[10px] text-primary">{RANK_WORD[c.rank]}</span>}
                  <span className="text-muted">on {c.calls} call{c.calls === 1 ? "" : "s"}</span>
                  <button type="button" disabled={busy} onClick={() => void post({ action: "contact", contactId: c.id, role: "other" })} className="inline-flex items-center gap-1 text-[11px] text-secondary underline-offset-2 hover:text-primary hover:underline">
                    <UserPlus className="h-3 w-3" aria-hidden /> Add to deal
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        {adding ? (
          <AddContact
            accountId={account?.id ?? null}
            onPicked={async (contactId, role) => {
              if (await post({ action: "contact", contactId, role })) setAdding(false);
            }}
            onError={setErr}
            onCancel={() => setAdding(false)}
            exclude={new Set(contacts.map((c) => c.id))}
            key={dealId}
          />
        ) : (
          <button type="button" disabled={busy} onClick={() => setAdding(true)} className="mt-1 inline-flex items-center gap-1 text-[11px] text-secondary underline-offset-2 hover:text-primary hover:underline">
            <UserPlus className="h-3.5 w-3.5" aria-hidden /> Add a contact
          </button>
        )}
        {err && <p role="alert" className="mt-1 text-xs text-amber-700 dark:text-amber-300">{err}</p>}
      </div>
    </div>
  );
}

/** Pick a contact (of this account first) or make a new one on this account, then give them a role on the deal. */
export function AddContact({
  accountId,
  onPicked,
  onError,
  onCancel,
  exclude,
  pickLabel = "Add to deal",
  withRole = true,
  onCreated,
}: {
  accountId: string | null;
  onPicked: (contactId: string, role: string) => Promise<void> | void;
  onError: (msg: string | null) => void;
  onCancel: () => void;
  exclude?: Set<string>;
  pickLabel?: string;
  withRole?: boolean;
  /** A contact made here (already on accountId); when given, it is called instead of onPicked for a new contact. */
  onCreated?: (contactId: string) => Promise<void> | void;
}) {
  const [q, setQ] = useState("");
  const [title, setTitle] = useState("");
  const [role, setRole] = useState("other");
  const [found, setFound] = useState<Array<{ id: string; name: string; title: string | null }>>([]);
  const [foundFailed, setFoundFailed] = useState(false);
  const [foundTry, setFoundTry] = useState(0);
  const [saving, setSaving] = useState(false);
  /** A contact made here. Kept as a pick (Accounts review 2026-12-21): if adding it to the deal then failed, the form
   *  stayed open with the name typed, and pressing New contact again made a second one. */
  const [made, setMade] = useState<{ id: string; name: string; title: string | null } | null>(null);
  // A new contact whose save got no clear answer (round 36): New contact waits while the name and title are the ones
  // sent, so one more press cannot make a second one; the search runs again so a made contact shows to pick. Kept as
  // what was sent and compared with the boxes now, so a change frees it. A ref latch stops a double click.
  // Its own reason line, and once the search read again cannot show the contact, "New contact again anyway"
  // (supervisor round 37, broken 1 and 2). `seq` is how many searches had come back when it was held: a later one is
  // the search read again; only a contact of that name not already shown when it was pressed counts as made. A cut-off
  // answer that made it is never offered again.
  // `beforeKnown`: a search had come back before the press, so a namesake not in `before` is new. Judged on the whole
  // answer (`allFound`, up to the route's 50), never the 8 shown (cross-exam round 39, D3).
  const [unsureNew, setUnsureNew] = useState<{ key: string; name: string; seq: number; cutOff: boolean; before: string[]; beforeKnown: boolean } | null>(null);
  const [allFound, setAllFound] = useState<Array<{ id: string; name: string; title: string | null }>>([]);
  const [foundSeq, setFoundSeq] = useState(0);
  const foundSeqRef = useRef(0);
  const newKey = JSON.stringify([q.trim(), title.trim()]);
  const newHeld = unsureNew?.key === newKey;
  const reread: "pending" | "shown" | "unclear" | "full" | "absent" | "failed" | null = !newHeld || !unsureNew
    ? null
    : unsureNew.cutOff
      ? "shown"
      : foundSeq <= unsureNew.seq
        ? "pending"
        : foundFailed
          ? "failed"
          : allFound.some((c) => sameName(c.name, unsureNew.name) && !unsureNew.before.includes(c.id))
            ? unsureNew.beforeKnown ? "shown" : "unclear"
            : allFound.length >= CONTACT_SEARCH_LIMIT
              ? "full"
              : "absent";
  // The contact the re-read found, shown to pick even when it sorts past the 8 listed (cross-exam round 39, D3).
  const heldMatch = (reread === "shown" || reread === "unclear") && unsureNew
    ? allFound.find((c) => sameName(c.name, unsureNew.name) && !unsureNew.before.includes(c.id))
    : undefined;
  const shownPicks = [
    ...(made ? [made] : []),
    ...(heldMatch && heldMatch.id !== made?.id && !found.some((c) => c.id === heldMatch.id) ? [heldMatch] : []),
    ...found.filter((c) => c.id !== made?.id),
  ];
  // A failed re-read keeps New contact waiting, with Try again (cross-exam round 39, D6).
  const newAnyway = reread === "absent" || reread === "unclear" || reread === "full";
  // Reads the contacts again; a held contact waits for this read, not the failed one (cross-exam round 39, D6).
  const readAgain = () => {
    setUnsureNew((u) => (u ? { ...u, seq: foundSeqRef.current } : u));
    setFoundFailed(false);
    setFoundTry((n) => n + 1);
  };
  const creatingRef = useRef(false);

  useEffect(() => {
    let live = true;
    const t = setTimeout(() => {
      const qs = new URLSearchParams();
      if (q.trim()) qs.set("q", q.trim());
      if (accountId && !q.trim()) qs.set("accountId", accountId);
      fetch(`/api/coach/remote/contacts?${qs}`, { cache: "no-store" })
        .then(async (r) => {
          if (!r.ok) throw new Error(String(r.status));
          const j = (await r.json()) as { contacts?: Array<{ id: string; name: string; title: string | null }> };
          if (!live) return;
          setAllFound(j.contacts ?? []);
          setFound((j.contacts ?? []).filter((c) => !exclude?.has(c.id)).slice(0, 8));
          setFoundFailed(false);
          foundSeqRef.current += 1;
          setFoundSeq(foundSeqRef.current);
        })
        .catch(() => {
          if (!live) return;
          setFound([]);
          setAllFound([]);
          setFoundFailed(true);
          foundSeqRef.current += 1;
          setFoundSeq(foundSeqRef.current);
        });
    }, 200);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [q, accountId, exclude, foundTry]);

  // A pick that fails says why (review 2026-12-20): it was fired and forgotten, so a refused pick looked like nothing.
  const pick = async (contactId: string) => {
    setSaving(true);
    onError(null);
    try {
      await onPicked(contactId, role);
    } catch (e) {
      onError(errorText(e, "Couldn't add the contact."));
    } finally {
      setSaving(false);
    }
  };

  const create = async () => {
    if ((newHeld && !newAnyway) || creatingRef.current) return;
    creatingRef.current = true;
    const sentKey = newKey;
    const shownBefore = allFound;
    const beforeKnown = !foundFailed && foundSeqRef.current > 0;
    setSaving(true);
    onError(null);
    try {
      const r = await sendJson("/api/coach/remote/contacts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: q.trim(), title: title.trim() || null, accountId }),
      });
      // No answer, or a made contact whose answer was cut off: it may exist, and New contact again made a second one
      // (round 30 sweep). Search again with the name kept, so a contact that was made shows above to pick.
      if (r.unknown || (r.ok && !(r.j as { id?: unknown }).id)) {
        const sentName = JSON.parse(sentKey)[0] as string;
        setUnsureNew({
          key: sentKey,
          name: sentName,
          seq: foundSeqRef.current,
          cutOff: !r.unknown,
          before: shownBefore.filter((c) => sameName(c.name, sentName)).map((c) => c.id),
          beforeKnown,
        });
        setFoundTry((n) => n + 1);
        return;
      }
      const j = r.j as { id?: string; error?: string };
      setUnsureNew(null);
      if (!r.ok || !j.id) throw new Error(j.error ?? "Couldn't add the contact.");
      // It exists now: never offer to make it again. Shown as a pick, so a failed add below is retried by picking it.
      setMade({ id: j.id, name: q.trim(), title: title.trim() || null });
      // `q` and `title` here are what was sent: a box changed while it saved keeps the new words.
      const sentName = q.trim();
      const sentTitle = title.trim();
      setQ((v) => (v.trim() === sentName ? "" : v));
      setTitle((v) => (v.trim() === sentTitle ? "" : v));
      if (onCreated) await onCreated(j.id);
      else await onPicked(j.id, role);
    } catch (e) {
      onError(errorText(e, "Couldn't add the contact."));
    } finally {
      creatingRef.current = false;
      setSaving(false);
    }
  };

  return (
    <div className="mt-2 space-y-1.5 rounded-lg border border-default p-2">
      <div className="flex flex-wrap gap-2">
        <input autoFocus value={q} onChange={(e) => setQ(e.currentTarget.value)} maxLength={80} placeholder="Name" aria-label="Contact name" className={`${field} min-w-0 flex-1`} />
        {withRole && (
          <select value={role} onChange={(e) => setRole(e.currentTarget.value)} aria-label="Role on the deal" className={field}>
            {ROLES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        )}
        <button type="button" onClick={onCancel} className="px-2 text-xs text-muted hover:text-primary">Cancel</button>
      </div>
      {foundFailed && reread !== "failed" && <LoadFailedLine onRetry={readAgain} className="text-[11px] text-amber-700 dark:text-amber-300">Couldn&apos;t load existing contacts. You can still add a new one.</LoadFailedLine>}
      {made && (
        <p role="status" className="text-[11px] text-secondary">
          {made.name} is saved as a contact. If adding it didn&apos;t go through, pick it below to try again.
        </p>
      )}
      {shownPicks.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label="Existing contacts">
          {shownPicks.map((c) => (
            <li key={c.id}>
              <button type="button" disabled={saving} onClick={() => void pick(c.id)} className="rounded-full border border-default px-2 py-0.5 text-[11px] text-primary hover:border-brand">
                {c.name}{c.title ? ` · ${c.title}` : ""} — {pickLabel}
              </button>
            </li>
          ))}
        </ul>
      )}
      {q.trim() && (
        <div className="flex flex-wrap gap-2">
          <input value={title} onChange={(e) => setTitle(e.currentTarget.value)} maxLength={80} placeholder="Job title (optional)" aria-label="Job title" className={`${field} min-w-0 flex-1`} />
          <button type="button" disabled={saving || (newHeld && !newAnyway)} onClick={() => void create()} className="rounded-lg border border-default px-2 py-1 text-xs text-primary disabled:opacity-50">
            {saving ? "Adding…" : `New contact “${q.trim()}”${accountId ? " on this account" : ""}${newAnyway ? " again anyway" : ""}`}
          </button>
        </div>
      )}
      {newHeld && reread === "failed" && (
        <LoadFailedLine onRetry={readAgain} className="text-[11px] text-amber-700 dark:text-amber-300">
          The server did not answer, so the contact may have been made, and the contacts could not be read again. New contact waits, because pressing it again would make a second one if it went.
        </LoadFailedLine>
      )}
      {newHeld && reread && reread !== "failed" && (
        <p role="status" className="text-[11px] text-amber-700 dark:text-amber-300">
          {reread === "pending"
            ? "The server did not answer, so the contact may have been made. Looking for it in the list again…"
            : unsureNew?.cutOff
              ? "The contact was made, but the answer was cut off. Pick it from the list above rather than making it again."
              : reread === "shown"
                ? "The server did not answer, and a contact with this name now shows above, so it was probably made. Pick it rather than making it again."
                : reread === "unclear"
                  ? "The server did not answer, and a contact with this name shows above, which may be this press or an earlier one. Pick it if it is the one, or press New contact again anyway: it makes a second one if this press went."
                  : reread === "full"
                    ? "The server did not answer, and more contacts match this name than the list can show, so it is not known whether the contact was made. Press New contact again anyway only if you are sure it was not: it makes a second one if this press went."
                    : "The server did not answer, and no contact with this name shows above, so it was probably not made. Press New contact again anyway to make it."}
        </p>
      )}
    </div>
  );
}

/**
 * A contact's email and phone (0377: where an email step goes and what a call step dials), and "Add to a flow" (Engage,
 * plan E1). Each change is an event on the contact; the panel reloads after it.
 */
function ContactReach({ dealId, contact, onSaved }: { dealId: string; contact: DealContact; onSaved: () => void }) {
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState(contact.email ?? "");
  const [phone, setPhone] = useState(contact.phone ?? "");
  const [flows, setFlows] = useState<Array<{ id: string; name: string }> | null>(null);
  const [flowId, setFlowId] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!open || flows) return;
    fetch("/api/coach/remote/engage/flows", { cache: "no-store" })
      .then(async (r) => {
        if (!r.ok) throw new Error(String(r.status));
        setFlows(((await r.json()) as { flows: Array<{ id: string; name: string }> }).flows);
      })
      .catch(() => setMsg("Couldn't load flows."));
  }, [open, flows]);
  const saveField = async (kind: "email" | "phone", value: string) => {
    setSaving(true);
    setMsg(null);
    try {
      const r = await fetch(`/api/coach/remote/contacts/${contact.id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind, value: value.trim() || null }) });
      const j = (namingSignedOut(r.status, await r.json().catch(() => ({})))) as { error?: string };
      if (!r.ok) throw new Error(j.error ?? (kind === "email" ? "That doesn't look like an email address." : "That doesn't look like a phone number."));
      onSaved();
    } catch (e) {
      setMsg(errorText(e, "Couldn't save that."));
    } finally {
      setSaving(false);
    }
  };
  const enrol = async () => {
    setSaving(true);
    setMsg(null);
    try {
      const r = await fetch("/api/coach/remote/engage/enrolments", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "enrol", flowId, prospectId: dealId, contactId: contact.id }) });
      const j = (namingSignedOut(r.status, await r.json().catch(() => ({})))) as { error?: string };
      if (!r.ok) throw new Error(j.error ?? "Couldn't add them to the flow.");
      setMsg("Added. Their steps are on Engage → Today for the deal's rep; if that isn't you, look under Team.");
      setFlowId("");
    } catch (e) {
      setMsg(errorText(e, "Couldn't add them to the flow."));
    } finally {
      setSaving(false);
    }
  };
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="text-[11px] text-secondary underline-offset-2 hover:text-primary hover:underline">
        {contact.email || contact.phone ? [contact.email, contact.phone].filter(Boolean).join(" · ") : "Email, phone, flow"}
      </button>
    );
  }
  return (
    <div className="mt-1 flex w-full flex-wrap items-center gap-1.5 rounded-lg border border-default p-1.5">
      <input value={email} onChange={(e) => setEmail(e.currentTarget.value)} onBlur={() => { if (email.trim() !== (contact.email ?? "")) void saveField("email", email); }} placeholder="Email" aria-label={`${contact.name}'s email`} className={`${field} w-44`} />
      <input value={phone} onChange={(e) => setPhone(e.currentTarget.value)} onBlur={() => { if (phone.trim() !== (contact.phone ?? "")) void saveField("phone", phone); }} placeholder="Phone" aria-label={`${contact.name}'s phone`} className={`${field} w-36`} />
      <select value={flowId} onChange={(e) => setFlowId(e.currentTarget.value)} aria-label="Flow" className={field}>
        <option value="">{flows === null ? "Loading flows…" : flows.length ? "Add to a flow…" : "No flows yet"}</option>
        {(flows ?? []).map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
      </select>
      <button type="button" disabled={saving || !flowId} onClick={() => void enrol()} className="rounded-lg border border-default px-2 py-1 text-xs text-primary disabled:opacity-50">Add</button>
      <button type="button" onClick={() => setOpen(false)} className="px-1 text-[11px] text-muted hover:text-primary">Close</button>
      {msg && <span role="status" className="w-full text-[11px] text-secondary">{msg}</span>}
    </div>
  );
}

/** The most contacts the search route answers with (its .limit). */
const CONTACT_SEARCH_LIMIT = 50;
const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });

/**
 * C-DEAL-73 (Gong people timeline): one mark per deal call, oldest first (the latest 20), filled when this person was on
 * it, and how many of the calls that is. Only calls someone linked them to ("Who was this?") count; a voice no one
 * linked isn't guessed.
 */
function CallMarks({ name, a }: { name: string; a: Attendance }) {
  if (!a.of) return null;
  return (
    <span className="flex w-full items-center gap-1.5 pl-0.5 text-[10px] text-muted" aria-label={`${name} was on ${a.on} of ${a.of} calls`}>
      <span className="flex gap-0.5" aria-hidden>
        {a.marks.slice(-20).map((m) => (
          <span key={m.sessionId} title={`${day(m.at)}: ${m.on ? "on the call" : "not on the call"}`} className={`inline-block h-2 w-2 rounded-sm ${m.on ? "bg-brand" : "border border-default"}`} />
        ))}
      </span>
      <span>
        on {a.on} of {a.of} call{a.of === 1 ? "" : "s"}
        {a.last ? ` · last ${day(a.last)}` : ""}
      </span>
    </span>
  );
}

/**
 * The buying committee at a glance (gap C-DEAL-47): which roles the deal has, how many people were on a call lately, and
 * a warning when every call so far has been with one person. Green where covered; amber where missing.
 */
function CommitteeStrip({ contacts, attendance }: { contacts: DealContact[]; attendance?: Record<string, Attendance> | null }) {
  const c = buyingCommittee(contacts, attendance, new Date().toLocaleDateString("en-CA"));
  const chip = (ok: boolean, label: string) => (
    <span className={`rounded-full border px-1.5 py-0.5 text-[10px] font-semibold ${ok ? "border-emerald-500/40 text-emerald-700 dark:text-emerald-400" : "border-amber-500/40 text-amber-700 dark:text-amber-300"}`}>
      {ok ? "✓" : "No"} {label}
    </span>
  );
  return (
    <div className="mb-2 space-y-1" aria-label="Buying committee">
      <div className="flex flex-wrap items-center gap-1.5">
        {chip(c.decisionMaker, "decision maker")}
        {chip(c.champion, "champion")}
        {chip(c.senior, "senior leader")}
        {c.engaged !== null && <span className="text-[10px] text-muted">{c.engaged} of {c.people} on a call in the last 30 days</span>}
      </div>
      {c.singleThreaded && (
        <p className="text-[11px] text-amber-700 dark:text-amber-300">Single-threaded: every call so far has been with one person. Bring someone else in before it slips.</p>
      )}
    </div>
  );
}
