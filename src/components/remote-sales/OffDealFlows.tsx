"use client";

import { useCallback, useEffect, useState } from "react";
import { errorText } from "@/lib/http/errorText";

/**
 * Engage E39 (workflow continuity for E37): in the deal panel, right under the contacts, the people taken off this
 * deal who are still in one of its flows — with "Take out of flow" beside each. Taking someone off a deal deliberately
 * doesn't end their flow (they may still be worked), so the next decision is offered where the rep just made the first
 * one, instead of surfacing later on Today. Nothing happens without the click. Renders nothing when there's no one; a
 * failed read is said, never shown as "no one".
 */
type Item = { enrolmentId: string; contactName: string | null; flowName: string; state: string; offDealAt?: string | null };

export function OffDealFlows({ dealId }: { dealId: string }) {
  const [items, setItems] = useState<Item[] | null>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/coach/remote/engage/enrolments?prospectId=${encodeURIComponent(dealId)}`, { cache: "no-store" });
      if (!r.ok) throw new Error(String(r.status));
      const j = (await r.json()) as { items?: Item[] };
      setItems((j.items ?? []).filter((i) => i.offDealAt && (i.state === "active" || i.state === "paused")));
    } catch {
      setItems(null);
    }
  }, [dealId]);
  useEffect(() => {
    void load();
  }, [load]);

  const takeOut = async (enrolmentId: string) => {
    setBusy(enrolmentId);
    setErr(null);
    try {
      const r = await fetch("/api/coach/remote/engage/enrolments", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "step", enrolmentId, kind: "remove" }) });
      const j = (await r.json().catch(() => ({}))) as { error?: string };
      if (!r.ok) throw new Error(j.error ?? "Couldn't take them out of the flow.");
      await load();
    } catch (e) {
      setErr(errorText(e, "Couldn't take them out of the flow."));
    } finally {
      setBusy(null);
    }
  };

  if (items === null) return <p role="status" className="mt-2 text-[11px] text-muted">Couldn&apos;t check whether anyone taken off this deal is still in a flow.</p>;
  if (!items.length) return null;
  return (
    <div className="mt-2 rounded-lg border border-amber-500/40 p-2" aria-label="Taken off this deal, still in a flow">
      <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-300">Taken off this deal, still in a flow</p>
      <ul className="mt-1 space-y-1">
        {items.map((i) => (
          <li key={i.enrolmentId} className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-primary">{i.contactName ?? "Someone"}</span>
            <span className="text-muted">in {i.flowName}{i.state === "paused" ? " (paused)" : ""}</span>
            <button type="button" disabled={busy !== null} onClick={() => void takeOut(i.enrolmentId)} className="text-[11px] text-secondary underline-offset-2 hover:text-primary hover:underline disabled:opacity-50">
              {busy === i.enrolmentId ? "Taking out…" : "Take out of flow"}
            </button>
          </li>
        ))}
      </ul>
      {err && <p role="alert" className="mt-1 text-[11px] text-amber-700 dark:text-amber-300">{err}</p>}
    </div>
  );
}
