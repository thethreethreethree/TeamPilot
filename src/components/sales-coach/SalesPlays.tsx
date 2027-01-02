"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import { MIN_CLOSED_FOR_RATE } from "@/lib/coach/remote/adoption";
import { MAX_PLAY_MESSAGES, playProblem } from "@/lib/coach/remote/salesPlays";

/**
 * Sales plays (gap C-AI-48, Gong Orchestrate, 2027-01-02). A manager names up to six tracked messages as one play,
 * gives it to everyone or to chosen reps for a run of days, and says why. Reps see the play on their live call screen,
 * ticked as they say each message. Each play's report says how often reps ran it (said every message) and what
 * happened to the deals where they did. Reps see the list and their own report too.
 */
type Status = "upcoming" | "on" | "ended";
type Play = {
  id: string;
  name: string;
  why: string | null;
  repIds: string[] | null;
  startsOn: string;
  endsOn: string | null;
  stoppedAt: string | null;
  status: Status;
  messages: Array<{ id: string; name: string; live: boolean }>;
};
type Read = { available: false; reason: string } | { available: true; today: string; canManage: boolean; plays: Play[] };
type Member = { id: string; name: string };
type LiveTracker = { id: string; name: string };
type Report = {
  calls: number;
  ran: number;
  rate: number | null;
  switchedOff: Array<{ trackerId: string; name: string; at: string | null }>;
  messages: Array<{ trackerId: string; name: string; calls: number; said: number; rate: number | null }>;
  reps: Array<{ repId: string; name: string; calls: number; ran: number; rate: number | null }>;
  deals: { deals: number; ran: number; outcomes: { saidClosed: number; saidWon: number; notClosed: number; notWon: number; saidWinRate: number | null; notWinRate: number | null } } | null;
};

const pct = (r: number | null) => (r === null ? "—" : `${Math.round(r * 100)}%`);
/** A win-rate cell: the rate, or "too few" when it has closed deals but under the minimum (supervisor round 75). */
const winCell = (won: number, closed: number, rate: number | null) => `${won} of ${closed} (${rate === null && closed > 0 ? "too few" : pct(rate)})`;
const when = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
const day = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const UNSURE = "Couldn't tell whether the play was launched. Your choices are kept: pressing Launch again won't make a second play.";

function statusText(p: Play): string {
  if (p.stoppedAt) return "Stopped";
  if (p.status === "upcoming") return `Starts ${day(p.startsOn)}`;
  if (p.status === "ended") return "Ended";
  return "On";
}

