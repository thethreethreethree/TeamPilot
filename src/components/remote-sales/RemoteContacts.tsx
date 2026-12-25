"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Loader2, Search, Users } from "lucide-react";
import LoadFailedLine from "@/components/ui/LoadFailedLine";

/**
 * The contacts list (Gong Engage "Contacts"; gap C-ENG-25): everyone at every account the reader can see, with their
 * title, account, how many deals they are on, how many calls they were linked to and the last one — most recently on
 * a call first. Each opens the contact's own page; each account opens its page.
 */
type Row = { id: string; name: string; title: string | null; accountId: string | null; accountName: string | null; deals: number; calls: number; lastCallAt: string | null };

export function RemoteContacts() {
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<Row[] | null>(null);
  const [capped, setCapped] = useState(false);
  const [matched, setMatched] = useState(0);
  const [scanCapped, setScanCapped] = useState(false);
  const [failed, setFailed] = useState(false);
  // Try again bumps this to read the same search again.
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    const t = setTimeout(() => {
      setFailed(false);
      fetch(`/api/coach/remote/contacts?view=list&q=${encodeURIComponent(q.trim())}`, { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
        .then((j: { contacts?: Row[]; capped?: boolean; matched?: number; scanCapped?: boolean }) => {
          if (!live) return;
          setRows(j.contacts ?? []);
          setCapped(!!j.capped);
          setMatched(j.matched ?? 0);
          setScanCapped(!!j.scanCapped);
        })
        .catch(() => live && setFailed(true));
    }, 250);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [q, attempt]);
  const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
  return (
    <section aria-label="Contacts" className="space-y-3">
      <Link href="/dashboard/remote-sales/accounts" className="inline-flex items-center gap-1 text-xs text-secondary hover:text-primary">
        <ArrowLeft className="h-3.5 w-3.5" aria-hidden /> Accounts
      </Link>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-1.5 text-sm font-semibold text-primary">
          <Users className="h-4 w-4 text-brand" aria-hidden /> Contacts
        </h2>
        <label className="relative">
          <span className="sr-only">Search contacts</span>
          <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" aria-hidden />
          <input value={q} onChange={(e) => setQ(e.currentTarget.value)} maxLength={80} placeholder="Search contacts" className="rounded-lg border border-default bg-base py-1 pl-7 pr-2 text-xs text-primary" />
        </label>
      </div>
      {failed ? (
        <LoadFailedLine onRetry={() => setAttempt((n) => n + 1)} className="text-xs text-secondary">Couldn&apos;t load contacts.</LoadFailedLine>
      ) : rows === null ? (
        <p className="flex items-center gap-2 text-xs text-muted"><Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> Loading contacts…</p>
      ) : rows.length === 0 ? (
        <p className="text-xs text-secondary">{q.trim() ? "No contact by that name." : "No contacts yet. People are added from a deal's Contacts tab or from a call's \"Who was this?\"."}</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-default bg-surface">
          <table className="w-full min-w-[36rem] text-left text-xs">
            <thead className="text-[10px] uppercase tracking-wide text-muted">
              <tr>
                <th className="px-3 py-2 font-medium">Name</th>
                <th className="px-3 py-2 font-medium">Account</th>
                <th className="px-3 py-2 text-right font-medium">Deals</th>
                <th className="px-3 py-2 text-right font-medium">Calls</th>
                <th className="px-3 py-2 font-medium">Last call</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((c) => (
                <tr key={c.id} className="border-t border-default">
                  <td className="px-3 py-2">
                    <Link href={`/dashboard/remote-sales/contacts/${c.id}`} className="font-medium text-primary hover:underline">{c.name}</Link>
                    {c.title && <span className="block text-[11px] text-muted">{c.title}</span>}
                  </td>
                  <td className="px-3 py-2">
                    {c.accountId ? <Link href={`/dashboard/remote-sales/accounts/${c.accountId}`} className="text-secondary hover:text-primary hover:underline">{c.accountName ?? "(no name)"}</Link> : <span className="text-muted">—</span>}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums text-primary">{c.deals}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-primary">{c.calls}</td>
                  <td className="px-3 py-2 text-secondary">{c.lastCallAt ? day(c.lastCallAt) : <span className="text-muted">Never on a call</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {capped && !failed && rows !== null && (
        <p className="text-[11px] text-muted">
          {scanCapped
            ? `Showing the ${rows?.length ?? 0} most recently called of the first ${matched} contacts by name. Search to narrow.`
            : `Showing the ${rows?.length ?? 0} most recently called of ${matched} contacts. Search to narrow.`}
        </p>
      )}
    </section>
  );
}
