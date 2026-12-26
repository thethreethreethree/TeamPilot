"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import Link from "next/link";
import TopBar from "@/components/layout/TopBar";
import { useCompanyName } from "@/lib/hooks/useCompany";
import { Building2, FileText, Handshake, Loader2, MessageSquare, PhoneCall, Search, UserRound } from "lucide-react";
import { LearningHint } from "@/components/learning/LearningHint";

type FileHit = {
  id: string;
  title: string;
  description: string | null;
  classification_lane: "classified" | "casual";
  mime_type: string;
  created_at: string;
};

type ChatHit = {
  id: string;
  topic_id: string;
  body: string;
  author_id: string | null;
  created_at: string;
};

type SupportHit = {
  id: string;
  conversation_id: string;
  body: string;
  author_type: "customer" | "ai" | "agent" | "system";
  created_at: string;
};

// Sales calls matched on what was said (RSS Phase 5, F12.4) — from runCallSearch via /api/search.
type CallHit = {
  sessionId: string;
  callLabel: string | null;
  channel: string;
  startedAt: string;
  repName: string | null;
  hits: Array<{ seq: number; speaker: string; text: string; atMs: number | null }>;
};

// Accounts, deals and contacts by name (revenue Phase 12c, F12.4).
type AccountHit = { id: string; name: string | null };
type DealHit = { id: string; name: string | null; organization: string | null; status: string };
type ContactHit = { id: string; name: string | null; title: string | null; account_id: string | null; accountOpen?: boolean };