export function SalesPlays({ liveTrackers }: { liveTrackers: LiveTracker[] }) {
  const [read, setRead] = useState<Read | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [launching, setLaunching] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/coach/remote/plays");
      if (!r.ok) throw new Error(String(r.status));
      setRead((await r.json()) as Read);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  // A tracker switched off (or put live) on the trackers list above changes which messages show as on, so the list is
  // read again when the live trackers change; a failed read keeps it under "couldn't be read again".
  const liveKey = liveTrackers.map((t) => t.id).sort().join(",");
  const seenLive = useRef(liveKey);
  useEffect(() => {
    if (seenLive.current === liveKey) return;
    seenLive.current = liveKey;
    void load();
  }, [liveKey, load]);

  if (!read) {
    return failed ? (
      <LoadFailedLine onRetry={load} className="mb-3 text-sm text-amber-700 dark:text-amber-300">
        Sales plays couldn&apos;t be loaded.
      </LoadFailedLine>
    ) : (
      <p className="mb-3 text-sm text-muted">Loading sales plays…</p>
    );
  }
  if (!read.available) return <p className="mb-3 text-sm text-muted">{read.reason}</p>;

  return (
    <section className="mb-4 rounded-lg border border-default p-3" aria-label="Sales plays">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-sm font-semibold text-primary">Sales plays</h4>
        {read.canManage && !launching && (
          <button type="button" onClick={() => setLaunching(true)} className="rounded-md border border-default px-2 py-1 text-xs font-medium text-primary hover:bg-surface-raised">
            Launch a play
          </button>
        )}
      </div>
      <p className="mb-2 text-xs text-muted">
        A play is a set of messages the team says together. Reps see it on their live call screen, ticked as they say each one.
      </p>
      {failed && (
        <LoadFailedLine onRetry={load} className="mb-2 text-xs text-amber-700 dark:text-amber-300">
          The list couldn&apos;t be read again. What&apos;s shown may be out of date.
        </LoadFailedLine>
      )}
      {launching && (
        <LaunchForm
          liveTrackers={liveTrackers}
          today={read.today}
          onCancel={() => setLaunching(false)}
          onReload={load}
          onLaunched={async () => {
            setLaunching(false);
            await load();
          }}
        />
      )}
      {read.plays.filter((p) => p.status !== "upcoming").length >= 2 && <PlayCompare stamp={read.plays.map((p) => `${p.id}:${p.status}:${p.stoppedAt ?? ""}`).join("|")} />}
      {read.plays.length === 0 ? (
        <p className="text-sm text-muted">{read.canManage ? "No plays yet. Launch one from the messages below." : "No plays yet."}</p>
      ) : (
        <ul className="space-y-2">
          {read.plays.map((p) => (
            <li key={p.id} className="rounded-md border border-default p-2 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium text-primary">{p.name}</span>
                <span className={`rounded-full px-1.5 py-px text-[10px] ${p.status === "on" && !p.stoppedAt ? "border border-emerald-600/60 text-primary" : "border border-default text-secondary"}`}>
                  {statusText(p)}
                </span>
                <span className="text-xs text-muted">
                  {day(p.startsOn)}
                  {p.endsOn ? ` to ${day(p.endsOn)}` : " onwards"} · {p.repIds === null ? "Everyone" : !read.canManage ? "For you" : `${p.repIds.length} ${p.repIds.length === 1 ? "rep" : "reps"}`}
                </span>
              </div>
              {p.why && <p className="mt-1 text-xs text-secondary">{p.why}</p>}
              <p className="mt-1 text-xs text-secondary">
                {p.messages.map((m, i) => (
                  <span key={m.id}>
                    {i > 0 && " · "}
                    <span className={m.live ? "" : "text-muted line-through"} title={m.live ? undefined : "Switched off since the play was launched"}>
                      {m.name}
                    </span>
                  </span>
                ))}
              </p>
              <div className="mt-1.5 flex flex-wrap gap-2">
                <button type="button" aria-expanded={open === p.id} onClick={() => setOpen(open === p.id ? null : p.id)} className="text-xs font-medium text-primary underline">
                  {open === p.id ? "Hide report" : "Report"}
                </button>
                {read.canManage && p.status !== "ended" && !p.stoppedAt && <StopButton play={p} onStopped={load} />}
              </div>
              {open === p.id && <PlayReport playId={p.id} ended={p.status === "ended" || !!p.stoppedAt} />}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function StopButton({ play, onStopped }: { play: Play; onStopped: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [line, setLine] = useState<string | null>(null);
  const stop = async () => {
    setBusy(true);
    setLine(null);
    try {
      const r = await fetch(`/api/coach/remote/plays/${encodeURIComponent(play.id)}/stop`, { method: "POST" });
      const j = (await r.json().catch(() => ({}))) as { error?: string };
      if (!r.ok) {
        setLine(j.error ?? "Couldn't stop the play. It's still on. Try again.");
        return;
      }
      await onStopped();
    } catch {
      // Stopping twice is the first stop, so pressing again is safe.
      setLine("Couldn't tell whether the play stopped. Press Stop again: a play stops only once.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <button type="button" disabled={busy} onClick={() => void stop()} className="text-xs font-medium text-amber-800 underline disabled:opacity-50 dark:text-amber-300">
        {busy ? "Stopping…" : "Stop"}
      </button>
      {line && (
        <span role="alert" className="text-xs text-amber-700 dark:text-amber-300">
          {line}
        </span>
      )}
    </>
  );
}

function LaunchForm({ liveTrackers, today, onCancel, onLaunched, onReload }: { liveTrackers: LiveTracker[]; today: string; onCancel: () => void; onLaunched: () => Promise<void>; onReload: () => Promise<void> }) {
  const [name, setName] = useState("");
  const [why, setWhy] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [everyone, setEveryone] = useState(true);
  const [reps, setReps] = useState<string[]>([]);
  const [members, setMembers] = useState<Member[] | null>(null);
  const [membersFailed, setMembersFailed] = useState(false);
  const [startsOn, setStartsOn] = useState(today);
  const [endsOn, setEndsOn] = useState("");
  const [busy, setBusy] = useState(false);
  const [line, setLine] = useState<string | null>(null);
  // One key per set of choices: an unclear answer keeps it, so pressing Launch again is the same launch.
  const pending = useRef<{ key: string; sig: string } | null>(null);

  const loadMembers = useCallback(async () => {
    try {
      const r = await fetch("/api/coach/remote/assignable-reps");
      if (!r.ok) throw new Error(String(r.status));
      const j = (await r.json()) as { members?: Member[] };
      setMembers(j.members ?? []);
      setMembersFailed(false);
    } catch {
      setMembersFailed(true);
    }
  }, []);
  useEffect(() => {
    if (!everyone && members === null && !membersFailed) void loadMembers();
  }, [everyone, members, membersFailed, loadMembers]);

  const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  const choice = { name, trackerIds: picked, repIds: everyone ? null : reps, startsOn, endsOn: endsOn || null };
  const problem = playProblem(choice);

  const launch = async () => {
    if (problem || busy) return;
    const body = { ...choice, name: name.trim(), why: why.trim() || null };
    const sig = JSON.stringify(body);
    if (!pending.current || pending.current.sig !== sig) pending.current = { key: crypto.randomUUID(), sig };
    setBusy(true);
    setLine(null);
    try {
      const r = await fetch("/api/coach/remote/plays", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...body, clientKey: pending.current.key }) });
      const j = (await r.json().catch(() => ({}))) as { error?: string };
      if (r.ok) {
        pending.current = null;
        await onLaunched();
      } else if (r.status >= 500 || r.status === 409) {
        setLine(j.error && r.status === 409 ? j.error : UNSURE);
        // A 409 says to look at the list: read it again so the play shows if it landed (supervisor round 74).
        if (r.status === 409) void onReload();
      } else if (r.status === 429) {
        setLine("EloState is busy right now, so the play wasn't launched. Your choices are kept; try again in a moment.");
      } else {
        // Refused before anything was written: a later press is a new launch.
        pending.current = null;
        setLine(j.error ?? "The play wasn't launched.");
      }
    } catch {
      setLine(UNSURE);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      className="mb-3 space-y-2 rounded-md border border-default bg-surface-raised p-3 text-sm"
      aria-label="Launch a play"
      onSubmit={(e) => {
        e.preventDefault();
        void launch();
      }}
    >
      <label className="block text-xs text-secondary">
        Name
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} className="mt-0.5 block w-full rounded-md border border-default bg-surface px-2 py-1 text-sm text-primary" placeholder="For example: Spring bundle" />
      </label>
      <label className="block text-xs text-secondary">
        Why (optional, reps see it)
        <textarea value={why} onChange={(e) => setWhy(e.target.value)} maxLength={500} rows={2} className="mt-0.5 block w-full rounded-md border border-default bg-surface px-2 py-1 text-sm text-primary" />
      </label>
      <fieldset>
        <legend className="text-xs text-secondary">
          Messages ({picked.length} of up to {MAX_PLAY_MESSAGES})
        </legend>
        {liveTrackers.length === 0 ? (
          <p className="text-xs text-muted">No live messages yet. Add a tracker below first.</p>
        ) : (
          <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
            {liveTrackers.map((t) => (
              <label key={t.id} className="flex items-center gap-1.5 text-sm text-primary">
                <input type="checkbox" checked={picked.includes(t.id)} disabled={!picked.includes(t.id) && picked.length >= MAX_PLAY_MESSAGES} onChange={() => setPicked(toggle(picked, t.id))} />
                {t.name}
              </label>
            ))}
          </div>
        )}
      </fieldset>
      <fieldset>
        <legend className="text-xs text-secondary">For</legend>
        <div className="mt-1 flex gap-4">
          <label className="flex items-center gap-1.5">
            <input type="radio" name="play-for" checked={everyone} onChange={() => setEveryone(true)} /> Everyone
          </label>
          <label className="flex items-center gap-1.5">
            <input type="radio" name="play-for" checked={!everyone} onChange={() => setEveryone(false)} /> Chosen reps
          </label>
        </div>
        {!everyone &&
          (membersFailed ? (
            <LoadFailedLine onRetry={loadMembers} className="mt-1 text-xs text-amber-700 dark:text-amber-300">
              Your team couldn&apos;t be loaded.
            </LoadFailedLine>
          ) : members === null ? (
            <p className="mt-1 text-xs text-muted">Loading your team…</p>
          ) : members.length === 0 ? (
            <p className="mt-1 text-xs text-muted">No one to choose yet.</p>
          ) : (
            <div className="mt-1 flex max-h-40 flex-wrap gap-x-4 gap-y-1 overflow-y-auto">
              {members.map((m) => (
                <label key={m.id} className="flex items-center gap-1.5">
                  <input type="checkbox" checked={reps.includes(m.id)} onChange={() => setReps(toggle(reps, m.id))} />
                  {m.name}
                </label>
              ))}
            </div>
          ))}
      </fieldset>
      <div className="flex flex-wrap gap-4">
        <label className="text-xs text-secondary">
          Starts
          <input type="date" value={startsOn} onChange={(e) => setStartsOn(e.target.value)} className="mt-0.5 block rounded-md border border-default bg-surface px-2 py-1 text-sm text-primary" />
        </label>
        <label className="text-xs text-secondary">
          Ends (optional)
          <input type="date" value={endsOn} min={startsOn} onChange={(e) => setEndsOn(e.target.value)} className="mt-0.5 block rounded-md border border-default bg-surface px-2 py-1 text-sm text-primary" />
        </label>
      </div>
      {problem && (name || picked.length > 0) && <p className="text-xs text-muted">{problem}</p>}
      {line && (
        <p role="alert" className="text-xs text-amber-700 dark:text-amber-300">
          {line}
        </p>
      )}
      <div className="flex gap-2">
        <button type="submit" disabled={!!problem || busy} className="rounded-lg bg-ember-400 px-3 py-1 text-xs font-semibold text-ink-950 disabled:opacity-50">
          {busy ? "Launching…" : "Launch"}
        </button>
        <button type="button" onClick={onCancel} disabled={busy} className="rounded-md border border-default px-3 py-1 text-xs text-secondary">
          Cancel
        </button>
      </div>
    </form>
  );
}

function PlayReport({ playId, ended }: { playId: string; ended: boolean }) {
  const [rep, setRep] = useState<Report | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/coach/remote/plays/${encodeURIComponent(playId)}/report`);
      // Too many reads in a minute is EloState being busy, not a failed report (supervisor round 74).
      setBusy(r.status === 429);
      if (!r.ok) throw new Error(String(r.status));
      setRep((await r.json()) as Report);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [playId]);
  useEffect(() => {
    void load();
  }, [load]);

  if (!rep)
    return failed ? (
      <LoadFailedLine onRetry={load} className="mt-2 text-xs text-amber-700 dark:text-amber-300">
        {busy ? "Too many reports were opened in the last minute. Try again in a minute." : "This play\u2019s report couldn\u2019t be built."}
      </LoadFailedLine>
    ) : (
      <p className="mt-2 text-xs text-muted">Building the report…</p>
    );

  const o = rep.deals?.outcomes;
  return (
    <div className="mt-2 space-y-2 border-t border-default pt-2 text-xs">
      {rep.switchedOff.filter((m) => m.at).map((m) => (
        <p key={m.trackerId} className="text-amber-700 dark:text-amber-300">
          {m.name} was switched off on {when(m.at!)}. Calls after that are judged on the messages still on, as the live call screen asks for them.
        </p>
      ))}
      {rep.switchedOff.some((m) => !m.at) && (
        <p className="text-amber-700 dark:text-amber-300">
          {rep.switchedOff.filter((m) => !m.at).map((m) => m.name).join(", ")} {rep.switchedOff.filter((m) => !m.at).length === 1 ? "was" : "were"} switched off before EloState kept the time it happened, so calls after that count as not running the play.
        </p>
      )}
      <p className="text-secondary">
        {rep.calls === 0 ? (
          ended
            ? "No analyzed call fell inside this play. A call counted once it was analyzed, when every message listened to it."
            : "No analyzed calls inside this play yet. A call counts once it's analyzed, when every message listens to it."
        ) : (
          <>
            <b className="text-primary">{pct(rep.rate)}</b> of {rep.calls} {rep.calls === 1 ? "call" : "calls"} ran the play (every message said): {rep.ran}.
          </>
        )}
      </p>
      {rep.calls > 0 && (
        <>
          <table className="w-full text-left">
            <caption className="sr-only">Each message&apos;s share of the play&apos;s calls</caption>
            <thead>
              <tr className="text-muted">
                <th className="font-medium">Message</th>
                <th className="font-medium">Said on</th>
              </tr>
            </thead>
            <tbody>
              {rep.messages.map((m) => (
                <tr key={m.trackerId}>
                  <td className="text-primary">{m.name}</td>
                  <td className="text-secondary">
                    {pct(m.rate)} ({m.said} of {m.calls})
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <table className="w-full text-left">
            <caption className="sr-only">How often each rep ran the play</caption>
            <thead>
              <tr className="text-muted">
                <th className="font-medium">Rep</th>
                <th className="font-medium">Ran it</th>
              </tr>
            </thead>
            <tbody>
              {rep.reps.map((r) => (
                <tr key={r.repId}>
                  <td className="text-primary">{r.name}</td>
                  <td className="text-secondary">
                    {r.ran} of {r.calls} ({pct(r.rate)})
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      {rep.deals && rep.deals.deals > 0 && o && (
        <div className="text-secondary">
          <p>
            Deals with a call in the play: {rep.deals.deals}. The play was run on at least one call of {rep.deals.ran}.
          </p>
          <p>
            Closed deals won where it was run: {o.saidWon} of {o.saidClosed} ({pct(o.saidWinRate)}). Where it wasn&apos;t: {o.notWon} of {o.notClosed} ({pct(o.notWinRate)}).
          </p>
          <p className="text-muted">
            A win rate shows from {MIN_CLOSED_FOR_RATE} closed deals on a side. This is what happened alongside the play, not proof that it won the deal.
          </p>
        </div>
      )}
    </div>
  );
}

type CompareRow = {
  id: string;
  name: string;
  status: Status;
  stoppedAt: string | null;
  calls: number;
  ran: number;
  rate: number | null;
  switchedOff: number;
  /** Of those, switched off before EloState kept the time: calls after it still count it. */
  switchedOffUntimed: number;
  deals: Report["deals"];
  /** This play's calls couldn't be read this time (the others could). */
  unread?: boolean;
};

/** The gap between the two win rates, where both show; null otherwise. */
const gapOf = (r: CompareRow) => {
  const o = r.deals?.outcomes;
  return o && o.saidWinRate !== null && o.notWinRate !== null ? o.saidWinRate - o.notWinRate : null;
};

/** Order: plays with both win rates by their gap (largest first), then the rest by how often they were run. */
export function compareOrder(rows: CompareRow[]): CompareRow[] {
  return [...rows].sort((a, b) => {
    if (!!a.unread !== !!b.unread) return a.unread ? 1 : -1;
    const ga = gapOf(a);
    const gb = gapOf(b);
    if (ga !== null && gb !== null) return gb - ga || a.name.localeCompare(b.name);
    if (ga !== null) return -1;
    if (gb !== null) return 1;
    return (b.rate ?? -1) - (a.rate ?? -1) || b.calls - a.calls || a.name.localeCompare(b.name);
  });
}

/**
 * Compare plays (gap C-DASH-23, 2027-01-02): every started play in one table, counted as its own report counts it
 * (/plays/compare reads through playReports.ts). Shown when asked, since it reads every play's calls.
 */
function PlayCompare({ stamp }: { stamp: string }) {
  const [shown, setShown] = useState(false);
  const [rows, setRows] = useState<{ plays: CompareRow[]; more: boolean } | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/coach/remote/plays/compare");
      setBusy(r.status === 429);
      if (!r.ok) throw new Error(String(r.status));
      const got = (await r.json()) as { plays: Array<Partial<CompareRow> & Pick<CompareRow, "id" | "name" | "status" | "stoppedAt">>; more: boolean };
      setRows({ more: got.more, plays: got.plays.map((p) => ({ calls: 0, ran: 0, rate: null, switchedOff: 0, switchedOffUntimed: 0, deals: null, ...p })) });
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);
  // Read when shown, and again when the list changes (a play launched or stopped) or the table is shown again
  // (supervisor round 75: it kept the first numbers until the page was reloaded).
  useEffect(() => {
    if (shown) void load();
  }, [shown, stamp, load]);

  return (
    <div className="mb-3">
      <button type="button" aria-expanded={shown} onClick={() => setShown(!shown)} className="text-xs font-medium text-primary underline">
        {shown ? "Hide the comparison" : "Compare plays"}
      </button>
      {shown &&
        (!rows ? (
          failed ? (
            <LoadFailedLine onRetry={load} className="mt-2 text-xs text-amber-700 dark:text-amber-300">
              {busy ? "The plays were compared too often in the last minute. Try again in a minute." : "The plays couldn\u2019t be compared."}
            </LoadFailedLine>
          ) : (
            <p className="mt-2 text-xs text-muted">Comparing the plays…</p>
          )
        ) : (
          <div className="mt-2 overflow-x-auto text-xs">
            <table className="w-full text-left">
              <caption className="sr-only">Each started play: how often it was run and the win rate of closed deals where it was run and where it wasn&apos;t</caption>
              <thead>
                <tr className="text-muted">
                  <th className="font-medium">Play</th>
                  <th className="font-medium">Ran it</th>
                  <th className="font-medium">Won where run</th>
                  <th className="font-medium">Won where not</th>
                </tr>
              </thead>
              <tbody>
                {compareOrder(rows.plays).map((r) => {
                  const o = r.deals?.outcomes;
                  return (
                    <tr key={r.id} className="align-top">
                      <td className="text-primary">
                        {r.name}
                        {r.stoppedAt ? " (stopped)" : r.status === "ended" ? " (ended)" : ""}
                        {r.switchedOff > r.switchedOffUntimed && <span className="block text-amber-700 dark:text-amber-300">A message was switched off: calls after that are judged on the messages still on.</span>}
                        {r.switchedOffUntimed > 0 && <span className="block text-amber-700 dark:text-amber-300">A message was switched off before EloState kept the time it happened, so calls after that count as not running the play.</span>}
                      </td>
                      <td className="text-secondary">
                        {r.unread
                          ? "Its calls couldn’t be read this time. Open its report, or compare again."
                          : r.calls === 0
                            ? r.status === "ended"
                              ? "No analyzed call fell inside it"
                              : "No analyzed calls yet"
                            : `${r.ran} of ${r.calls} (${pct(r.rate)})`}
                      </td>
                      <td className="text-secondary">{o ? winCell(o.saidWon, o.saidClosed, o.saidWinRate) : "—"}</td>
                      <td className="text-secondary">{o ? winCell(o.notWon, o.notClosed, o.notWinRate) : "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p className="mt-1 text-muted">
              Plays with both win rates come first, by the gap between them; a win rate shows from {MIN_CLOSED_FOR_RATE} closed deals on a side. This is what
              happened alongside each play, not proof that a play won a deal.
              {rows.more && " Only the 20 latest started plays are compared."}
            </p>
          </div>
        ))}
    </div>
  );
}
