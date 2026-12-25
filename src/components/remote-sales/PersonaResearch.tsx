"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, RefreshCw, Search } from "lucide-react";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import StillRunningLine from "@/components/ui/StillRunningLine";
import { answerMayHaveLanded } from "@/lib/http/fetchJson";
import { busyRunSentence } from "@/lib/http/lostAnswer";
import { namingSignedOut } from "@/lib/http/signedOut";
import { useHeldRun } from "@/lib/hooks/useHeldRun";
import type { PersonaPoint, PersonaResearchBody } from "@/lib/coach/remote/revenue/personaResearch";
import { ReportCites } from "./DealBrief";

/**
 * Research before you reach out (Gong gap C-ACCT-12, internal-data version), on the page of a contact with few or no
 * calls. On open, a free read (no AI): who has the same job title words, how many of their calls this person can open,
 * and what the record holds on the contact and their account. On a press: what those people raised on the company's own
 * calls — priorities and pain points — each point citing its lines and counted (calls, people). It says plainly that it
 * reads only the company's own calls and record, and it is never a prediction about this person. Not saved.
 * A lost answer (sweep 2026-12-25): nothing is saved to read back, so Run research is held until the route's time is up
 * since the press, then freed with one sentence (useHeldRun); a check reads the free read again, and a failed one holds
 * the button behind Try again.
 */
/** A contact with fewer calls than this gets the panel on their page. */
export const PERSONA_FEW_CALLS = 3;
/** The route's maxDuration (src/app/api/coach/remote/contacts/[cid]/research/route.ts). */
const PERSONA_MAX_S = 90;
export const PERSONA_RUNNING = "The research has not come back and is not saved, so Run research stays off until its time is up, in case it is still running.";
export const PERSONA_UNREAD = "The research did not come back and your calls could not be read to check on it, so Run research stays off until Try again reads them.";
export const PERSONA_FREED = "No research came back and nothing was kept, so you can run it again.";
export const PERSONA_READ_FAILED = "Couldn't read your calls and record for this research.";
export const PERSONA_SOURCES = "Reads only your company's own calls and record. Nothing from the web or any outside source.";

type Info = {
  title: string | null;
  noTitle: boolean;
  rule: string;
  people: number;
  calls: number;
  record: { contact: string | null; contactLeftOut: boolean; account: string | null; accountLeftOut: boolean };
};
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** A record's plain lines: "- " lines as a list, other lines as small headings. */
function RecordLines({ text }: { text: string }) {
  const blocks: Array<{ head: string | null; items: string[] }> = [];
  for (const raw of text.split("\n")) {
    const l = raw.trim();
    if (!l) continue;
    if (l.startsWith("- ")) {
      if (!blocks.length) blocks.push({ head: null, items: [] });
      blocks[blocks.length - 1]!.items.push(l.slice(2));
    } else blocks.push({ head: l, items: [] });
  }
  return (
    <div className="space-y-1">
      {blocks.map((b, i) => (
        <div key={i}>
          {b.head && <p className="text-[11px] text-secondary">{b.head}</p>}
          {b.items.length > 0 && (
            <ul className="ml-3 list-disc space-y-0.5">
              {b.items.map((x, k) => <li key={k} className="text-[11px] text-primary">{x}</li>)}
            </ul>
          )}
        </div>
      ))}
    </div>
  );
}

