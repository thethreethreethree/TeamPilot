"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";

/**
 * Online Sales Leaderboard → a teammate (founder revision 2026-12-13: "click each rep and see their Objection section,
 * metrics and sessions… so reps can learn from other reps"; picker: approved clips only, never full sessions).
 *
 * Their numbers come from the board row the caller already has. Their objection strengths come from
 * /api/coach/remote/peers/[repId] (labels and rates only). Their calls arrive only as clips they approved for the team,
 * from the company Library — the same route that never tells a peer an unapproved item exists.
 */
type Strength = { type: string; label: string; raised: number; handled: number; rate: number | null };
type Peer = { name: string; days: number; calls: number; callsRead: number; struggle: Strength[]; well: Strength[] };
type Clip = { id: string; repId?: string; clip: { title: string } | null; callLabel: string | null; folderName: string };

const pct = (r: number | null) => (r === null ? "—" : `${Math.round(r * 100)}%`);

export function PeerPanel({ repId, total, counted, pitchesTotal }: { repId: string; total: number; counted: number; pitchesTotal: number }) {
  const [peer, setPeer] = useState<Peer | null>(null);
  const [peerFailed, setPeerFailed] = useState(false);
  const [clips, setClips] = useState<Clip[] | null>(null);
  const [clipsFailed, setClipsFailed] = useState(false);

  useEffect(() => {
    let live = true;
    fetch(`/api/coach/remote/peers/${repId}`)
      .then(async (r) => { if (!r.ok) throw new Error(String(r.status)); return (await r.json()) as Peer; })
      .then((p) => { if (live) setPeer(p); })
      .catch(() => { if (live) setPeerFailed(true); });
    fetch("/api/coach/remote/library?scope=company")
      .then(async (r) => { if (!r.ok) throw new Error(String(r.status)); return (await r.json()) as { available: boolean; items?: Clip[] }; })
      .then((w) => { if (live) setClips(w.available ? (w.items ?? []).filter((i) => i.repId === repId) : []); })
      .catch(() => { if (live) setClipsFailed(true); });
    return () => { live = false; };
  }, [repId]);

  const list = (title: string, items: Strength[], tone: "green" | "amber") => (
    <div className="space-y-1">
      <p className="text-[11px] font-semibold text-secondary">{title}</p>
      {items.length === 0 ? (
        <p className="text-[11px] text-muted">Nothing yet — needs a type raised on at least two calls.</p>
      ) : (
        <ul className="space-y-0.5">
          {items.map((t) => (
            <li key={t.type} className="flex items-center justify-between gap-2 text-[12px]">
              <span className="text-primary">{t.label}</span>
              <span className={`tabular-nums font-semibold ${tone === "green" ? "text-emerald-700 dark:text-emerald-400" : "text-amber-700 dark:text-amber-400"}`}>
                {pct(t.rate)} <span className="font-normal text-muted">of {t.raised}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );

  return (
    <div className="space-y-3 rounded-lg border border-default bg-base px-3 py-3" aria-label="Teammate details">
      <div className="flex flex-wrap gap-4 text-[12px]">
        <span><span className="font-semibold text-primary tabular-nums">{total}</span> <span className="text-muted">points</span></span>
        <span><span className="font-semibold text-primary tabular-nums">{counted}/{pitchesTotal}</span> <span className="text-muted">calls counted</span></span>
      </div>

      {!peer && !peerFailed && <p className="flex items-center gap-2 text-[11px] text-muted"><Loader2 className="h-3 w-3 animate-spin" aria-hidden /> Loading objections…</p>}
      {peerFailed && <p role="alert" className="text-[11px] text-amber-700 dark:text-amber-400">Their objections couldn&apos;t be loaded.</p>}
      {peer && (
        peer.callsRead === 0 ? (
          <p className="text-[11px] text-muted">No calls read for objections in the last {peer.days} days.</p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {list("Handles well", peer.well, "green")}
            {list("Struggles with", peer.struggle, "amber")}
          </div>
        )
      )}

      <div className="space-y-1">
        <p className="text-[11px] font-semibold text-secondary">Clips they shared with the team</p>
        {!clips && !clipsFailed && <p className="text-[11px] text-muted">Loading…</p>}
        {clipsFailed && <p role="alert" className="text-[11px] text-amber-700 dark:text-amber-400">Their clips couldn&apos;t be loaded.</p>}
        {clips && clips.length === 0 && <p className="text-[11px] text-muted">None yet. A call reaches the team only once the rep approves it.</p>}
        {clips && clips.length > 0 && (
          <ul className="space-y-0.5">
            {clips.slice(0, 5).map((c) => (
              <li key={c.id}>
                <Link href={`/dashboard/remote-sales/library?scope=company&item=${c.id}`} className="text-[12px] text-brand hover:underline">
                  {c.clip?.title || c.callLabel || c.folderName || "A shared call"}
                </Link>
              </li>
            ))}
          </ul>
        )}
        {clips && clips.length > 0 && (
          <Link href={`/dashboard/remote-sales/library?scope=company&rep=${repId}`} className="text-[11px] text-brand hover:underline">
            All {clips.length} in the Library
          </Link>
        )}
      </div>
    </div>
  );
}
