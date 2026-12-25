"use client";

import { useCallback, useEffect, useState } from "react";
import { CheckCircle2 } from "lucide-react";
import { sendJson } from "@/lib/http/fetchJson";
import { useBusyLatch } from "@/lib/hooks/useSubmitLatch";
import LoadFailedLine from "@/components/ui/LoadFailedLine";

/**
 * A customer's onboarding checklist (0541; Gong gap C-CS-08). The company's steps, each ticked as it is done; the
 * status is the server's verdict (onboarding.ts), shown as it comes (§2.2). Hidden for an account with no won deal —
 * onboarding starts at the win. A failed read says so rather than showing an empty checklist.
 */
type Step = { name: string; done: boolean; at: string | null };
type Data = { steps: Step[]; done: number; total: number; status: "none" | "onboarding" | "stalled" | "complete" };
const day = (s: string) => new Date(s).toLocaleDateString(undefined, { dateStyle: "medium" });

export function AccountOnboarding({ accountId }: { accountId: string }) {
  const [d, setD] = useState<Data | null>(null);
  const [failed, setFailed] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const { busy, run } = useBusyLatch();
  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/coach/remote/accounts/${accountId}/onboarding`, { cache: "no-store" });
      if (!r.ok) throw new Error();
      const j = (await r.json()) as Partial<Data>;
      // A reply of the wrong shape is a failed read, never a crash of the whole account page.
      if (!Array.isArray(j.steps) || typeof j.status !== "string") throw new Error();
      setD(j as Data);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [accountId]);
  useEffect(() => {
    void load();
  }, [load]);

  const mark = (step: string, done: boolean) =>
    run(async () => {
      setMsg(null);
      const r = await sendJson(`/api/coach/remote/accounts/${accountId}/onboarding`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ step, done }) });
      if (!r.ok) { if (r.unknown) await load(); return setMsg(r.j?.error ?? "Couldn't save that step."); }
      await load();
    });

  if (failed && !d) return <section aria-label="Onboarding" className="rounded-xl border border-default bg-surface p-4"><LoadFailedLine onRetry={() => load()} className="text-xs text-amber-700 dark:text-amber-300">Couldn&apos;t load onboarding just now.</LoadFailedLine></section>;
  if (!d || d.status === "none") return null;
  return (
    <section aria-label="Onboarding" className="rounded-xl border border-default bg-surface p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="flex items-center gap-1.5 text-sm font-semibold text-primary"><CheckCircle2 className="h-4 w-4 text-brand" aria-hidden /> Onboarding</h2>
        <span className="text-xs tabular-nums text-secondary">{d.done} of {d.total} done</span>
        {d.status === "stalled" && <span title="No step done in the last 14 days (counted from the win when none is done yet)" className="rounded-full bg-red-600 px-1.5 py-0.5 text-[10px] font-semibold text-white">Stalled</span>}
        {d.status === "complete" && <span className="rounded-full bg-brand/20 px-1.5 py-0.5 text-[10px] font-semibold text-primary">Onboarded</span>}
      </div>
      <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-base" aria-hidden>
        <div className={`h-full ${d.status === "stalled" ? "bg-red-600" : "bg-brand"}`} style={{ width: `${d.total ? Math.round((d.done / d.total) * 100) : 0}%` }} />
      </div>
      <ol className="mt-3 space-y-1.5">
        {d.steps.map((s) => (
          <li key={s.name} className="flex items-center gap-2 text-xs">
            <label className="inline-flex items-center gap-2 text-primary">
              <input type="checkbox" checked={s.done} disabled={busy} onChange={(e) => void mark(s.name, e.currentTarget.checked)} />
              <span className={s.done ? "text-secondary line-through" : ""}>{s.name}</span>
            </label>
            {s.done && s.at && <span className="text-[10px] text-muted">done {day(s.at)}</span>}
          </li>
        ))}
      </ol>
      {failed && <p role="alert" className="mt-2 text-[11px] text-amber-700 dark:text-amber-300">Couldn&apos;t refresh onboarding just now — this may be out of date.</p>}
      {msg && <p role="status" className="mt-2 text-[11px] text-amber-700 dark:text-amber-300">{msg}</p>}
    </section>
  );
}
