"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { MessageSquare, Sparkles } from "lucide-react";
import { useIsSalesCoachManager } from "@/lib/hooks/useCurrentUserRole";
import { AskPipeline } from "./RemotePipeline";
import { AskAccounts } from "./AskAccounts";
import LoadFailedLine from "@/components/ui/LoadFailedLine";

/**
 * Remote Sales → Assistant (C-AI-28; Gong Assistant as one place to ask). One entry for the questions that span more
 * than a call: across your pipeline (askPipeline) or your accounts (askAccounts) — Mine, or for a manager their Team —
 * and, below, the questions you saved on calls, each a link back to the call. Pipeline and account conversations are
 * kept on this page only and never stored (founder picker 2026-11-23, "Follow-ups, not stored"); questions asked on a
 * call are saved there, as before, and listed here.
 */
type SavedChat = { id: string; title: string; sessionIds: string[]; createdAt: string };
type Over = "pipeline" | "accounts";

export function RemoteAssistant() {
  const router = useRouter();
  const isManager = useIsSalesCoachManager();
  const [over, setOver] = useState<Over>("pipeline");
  const [whose, setWhose] = useState<"mine" | "team">("mine");
  const [saved, setSaved] = useState<SavedChat[] | "failed" | null>(null);
  // Try again runs the read again (2026-12-24 sweep: this line said only to refresh the page).
  const [attempt, setAttempt] = useState(0);
  // C-AI-32: search your saved questions (titles, questions and answers), a moment after typing stops.
  const [find, setFind] = useState("");
  const term = find.trim().length >= 2 ? find.trim().slice(0, 100) : "";
  // C-AI-41: ?q= from a home screen's Ask box — read once on arrival (window, not useSearchParams: no Suspense needed).
  const [initial, setInitial] = useState<string | undefined>(undefined);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get("q")?.trim();
    if (q && q.length >= 3) setInitial(q.slice(0, 500));
  }, []);
  useEffect(() => {
    let live = true;
    setSaved(null);
    const t = setTimeout(() => {
      fetch(`/api/coach/remote/ask?recent=1${term ? `&q=${encodeURIComponent(term)}` : ""}`, { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
        .then((j: { available?: boolean; chats?: SavedChat[] }) => live && setSaved(j.available ? (j.chats ?? []) : "failed"))
        .catch(() => live && setSaved("failed"));
    }, term ? 300 : 0);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [term, attempt]);
  const scope = isManager ? whose : "mine";
  // Each scope's asks mount on its first visit and stay, hidden when not chosen, so going Mine → Team → Mine neither asks
  // a ?q= question again (a second paid run) nor throws an answer away (cross-exam round 60).
  const [seen, setSeen] = useState<Array<"mine" | "team">>(["mine"]);
  useEffect(() => {
    setSeen((v) => (v.includes(scope) ? v : [...v, scope]));
  }, [scope]);
  const pill = (on: boolean) => `px-2.5 py-1 text-xs ${on ? "bg-brand/15 font-semibold text-primary" : "text-secondary hover:text-primary"}`;

  return (
    <section aria-label="Assistant" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-1.5 text-sm font-semibold text-primary">
          <Sparkles className="h-4 w-4 text-brand" aria-hidden /> Assistant
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label="Ask about" className="inline-flex flex-wrap overflow-hidden rounded-lg border border-default">
            {(["pipeline", "accounts"] as const).map((o) => (
              <button key={o} type="button" aria-pressed={over === o} onClick={() => setOver(o)} className={pill(over === o)}>
                {o === "pipeline" ? "Pipeline" : "Accounts"}
              </button>
            ))}
          </div>
          {isManager && (
            <div role="group" aria-label="Whose" className="inline-flex flex-wrap overflow-hidden rounded-lg border border-default">
              {(["mine", "team"] as const).map((w) => (
                <button key={w} type="button" aria-pressed={whose === w} onClick={() => setWhose(w)} className={pill(whose === w)}>
                  {w === "mine" ? "Mine" : "Team"}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
      <p className="text-xs text-secondary">
        Ask across your {over === "pipeline" ? "deals" : "accounts"}{scope === "team" ? " and your team's" : ""}. To ask about one call, open it; about one deal or account, open its page.
      </p>
      {/* Both stay mounted and the other is hidden, so switching between deals and accounts never throws away a paid
          answer saved nowhere (supervisor round 59); neither reads anything until asked. */}
      {seen.map((s) => (
        <div key={s} hidden={s !== scope}>
          <div hidden={over !== "pipeline"}>
            <AskPipeline scope={s} initial={s === "mine" ? initial : undefined} onOpen={(id) => router.push(`/dashboard/remote-sales/pipeline?p=${id}`)} />
          </div>
          <div hidden={over !== "accounts"}>
            <AskAccounts scope={s} />
          </div>
        </div>
      ))}

      <section aria-label="Your saved questions on calls" className="rounded-xl border border-default bg-surface p-3">
        <h3 className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-secondary">
          <MessageSquare className="h-3.5 w-3.5" aria-hidden /> Your saved questions on calls
        </h3>
        <input
          type="search"
          value={find}
          onChange={(e) => setFind(e.currentTarget.value)}
          maxLength={100}
          aria-label="Search your saved questions"
          placeholder="Search questions and answers…"
          className="mb-2 w-full rounded-lg border border-default bg-surface px-2 py-1.5 text-xs text-primary"
        />
        {saved === null ? (
          <p className="text-xs text-muted">Loading…</p>
        ) : saved === "failed" ? (
          <LoadFailedLine onRetry={() => setAttempt((n) => n + 1)} className="text-xs text-amber-700 dark:text-amber-300">Couldn&apos;t load your saved questions.</LoadFailedLine>
        ) : saved.length === 0 ? (
          <p className="text-xs text-secondary">{term ? `No saved question or answer mentions “${term}”.` : "None yet. Questions you ask on a call are saved and listed here."}</p>
        ) : (
          <ul className="space-y-1.5">
            {saved.map((c) => (
              <li key={c.id} className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
                {c.sessionIds[0] ? (
                  <Link href={`/dashboard/remote-sales/calls/${c.sessionIds[0]}`} className="min-w-0 truncate text-primary hover:underline">{c.title}</Link>
                ) : (
                  <span className="min-w-0 truncate text-primary">{c.title}</span>
                )}
                <span className="shrink-0 text-[11px] text-muted">
                  {c.sessionIds.length > 1 ? `${c.sessionIds.length} calls · ` : ""}
                  {new Date(c.createdAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </section>
  );
}
