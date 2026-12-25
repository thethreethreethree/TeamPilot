"use client";

import { useCallback, useEffect, useState } from "react";
import { UserPlus, X } from "lucide-react";
import { AddContact } from "./DealAccountContacts";
import { errorText } from "@/lib/http/errorText";
import LoadFailedLine from "@/components/ui/LoadFailedLine";

/**
 * Who was on this call (revenue Phase 1, 0370; Gong F29.1 by hand — there is no CRM to match attendees against, plan
 * R2). On every remote call page, beside "which prospect". Pick a contact (the deal's account's first) or make one on
 * that account. A contact on a call is seen by whoever can see the call, and its name joins the account's people.
 * E33 (Gong F8.3): when the customer side has a name that fits one of the account's contacts, the panel asks "Is that
 * …?" — Yes links them like a pick; Not them is saved as "not on this call" (it isn't asked again). Nothing is linked without a yes.
 */
type C = { id: string; name: string; title: string | null };
type Suggested = C & { speakerName: string };

export function CallContacts({ sessionId }: { sessionId: string }) {
  const [data, setData] = useState<{ contacts: C[]; accountId: string | null; suggested?: Suggested | null } | null>(null);
  const [notThem, setNotThem] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  // The failure stays up until an answer lands, so Try again can say it is trying and say so if it fails again.
  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/coach/remote/${sessionId}/contacts`, { cache: "no-store" });
      if (r.status === 404) {
        setData(null);
        setFailed(false);
        return;
      }
      if (!r.ok) throw new Error(String(r.status));
      setData((await r.json()) as { contacts: C[]; accountId: string | null; suggested?: Suggested | null });
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [sessionId]);
  useEffect(() => {
    void load();
  }, [load]);

  const link = async (contactId: string, linked: boolean) => {
    setBusy(true);
    setErr(null);
    try {
      const r = await fetch(`/api/coach/remote/${sessionId}/contacts`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ contactId, linked }) });
      const j = (await r.json().catch(() => ({}))) as { error?: string };
      if (!r.ok) throw new Error(j.error ?? "Couldn't save who was on this call.");
      setAdding(false);
      await load();
    } catch (e) {
      setErr(errorText(e, "Couldn't save who was on this call."));
    } finally {
      setBusy(false);
    }
  };

  // A reload after a save that fails keeps who is shown and says it may be out of date; only a first read replaces it.
  if (failed && !data) return <LoadFailedLine onRetry={() => load()} className="rounded-lg border border-default px-3 py-2 text-xs text-muted">Couldn&apos;t load who was on this call.</LoadFailedLine>;
  if (!data) return null;
  return (
    <section aria-label="Who was on this call" className="rounded-lg border border-default px-3 py-2 text-xs">
      {failed && <LoadFailedLine onRetry={() => load()} className="mb-1 text-amber-700 dark:text-amber-300">The last refresh did not finish. What is shown is from the last load and may be out of date.</LoadFailedLine>}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-secondary">With:</span>
        {data.contacts.length === 0 && <span className="text-muted">no contact yet</span>}
        {data.contacts.map((c) => (
          <span key={c.id} className="inline-flex items-center gap-1 rounded-full border border-default px-2 py-0.5 text-primary">
            {c.name}{c.title ? <span className="text-muted"> · {c.title}</span> : null}
            <button type="button" disabled={busy} onClick={() => void link(c.id, false)} aria-label={`${c.name} wasn't on this call`} className="text-muted hover:text-primary">
              <X className="h-3 w-3" aria-hidden />
            </button>
          </span>
        ))}
        {!adding && (
          <button type="button" disabled={busy} onClick={() => setAdding(true)} className="inline-flex items-center gap-1 text-secondary underline-offset-2 hover:text-primary hover:underline">
            <UserPlus className="h-3.5 w-3.5" aria-hidden /> Who was this?
          </button>
        )}
      </div>
      {data.suggested && data.suggested.id !== notThem && (
        <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg bg-base px-2 py-1">
          <span className="text-secondary">
            The customer is named “{data.suggested.speakerName}” — is that {data.suggested.name}{data.suggested.title ? ` · ${data.suggested.title}` : ""}?
          </span>
          <button type="button" disabled={busy} onClick={() => void link(data.suggested!.id, true)} className="rounded-lg bg-brand px-2 py-0.5 font-semibold text-black disabled:opacity-50">Yes, they were on it</button>
          <button type="button" disabled={busy} onClick={() => {
              // Saved as "not on this call", so the question doesn't come back next time; hidden here at once either way.
              setNotThem(data.suggested!.id);
              void link(data.suggested!.id, false);
            }} className="text-secondary hover:text-primary">Not them</button>
        </div>
      )}
      {adding && (
        <AddContact
          accountId={data.accountId}
          withRole={false}
          pickLabel="was on this call"
          onPicked={(id) => link(id, true)}
          onError={setErr}
          onCancel={() => setAdding(false)}
          exclude={new Set(data.contacts.map((c) => c.id))}
        />
      )}
      {err && <p role="alert" className="mt-1 text-amber-700 dark:text-amber-300">{err}</p>}
    </section>
  );
}
