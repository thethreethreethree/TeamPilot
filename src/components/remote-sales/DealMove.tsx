"use client";

import { useEffect, useState } from "react";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import { useIsSalesCoachManager } from "@/lib/hooks/useCurrentUserRole";

/**
 * Move a deal to another rep (0457; revenue plan R13, founder picker 2026-12-08 "Move whole deal"; Gong F26.3).
 * Shown to company admins only — the same rule the database applies (isSalesCoachManager = an admin role or Sales Coach
 * admin; rss_move_deal checks it again, with the reporting tree and MFA, and its refusal is shown in its own words).
 * The deal's open to-dos and flow steps go to the new rep; its past calls stay with whoever made them.
 */
type Person = { id: string; name: string };

export function DealMove({ repId, busy, post }: { repId: string; busy: boolean; post: (body: Record<string, unknown>, onOk?: (j: Record<string, unknown>) => void) => Promise<boolean> }) {
  const canMove = useIsSalesCoachManager();
  const [open, setOpen] = useState(false);
  const [people, setPeople] = useState<Person[] | null>(null);
  const [teamFailed, setTeamFailed] = useState(false);
  // Try again reads the team once more (2026-12-24 sweep: it said to try again later).
  const [teamTry, setTeamTry] = useState(0);
  const [to, setTo] = useState("");
  const [done, setDone] = useState<string | null>(null);
  useEffect(() => {
    if (!open || people) return;
    let live = true;
    fetch("/api/team")
      .then(async (r) => {
        if (!r.ok) throw new Error(String(r.status));
        return (await r.json()) as { members?: Array<{ id: string; full_name?: string | null }> };
      })
      .then((d) => {
        if (live) setPeople((d.members ?? []).map((m) => ({ id: m.id, name: m.full_name ?? "Unnamed teammate" })));
      })
      // A failed team read is said, never shown as "no one to move it to".
      .catch(() => {
        if (live) setTeamFailed(true);
      });
    return () => {
      live = false;
    };
  }, [open, people, teamTry]);

  if (!canMove) return null;
  const others = (people ?? []).filter((p) => p.id !== repId);
  const move = async () => {
    const name = others.find((p) => p.id === to)?.name ?? "them";
    let n = 0;
    if (await post({ action: "move", toRep: to }, (j) => { n = typeof j.todosMoved === "number" ? j.todosMoved : 0; })) {
      setDone(`Moved to ${name}${n ? ` with ${n} open to-do${n === 1 ? "" : "s"}` : ""}.`);
      setOpen(false);
      setTo("");
    }
  };
  return (
    <div className="text-xs" aria-label="Move deal">
      {!open ? (
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" disabled={busy} onClick={() => { setOpen(true); setDone(null); }} className="rounded-lg border border-default px-2 py-1 text-[11px] text-primary hover:bg-surface-raised disabled:opacity-50">
            Move to another rep
          </button>
          {done && <span role="status" className="text-[11px] text-secondary">{done}</span>}
        </div>
      ) : (
        <div className="space-y-1 rounded-lg border border-default p-2">
          <p className="text-[11px] text-secondary">Its open to-dos and flow steps go with it. Past calls stay with the rep who made them.</p>
          {teamFailed ? (
            <LoadFailedLine onRetry={() => { setTeamFailed(false); setTeamTry((n) => n + 1); }} className="text-[11px] text-muted">Couldn&apos;t read the team, so there&apos;s no one to pick.</LoadFailedLine>
          ) : !people ? (
            <p className="text-[11px] text-muted">Loading the team…</p>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <select aria-label="New rep" value={to} onChange={(e) => setTo(e.currentTarget.value)} className="rounded-lg border border-default bg-base px-2 py-1 text-xs text-primary">
                <option value="">Choose a rep…</option>
                {others.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
              <button type="button" disabled={busy || !to} onClick={() => void move()} className="rounded-lg bg-brand px-2 py-1 text-[11px] font-semibold text-white disabled:opacity-50">
                Move deal
              </button>
            </div>
          )}
          <button type="button" onClick={() => setOpen(false)} className="text-[11px] text-muted underline-offset-2 hover:underline">Cancel</button>
        </div>
      )}
    </div>
  );
}

/** The deal's moves, newest first, for the Activity tab: "Moved from A to B by C". */
export function DealMoves({ moves, actors }: { moves: Array<{ from: string; to: string; by: string; todosMoved: number; at: string }>; actors: Record<string, string> }) {
  if (!moves.length) return null;
  const who = (id: string) => actors[id] ?? "A teammate";
  return (
    <div className="mb-2">
      <p className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-muted">Moved between reps</p>
      <ul className="space-y-0.5 text-xs text-secondary">
        {moves.map((m, i) => (
          <li key={`${m.at}-${i}`}>
            {new Date(m.at).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}: moved from {who(m.from)} to {who(m.to)} by {who(m.by)}
            {m.todosMoved ? ` · ${m.todosMoved} open to-do${m.todosMoved === 1 ? "" : "s"} went with it` : ""}
          </li>
        ))}
      </ul>
    </div>
  );
}