export default function SearchPage() {
  const companyName = useCompanyName();
  const [q, setQ] = useState("");
  const [loading, setLoading] = useState(false);
  const [files, setFiles] = useState<FileHit[]>([]);
  const [chats, setChats] = useState<ChatHit[]>([]);
  const [supports, setSupports] = useState<SupportHit[]>([]);
  const [calls, setCalls] = useState<CallHit[]>([]);
  const [callsFailed, setCallsFailed] = useState(false);
  const [accounts, setAccounts] = useState<AccountHit[]>([]);
  const [deals, setDeals] = useState<DealHit[]>([]);
  const [contacts, setContacts] = useState<ContactHit[]>([]);
  const [revenueFailed, setRevenueFailed] = useState(false);
  const [messagesFailed, setMessagesFailed] = useState(false);
  // A failed search must not read as "No results" — that's indistinguishable
  // from a genuinely empty result set.
  const [loadError, setLoadError] = useState(false);

  // One search, callable from Try again (sweep 2026-12-26): it ran only in the effect keyed on the query, so the failure
  // line could only say "Edit your query to retry", and the same term typed again searched nothing. A retry keeps the
  // failure line on screen while it searches, so a second failure says it still did not load. Only the newest search's
  // answer is shown.
  const seq = useRef(0);
  // Any answer still on its way is for a search (or day) no longer shown.
  const dropPending = useCallback(() => {
    seq.current += 1;
  }, []);
  const runSearch = useCallback(async (term: string, showLoading: boolean) => {
    const mine = ++seq.current;
    const live = () => seq.current === mine;
    if (showLoading) {
      setLoading(true);
      setLoadError(false);
    }
    try {
      const res = await fetch(
        `/api/search?q=${encodeURIComponent(term)}`
      );
      if (!res.ok) {
        if (live()) setLoadError(true);
        return;
      }
      const data = await res.json();
      if (!live()) return;
      setLoadError(false);
      setFiles(data.files ?? []);
      setChats(data.chatMessages ?? []);
      setSupports(data.supportMessages ?? []);
      setCalls(data.salesCalls ?? []);
      setCallsFailed(!!data.salesCallsFailed);
      setAccounts(data.accounts ?? []);
      setDeals(data.deals ?? []);
      setContacts(data.contacts ?? []);
      setRevenueFailed(!!data.revenueFailed);
      setMessagesFailed(!!data.messagesFailed);
    } catch {
      if (live()) setLoadError(true);
    } finally {
      if (live()) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const term = q.trim();
    if (term.length === 0) {
      dropPending();
      setLoading(false);
      setLoadError(false);
      setFiles([]);
      setChats([]);
      setSupports([]);
      setCalls([]);
      setCallsFailed(false);
      setAccounts([]);
      setDeals([]);
      setContacts([]);
      setRevenueFailed(false);
      setMessagesFailed(false);
      return;
    }
    setLoading(true);
    setLoadError(false);
    const t = setTimeout(() => void runSearch(term, true), 250); // debounce — avoid hitting the API per keystroke
    return () => {
      dropPending();
      clearTimeout(t);
    };
  }, [q, runSearch, dropPending]);
  const retry = () => runSearch(q.trim(), false);

  return (
    <>
      <TopBar
        title="Search"
        subtitle={`${companyName ?? "Your team"} · Files, chats, support conversations, calls, accounts, deals and contacts`}
      />
      <div className="flex-1 overflow-y-auto px-4 md:px-8 py-6 max-w-4xl mx-auto w-full">
        <LearningHint
          as="block"
          category="Search · v1"
          title="Cross-surface search"
          whatItIs="A single search box across the team's three durable surfaces — files (title + description), team chat messages (body), and C.A.R.E support conversations (body, excluding internal notes). Results grouped by type so you can scan for the surface you're actually looking for."
          why="A discipline-driven system without honest retrieval becomes a discipline-driven graveyard. The team writes good messages and classifies good files — search is what makes that work pay off later."
          how="Type any term; results update as you type. Click any result to jump into context. The search respects access role — you only see what you'd see in the original surface."
          principle="Retrieval is what makes capture worth it. Without search, every chain becomes a write-only log."
        >
          <div className="relative mb-6">
            <Search
              className="w-4 h-4 text-muted absolute left-3 top-1/2 -translate-y-1/2"
              aria-hidden
            />
            <input aria-label="Search files, chats, calls, accounts, deals, contacts"
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search files, chats, calls, accounts, deals, contacts…"
              autoFocus
              className="w-full bg-surface border border-default rounded-lg pl-9 pr-3 py-3 text-base text-primary placeholder:text-muted focus:outline-none focus:border-ember-400/50"
            />
          </div>
        </LearningHint>

        {loading && (
          <div className="flex items-center justify-center py-8 text-muted text-sm">
            <Loader2 className="w-4 h-4 animate-spin mr-2" aria-hidden />
            Searching…
          </div>
        )}

        {!loading && q.trim() && loadError && (
          <div className="flex justify-center py-12">
            <LoadFailedLine onRetry={retry} className="text-sm text-muted">
              Search couldn&apos;t run just now.
            </LoadFailedLine>
          </div>
        )}

        {!loading && q.trim() && !loadError && files.length === 0 && chats.length === 0 && supports.length === 0 && calls.length === 0 && !callsFailed && accounts.length === 0 && deals.length === 0 && contacts.length === 0 && !revenueFailed && !messagesFailed && (
          <p className="text-center text-sm text-muted py-12">
            No results for &ldquo;{q}&rdquo;.
          </p>
        )}

        {files.length > 0 && (
          <section className="mb-6">
            <h2 className="text-xs uppercase tracking-widest text-muted font-bold mb-2">
              Files ({files.length})
            </h2>
            <ul className="space-y-1.5">
              {files.map((f) => (
                <li key={f.id}>
                  <Link
                    href={`/dashboard/files`}
                    className="block rounded-md border border-default bg-white/[0.01] hover:border-strong p-2.5"
                  >
                    <div className="flex items-start gap-2">
                      <FileText className="w-3.5 h-3.5 text-brand mt-0.5 flex-shrink-0" aria-hidden />
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-primary truncate">
                          {f.title}
                        </p>
                        {f.description && (
                          <p className="text-[11px] text-muted line-clamp-1">
                            {f.description}
                          </p>
                        )}
                        <p className="text-[10px] uppercase tracking-widest text-muted mt-0.5">
                          {f.classification_lane} · {new Date(f.created_at).toLocaleDateString()}
                        </p>
                      </div>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        {chats.length > 0 && (
          <section className="mb-6">
            <h2 className="text-xs uppercase tracking-widest text-muted font-bold mb-2">
              Team chat messages ({chats.length})
            </h2>
            <ul className="space-y-1.5">
              {chats.map((m) => (
                <li key={m.id}>
                  <Link
                    href={`/dashboard/chats/${m.topic_id}?focus=${m.id}`}
                    className="block rounded-md border border-default bg-white/[0.01] hover:border-strong p-2.5"
                  >
                    <div className="flex items-start gap-2">
                      <MessageSquare className="w-3.5 h-3.5 text-brand mt-0.5 flex-shrink-0" aria-hidden />
                      <div className="flex-1 min-w-0">
                        <p className="text-sm text-primary line-clamp-2">
                          {m.body}
                        </p>
                        <p className="text-[10px] text-muted mt-0.5">
                          {new Date(m.created_at).toLocaleString()}
                        </p>
                      </div>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        {messagesFailed && (
          <div className="mb-6">
            <LoadFailedLine onRetry={retry} className="text-xs text-secondary">Files and messages couldn&apos;t be searched just now.</LoadFailedLine>
          </div>
        )}
        {revenueFailed && (
          <p role="alert" className="mb-6 text-xs text-secondary">Accounts, deals and contacts couldn&apos;t be searched just now{messagesFailed ? "" : "; the other results are complete"}.</p>
        )}
        {(accounts.length > 0 || deals.length > 0 || contacts.length > 0) && (
          <section className="mb-6">
            <h2 className="text-xs uppercase tracking-widest text-muted font-bold mb-2">
              Accounts, deals and contacts ({accounts.length + deals.length + contacts.length})
            </h2>
            <ul className="space-y-1.5">
              {accounts.map((a) => (
                <li key={`a-${a.id}`}>
                  <Link href={`/dashboard/remote-sales/accounts/${a.id}`} className="flex items-center gap-2 rounded-md border border-default p-2.5 hover:border-strong">
                    <Building2 className="w-3.5 h-3.5 text-brand flex-shrink-0" aria-hidden />
                    <span className="text-sm text-primary">{a.name ?? "An account"}</span>
                    <span className="ml-auto text-[10px] uppercase tracking-widest text-muted">Account</span>
                  </Link>
                </li>
              ))}
              {deals.map((d) => (
                <li key={`d-${d.id}`}>
                  <Link href={`/dashboard/remote-sales/pipeline?p=${d.id}`} className="flex items-center gap-2 rounded-md border border-default p-2.5 hover:border-strong">
                    <Handshake className="w-3.5 h-3.5 text-brand flex-shrink-0" aria-hidden />
                    <span className="text-sm text-primary">{d.name ?? "A deal"}{d.organization ? <span className="text-secondary"> · {d.organization}</span> : null}</span>
                    <span className="ml-auto text-[10px] uppercase tracking-widest text-muted">Deal · {d.status}</span>
                  </Link>
                </li>
              ))}
              {contacts.map((c) => {
                const body = (
                  <>
                    <UserRound className="w-3.5 h-3.5 text-brand flex-shrink-0" aria-hidden />
                    <span className="text-sm text-primary">{c.name ?? "A contact"}{c.title ? <span className="text-secondary"> · {c.title}</span> : null}</span>
                    <span className="ml-auto text-[10px] uppercase tracking-widest text-muted">Contact</span>
                  </>
                );
                return (
                  <li key={`c-${c.id}`}>
                    {/* Linked only when the account opens for you; otherwise the account page would say it isn't yours. */}
                    {c.account_id && c.accountOpen ? (
                      <Link href={`/dashboard/remote-sales/accounts/${c.account_id}`} className="flex items-center gap-2 rounded-md border border-default p-2.5 hover:border-strong">{body}</Link>
                    ) : (
                      <div className="flex items-center gap-2 rounded-md border border-default p-2.5">{body}</div>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        {callsFailed && (
          <p role="alert" className="mb-6 text-xs text-secondary">Sales calls couldn&apos;t be searched just now; the other results are complete.</p>
        )}
        {calls.length > 0 && (
          <section className="mb-6">
            <h2 className="text-xs uppercase tracking-widest text-muted font-bold mb-2">
              Sales calls ({calls.length})
            </h2>
            <ul className="space-y-1.5">
              {calls.map((c) => (
                <li key={c.sessionId}>
                  <Link
                    href={c.channel === "phone" || c.channel === "video" ? `/dashboard/remote-sales/calls/${c.sessionId}` : `/dashboard/sales-coach/${c.sessionId}`}
                    className="block rounded-md border border-default bg-white/[0.01] hover:border-strong p-2.5"
                  >
                    <div className="flex items-start gap-2">
                      <PhoneCall className="w-3.5 h-3.5 text-brand mt-0.5 flex-shrink-0" aria-hidden />
                      <div className="flex-1 min-w-0">
                        <p className="text-sm text-primary">{c.callLabel ?? "Untitled call"}</p>
                        {c.hits.map((h) => (
                          <p key={h.seq} className="text-xs text-secondary line-clamp-1">
                            {h.speaker === "agent" || h.speaker === "rep" ? "Rep" : h.speaker === "customer" ? "Customer" : "Unclear"}: {h.text}
                          </p>
                        ))}
                        <p className="text-[10px] uppercase tracking-widest text-muted mt-0.5">
                          {c.channel === "in_person" ? "in person" : c.channel}
                          {c.repName ? ` · ${c.repName}` : ""} · {new Date(c.startedAt).toLocaleString()}
                        </p>
                      </div>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        {supports.length > 0 && (
          <section className="mb-6">
            <h2 className="text-xs uppercase tracking-widest text-muted font-bold mb-2">
              C.A.R.E conversations ({supports.length})
            </h2>
            <ul className="space-y-1.5">
              {supports.map((m) => (
                <li key={m.id}>
                  <Link
                    href={`/dashboard/care/conversations/${m.conversation_id}`}
                    className="block rounded-md border border-default bg-white/[0.01] hover:border-strong p-2.5"
                  >
                    <div className="flex items-start gap-2">
                      <MessageSquare className="w-3.5 h-3.5 text-brand mt-0.5 flex-shrink-0" aria-hidden />
                      <div className="flex-1 min-w-0">
                        <p className="text-sm text-primary line-clamp-2">
                          {m.body}
                        </p>
                        <p className="text-[10px] uppercase tracking-widest text-muted mt-0.5">
                          {m.author_type} · {new Date(m.created_at).toLocaleString()}
                        </p>
                      </div>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </>
  );
}