export function PersonaResearch({ contactId, name, account }: { contactId: string; name: string; account: string | null }) {
  const [info, setInfo] = useState<Info | null>(null);
  const [state, setState] = useState<"loading" | "ok" | "failed">("loading");
  const [research, setResearch] = useState<PersonaResearchBody | null>(null);
  const [at, setAt] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  // The free read (no AI). True when it worked; a failure says so and holds the paid button.
  const load = useCallback(async (): Promise<boolean> => {
    try {
      const r = await fetch(`/api/coach/remote/contacts/${contactId}/research`, { cache: "no-store" });
      const j = (await r.json().catch(() => null)) as Info | null;
      if (!r.ok || !j || typeof j.people !== "number" || typeof j.calls !== "number" || !j.record) throw new Error("read");
      setInfo(j);
      setState("ok");
      return true;
    } catch {
      setState("failed");
      return false;
    }
  }, [contactId]);
  useEffect(() => {
    void load();
  }, [load]);
  const { held, freed, start, lose, settle } = useHeldRun({ maxDurationS: PERSONA_MAX_S, freedLine: PERSONA_FREED, read: load });

  const runResearch = async () => {
    if (held) return;
    const run = start();
    setBusy(true);
    setMsg(null);
    type Body = { error?: string; research?: PersonaResearchBody; writtenAt?: string; building?: boolean };
    let res: Response | null = null;
    let j: Body | null = null;
    try {
      try {
        res = await fetch(`/api/coach/remote/contacts/${contactId}/research`, { method: "POST" });
        j = namingSignedOut(res.status, await res.json().catch(() => null)) as Body | null;
      } catch {
        res = null;
      }
      const busyLine = res ? busyRunSentence(res.status, j) : null;
      if (!res || (res.ok && !j) || (!res.ok && answerMayHaveLanded(res.status, j)) || busyLine) return await lose(run, res?.status ?? null, busyLine);
      if (!res.ok || !j?.research) return setMsg(j?.error ?? "Couldn't run the research.");
      setResearch(j.research);
      setAt(j.writtenAt ?? null);
    } finally {
      setBusy(false);
    }
  };

  const canRun = state === "ok" && !!info && !info.noTitle && info.calls > 0;
  const list = (title: string, ps: PersonaPoint[]) =>
    ps.length > 0 && (
      <div>
        <p className="text-[11px] font-semibold text-muted">{title}</p>
        <ul className="mt-0.5 space-y-1">
          {ps.map((p, i) => (
            <li key={i} className="text-xs text-primary">
              {p.text}
              <span className="ml-1 text-[10px] text-secondary">({plural(p.calls, "call", "calls")}, {plural(p.people, "person", "people")})</span>
              <ReportCites cites={p.cites} />
            </li>
          ))}
        </ul>
      </div>
    );

  return (
    <section aria-label="Research before you reach out" className="rounded-xl border border-default bg-surface p-4">
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-primary">Research before you reach out</h3>
        <button type="button" disabled={busy || !!held || !canRun} onClick={() => void runResearch()} className="inline-flex items-center gap-1 rounded-lg border border-default px-2 py-1 text-[11px] text-primary disabled:opacity-50">
          {busy ? <Loader2 className="h-3 w-3 animate-spin" aria-hidden /> : research ? <RefreshCw className="h-3 w-3" aria-hidden /> : <Search className="h-3 w-3 text-brand" aria-hidden />}
          {research ? "Run it again" : "Run research"}
        </button>
      </div>
      <p className="text-xs text-secondary">{PERSONA_SOURCES} It shows what people with the same job title as {name} raised on your calls, with how many calls and people each point comes from. It is not a prediction about {name}, and it isn&apos;t saved.</p>

      {state === "loading" && <p className="mt-2 flex items-center gap-2 text-xs text-muted"><Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> Reading your calls…</p>}
      {state === "failed" && !held && (
        <LoadFailedLine onRetry={load} className="mt-2 text-xs text-amber-700 dark:text-amber-300">{PERSONA_READ_FAILED}</LoadFailedLine>
      )}
      {info && state === "ok" && (
        <div className="mt-2 space-y-1 text-[11px] text-secondary">
          {info.noTitle ? (
            <p>Add {name}&apos;s job title above to find people like them on your calls.</p>
          ) : (
            <>
              <p>
                Matching title: <span className="font-medium text-primary">{info.title}</span>. {info.rule}
              </p>
              <p>
                {plural(info.people, "person matches", "people match")}; {info.calls > 0 ? `${plural(info.calls, "call", "calls")} with them you can open.` : "no calls with them you can open yet."}
              </p>
            </>
          )}
        </div>
      )}

      {research && (
        <div className="mt-2 space-y-2 rounded-lg border border-default p-2">
          <p className="text-[11px] text-secondary">
            Drawn from {plural(research.read.calls, "call", "calls")} with {plural(research.read.people, "person", "people")} titled like {name}, on your own calls.
          </p>
          {list("Priorities they raised", research.priorities)}
          {list("Pain points they raised", research.pains)}
          {at && <p className="text-[10px] text-muted">Written {new Date(at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })} · not saved — it&apos;s gone when you leave this page</p>}
        </div>
      )}

      {!busy && held && held.state === "failed" && (
        <LoadFailedLine key="held-failed" onRetry={settle} className="mt-1 text-[11px] text-amber-700 dark:text-amber-300">{PERSONA_UNREAD}</LoadFailedLine>
      )}
      {!busy && held && held.state === "running" && (
        <StillRunningLine key="held-running" onCheck={settle} className="mt-1 text-[11px] text-amber-700 dark:text-amber-300">{held.busy ?? PERSONA_RUNNING}</StillRunningLine>
      )}
      {freed && !held && <p role="status" className="mt-1 text-xs text-amber-700 dark:text-amber-300">{freed}</p>}
      {msg && <p role="alert" className="mt-1 text-xs text-amber-700 dark:text-amber-300">{msg}</p>}

      {info && state === "ok" && (
        <div className="mt-3 space-y-2 border-t border-default pt-2">
          <p className="text-[11px] font-semibold text-muted">What your record holds on {name}</p>
          {info.record.contactLeftOut || !info.record.contact ? (
            <p className="text-[11px] text-secondary">{name}&apos;s record isn&apos;t open to you, so it is left out.</p>
          ) : (
            <RecordLines text={info.record.contact} />
          )}
          {account && (info.record.account || info.record.accountLeftOut) && (
            <details>
              <summary className="cursor-pointer text-[11px] font-semibold text-muted">What your record holds on {account}</summary>
              {info.record.account ? <RecordLines text={info.record.account} /> : <p className="text-[11px] text-secondary">{account}&apos;s record isn&apos;t open to you, so it is left out.</p>}
            </details>
          )}
        </div>
      )}
    </section>
  );
}
