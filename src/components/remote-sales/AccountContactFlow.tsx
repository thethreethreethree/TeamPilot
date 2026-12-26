"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import { sendJson } from "@/lib/http/fetchJson";

/**
 * C-ENG-25 (2026-12-26; Gong's Engage Accounts view "add to flow"): put one of an account's people into a flow from the
 * account page. An enrolment names a deal, and only someone on that deal now (E38, onDeal.ts), so the person is offered
 * the account's deals they are on, open ones first and a won or lost one with its status named (review round 54: as the
 * deal panel, a flow is not limited to open deals); the enrolments route still checks both rules and the opt-out. A second Add for the same flow is refused there (one flow per person, 0377), so after a press the
 * server did not answer, pressing again is safe and the page says so.
 */
type Flow = { id: string; name: string };

export function AccountContactFlow({ contactId, contactName, deals }: { contactId: string; contactName: string; deals: Array<{ id: string; name: string }> }) {
  const [open, setOpen] = useState(false);
  const [flows, setFlows] = useState<Flow[] | null>(null);
  const [flowsFailed, setFlowsFailed] = useState(false);
  const [flowId, setFlowId] = useState("");
  const [picked, setDealId] = useState(deals[0]?.id ?? "");
  // A reload can drop the deal picked before it (closed, or they left it): fall back to the first one they are on.
  const dealId = deals.some((d) => d.id === picked) ? picked : (deals[0]?.id ?? "");
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ text: string; bad: boolean } | null>(null);

  const loadFlows = useCallback(async () => {
    setFlowsFailed(false);
    try {
      const r = await fetch("/api/coach/remote/engage/flows", { cache: "no-store" });
      if (!r.ok) throw new Error(String(r.status));
      const j = (await r.json()) as { flows?: Flow[] };
      if (!Array.isArray(j.flows)) throw new Error("bad shape");
      setFlows(j.flows);
    } catch {
      setFlowsFailed(true);
    }
  }, []);

  const show = () => {
    setOpen(true);
    if (!flows) void loadFlows();
  };

  const add = async () => {
    const deal = deals.find((d) => d.id === dealId);
    const flow = (flows ?? []).find((f) => f.id === flowId);
    if (!deal || !flow) return;
    setSaving(true);
    setMsg(null);
    try {
      const r = await sendJson("/api/coach/remote/engage/enrolments", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "enrol", flowId: flow.id, prospectId: deal.id, contactId }) });
      if (r.ok) {
        setMsg({ text: `Added to “${flow.name}” on ${deal.name}. Their steps are on Engage → Today for the deal's rep; if that isn't you, look under Team.`, bad: false });
        setFlowId("");
      } else if (r.unknown) {
        setMsg({ text: "The server did not answer, so they may have been added. Pressing Add again is safe: it says so if they are already in that flow.", bad: true });
      } else {
        setMsg({ text: typeof r.j?.error === "string" && r.j.error ? r.j.error : "Couldn't add them to the flow.", bad: true });
      }
    } finally {
      setSaving(false);
    }
  };

  if (!open) {
    return (
      <button type="button" onClick={show} className="text-[11px] text-secondary underline-offset-2 hover:text-primary hover:underline">
        Add to a flow
      </button>
    );
  }
  const field = "rounded-lg border border-default bg-base px-1.5 py-1 text-xs text-primary";
  return (
    <div className="mt-1 flex w-full flex-wrap items-center gap-1.5 rounded-lg border border-default p-1.5">
      {deals.length > 1 ? (
        <select value={dealId} onChange={(e) => setDealId(e.currentTarget.value)} aria-label={`Deal for ${contactName}`} className={field}>
          {deals.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
      ) : (
        <span className="text-[11px] text-muted">On {deals[0]?.name}</span>
      )}
      {flowsFailed ? (
        <span role="alert" className="text-[11px] text-secondary">
          Couldn&apos;t load your flows.{" "}
          <button type="button" onClick={() => void loadFlows()} className="underline underline-offset-2 hover:text-primary">Try again</button>
        </span>
      ) : flows && flows.length === 0 ? (
        <span className="text-[11px] text-secondary">No flows yet. <Link href="/dashboard/remote-sales/engage" className="underline underline-offset-2 hover:text-primary">Make one on Engage</Link></span>
      ) : (
        <select value={flowId} onChange={(e) => setFlowId(e.currentTarget.value)} aria-label={`Flow for ${contactName}`} disabled={!flows} className={field}>
          <option value="">{flows ? "Pick a flow…" : "Loading flows…"}</option>
          {(flows ?? []).map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
        </select>
      )}
      <button type="button" disabled={saving || !flowId || !dealId} onClick={() => void add()} className="rounded-lg border border-default px-2 py-1 text-xs text-primary disabled:opacity-50">{saving ? "Adding…" : "Add"}</button>
      <button type="button" onClick={() => setOpen(false)} className="px-1 text-[11px] text-muted hover:text-primary">Close</button>
      {msg && <span role={msg.bad ? "alert" : "status"} className="w-full text-[11px] text-secondary">{msg.text}</span>}
    </div>
  );
}
