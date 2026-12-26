"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, RefreshCw, Search } from "lucide-react";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import { namingSignedOut } from "@/lib/http/signedOut";
import { backAtWords, usePaidRunHold, type RunHold } from "@/lib/http/usePaidRunHold";
import type { PersonaPoint, PersonaResearchBody } from "@/lib/coach/remote/revenue/personaResearch";
import { ReportCites } from "./DealBrief";
import { UnsavedResult } from "@/components/system/UnsavedResult";

/**
 * Research before you reach out (Gong gap C-ACCT-12, internal-data version), on the page of a contact with few or no
 * calls. On open, a free read (no AI): who has the same job title words, how many of their calls this person can open,
 * and what the record holds on the contact and their account. On a press: what those people raised on the company's own
 * calls — priorities and pain points — each point citing its lines and counted (calls, people). It says plainly that it
 * reads only the company's own calls and record, and it is never a prediction about this person. Not saved.
 * A lost answer (sweep 2026-12-25): nothing is saved to read back, so Run research is held until the route's time is up
 * since the press, then freed with one sentence. Nothing saved means a check can only ever find nothing, so the hold
 * offers no Check again: its role="status" line says when the button comes back, and the freed line is a role="alert"
 * (review round 46, usePaidRunHold).
 * The record is shown whether or not the title scan worked: a scan that failed says so on its own line (review round 46).
 */
/** A contact with fewer calls than this gets the panel on their page. */
export const PERSONA_FEW_CALLS = 3;
/** The route's maxDuration (src/app/api/coach/remote/contacts/[cid]/research/route.ts). */
const PERSONA_MAX_S = 90;
export const PERSONA_FREED = "No research came back and nothing was kept, so you can run it again.";
export const PERSONA_READ_FAILED = "Couldn't read your calls and record for this research.";
/** The title scan failed while the record was read (review round 46): the record still shows, and this line says why the match does not. */
export const PERSONA_SCAN_FAILED = "Couldn't find the people with the same job title on your calls, so Run research stays off until Try again reads them.";
/** The held line: what is held, why, and when the button comes back (review round 46). */
export function personaHeldLine(hold: RunHold, button: string, now: number = Date.now()): string {
  const when = backAtWords(hold.endsAt, now);
  // stopped (review round 47): the platform stopped the run, and the server lets go of it at endsAt.
  if (hold.stopped) return `The research stopped before it finished and is not saved, so ${button} stays off until the server has let go of that run, and comes back ${when}.`;
  return hold.busy
    ? `The research is already running and is not saved, so ${button} stays off until that run has had time to finish, and comes back ${when}.`
    : `The research has not come back and is not saved, so ${button} stays off in case it is still running, and comes back ${when}.`;
}
export const PERSONA_SOURCES = "Reads only your company's own calls and record. Nothing from the web or any outside source.";

type Info = {
  title: string | null;
  noTitle: boolean;
  rule: string;
  /** The title scan failed (review round 46): people and calls are null, and the record is still shown. */
  scanFailed?: boolean;
  people: number | null;
  calls: number | null;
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
      const counted = j?.scanFailed === true || (typeof j?.people === "number" && typeof j?.calls === "number");
      if (!r.ok || !j || !counted || !j.record) throw new Error("read");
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
  const researchRun = usePaidRunHold(PERSONA_MAX_S, `persona-research:${contactId}`);
  const held = researchRun.holds.research;

  const runResearch = async () => {
    if (held || busy) return;
    setBusy(true);
    setMsg(null);
    type Body = { error?: string; research?: PersonaResearchBody; writtenAt?: string; building?: boolean };
    try {
      const out = await researchRun.send<Body>("research", () => fetch(`/api/coach/remote/contacts/${contactId}/research`, { method: "POST" }));
      if (out.kind === "held" || out.kind === "skipped") return;
      if (out.kind === "refused") return setMsg((namingSignedOut(out.status, out.body) as Body | null)?.error ?? "Couldn't run the research.");
      const j = out.body;
      if (!j.research) return setMsg(j.error ?? "Couldn't run the research.");
      setResearch(j.research);
      setAt(j.writtenAt ?? null);
    } finally {
      setBusy(false);
    }
  };

  const canRun = state === "ok" && !!info && !info.noTitle && !info.scanFailed && (info.calls ?? 0) > 0;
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
      <UnsavedResult shown={!!research} />
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-primary">Research before you reach out</h3>
        <button type="button" disabled={busy || !!held || !canRun} onClick={() => void runResearch()} className="inline-flex items-center gap-1 rounded-lg border border-default px-2 py-1 text-[11px] text-primary disabled:opacity-50">
          {busy ? <Loader2 className="h-3 w-3 animate-spin" aria-hidden /> : research ? <RefreshCw className="h-3 w-3" aria-hidden /> : <Search className="h-3 w-3 text-brand" aria-hidden />}
          {research ? "Run it again" : "Run research"}
        </button>
      </div>
      <p className="text-xs text-secondary">{PERSONA_SOURCES} It shows what people with the same job title as {name} raised on your calls, with how many calls and people each point comes from. It is not a prediction about {name}, and it isn&apos;t saved.</p>

      {state === "loading" && <p className="mt-2 flex items-center gap-2 text-xs text-muted"><Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> Reading your calls…</p>}
      {state === "failed" && (
        <LoadFailedLine onRetry={load} className="mt-2 text-xs text-amber-700 dark:text-amber-300">{PERSONA_READ_FAILED}</LoadFailedLine>
      )}
      {info && state === "ok" && (
        <div className="mt-2 space-y-1 text-[11px] text-secondary">
          {info.noTitle ? (
            <p>Add {name}&apos;s job title above to find people like them on your calls.</p>
          ) : info.scanFailed || info.people === null || info.calls === null ? (
            <LoadFailedLine onRetry={load} className="text-xs text-amber-700 dark:text-amber-300">{PERSONA_SCAN_FAILED}</LoadFailedLine>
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

      {!busy && held && <p role="status" className="mt-1 text-[11px] text-amber-700 dark:text-amber-300">{personaHeldLine(held, research ? "Run it again" : "Run research")}</p>}
      {researchRun.freed === "research" && !held && !busy && <p role="alert" className="mt-1 text-xs text-amber-700 dark:text-amber-300">{PERSONA_FREED}</p>}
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
