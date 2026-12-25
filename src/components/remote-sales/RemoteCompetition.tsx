"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import { SUPERSEDED } from "@/lib/hooks/useLatestOnly";
import { Loader2, Trophy } from "lucide-react";
import { MEASURE_LABEL, LIMITS, type CompetitionMeasure, type CompetitionStatus, type Tally } from "@/lib/coach/remote/competition";
import { sendJson } from "@/lib/http/fetchJson";

/**
 * Online Sales → Competition (Action mode; founder revision 2026-12-13: "team vs team or 1-on-1, a prize, your stats vs
 * theirs, live results"). Managers set one up; everyone sees each side's score, each rep's number, the prize and the
 * time left. Live competitions refresh every 30 seconds while the page is open. Results come from the same scored
 * calls as the Leaderboard (the route), so the two never disagree.
 */
type Comp = {
  id: string; title: string; measure: CompetitionMeasure; prize: string | null; startsAt: string; endsAt: string;
  status: CompetitionStatus; oneOnOne: boolean; canCancel: boolean;
  sideA: { name: string; reps: string[] }; sideB: { name: string; reps: string[] };
  results: Tally | null; capped: boolean; scoresHidden: boolean;
};
type Wire = { competitions: Comp[]; isManager: boolean; names: Record<string, string>; people: Array<{ id: string; name: string }>; meId: string; notReady?: string };

const REFRESH_MS = 30_000;

function timeLeft(endsAt: string, now: number): string {
  const ms = Date.parse(endsAt) - now;
  if (ms <= 0) return "Ended";
  const h = Math.floor(ms / 3_600_000);
  if (h >= 48) return `${Math.floor(h / 24)} days left`;
  if (h >= 1) return `${h} h left`;
  return `${Math.max(1, Math.round(ms / 60_000))} min left`;
}
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
/** The last day a competition runs: its end is the exclusive midnight after that day (review 2026-12-15: Dec 1 – Dec 31 read "Dec 1 – Jan 1"). */
const lastDay = (endsAt: string) => day(new Date(Date.parse(endsAt) - 1).toISOString());
/** Local midnight after a YYYY-MM-DD day — by the calendar, so a daylight-saving night is not an hour off. */
const midnightAfter = (d: string) => {
  const [y, m, dd] = d.split("-").map(Number);
  return new Date(y!, (m ?? 1) - 1, (dd ?? 1) + 1).toISOString();
};
const STATUS_LABEL: Record<CompetitionStatus, string> = { live: "Live", upcoming: "Starts soon", ended: "Ended", cancelled: "Cancelled" };

export function RemoteCompetition() {
  const [wire, setWire] = useState<Wire | null>(null);
  const [failed, setFailed] = useState(false);
  const [creating, setCreating] = useState(false);
  // A cancel that failed did nothing visible (review 2026-12-14); the manager is now told.
  const [cancelErr, setCancelErr] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const seq = useRef(0);
  // The newest read, so a read that a newer one took over can wait for that one's answer.
  const latestRead = useRef<Promise<Comp[] | null | typeof SUPERSEDED> | null>(null);

  // One read of the list: the competitions it read, null when it failed, or SUPERSEDED when a newer read took over.
  const readOnce = useCallback(async (): Promise<Comp[] | null | typeof SUPERSEDED> => {
    const mine = ++seq.current;
    try {
      const r = await fetch("/api/coach/remote/competitions");
      if (!r.ok) throw new Error(String(r.status));
      const w = (await r.json()) as Wire;
      if (mine !== seq.current) return SUPERSEDED;
      setWire(w);
      setFailed(false);
      setNow(Date.now());
      return w.competitions;
    } catch {
      // A failed refresh keeps the last results on screen and says so; a failed first load says it couldn't load.
      // Both lines have Try again (2026-12-24 sweep: the first said to reload).
      if (mine !== seq.current) return SUPERSEDED;
      setFailed(true);
      return null;
    }
  }, []);
  const load = useCallback((): Promise<Comp[] | null | typeof SUPERSEDED> => {
    const p = readOnce();
    latestRead.current = p;
    return p;
  }, [readOnce]);
  // A read after a set-up with no answer: when a newer read took over (the live refresh), its answer is the one used,
  // so "the list could not be read again" is never said over a read that worked (cross-exam round 37, D8).
  const recheck = useCallback(async (): Promise<Comp[] | null> => {
    let r = await load();
    while (r === SUPERSEDED && latestRead.current) r = await latestRead.current;
    return r === SUPERSEDED ? null : r;
  }, [load]);
  useEffect(() => { void load(); }, [load]);
  const anyLive = Boolean(wire?.competitions.some((c) => c.status === "live"));
  useEffect(() => {
    if (!anyLive) return;
    // Paused in a background tab; one catch-up when it's looked at again (audit 2026-12-15).
    const t = setInterval(() => {
      if (!document.hidden) void load();
    }, REFRESH_MS);
    const onVisible = () => {
      if (!document.hidden) void load();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [anyLive, load]);

  const cancel = async (id: string) => {
    const r = await fetch(`/api/coach/remote/competitions/${id}/cancel`, { method: "POST" }).catch(() => null);
    if (r?.ok) {
      setCancelErr(null);
      void load();
    } else setCancelErr("Couldn't cancel that competition. Try again.");
  };

  if (!wire && !failed) return <p className="flex items-center gap-2 text-xs text-muted"><Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> Loading…</p>;
  if (!wire) return <LoadFailedLine onRetry={load} className="text-xs text-amber-700 dark:text-amber-300">Competitions couldn&apos;t be loaded.</LoadFailedLine>;
  if (wire.notReady) return <p className="text-xs text-muted">{wire.notReady}</p>;

  const name = (id: string) => wire.names[id] ?? "Name unavailable";
  const active = wire.competitions.filter((c) => c.status === "live" || c.status === "upcoming");
  const past = wire.competitions.filter((c) => c.status === "ended" || c.status === "cancelled");

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <Trophy className="h-4 w-4 text-brand" aria-hidden />
        <h1 className="text-base font-semibold text-primary">Competition</h1>
        {wire.isManager && !creating && (
          <button type="button" onClick={() => setCreating(true)} className="ml-auto rounded-full bg-brand px-3 py-1.5 text-xs font-semibold text-white">
            New competition
          </button>
        )}
      </div>
      {failed && <LoadFailedLine onRetry={load} className="text-[11px] text-amber-700 dark:text-amber-400">Couldn&apos;t refresh, so these are the last results.</LoadFailedLine>}
      {creating && <NewCompetition people={wire.people} knownIds={wire.competitions.map((c) => c.id)} onDone={(made) => { setCreating(false); if (made) void load(); }} onRecheck={recheck} />}

      {active.length === 0 && !creating && (
        <p className="text-xs text-muted">
          {wire.isManager ? "No competition running. Set one up: team against team, or one rep against another." : "No competition running right now. Your manager sets them up."}
        </p>
      )}
      {cancelErr && <p role="alert" className="text-xs text-amber-700 dark:text-amber-300">{cancelErr}</p>}
      {active.map((c) => <Card key={c.id} c={c} name={name} meId={wire.meId} now={now} canCancel={c.canCancel} onCancel={cancel} />)}

      {past.length > 0 && (
        <details className="space-y-2">
          <summary className="cursor-pointer text-xs font-semibold text-secondary">Past competitions ({past.length})</summary>
          <div className="space-y-3 pt-2">
            {past.map((c) => <Card key={c.id} c={c} name={name} meId={wire.meId} now={now} canCancel={false} onCancel={cancel} />)}
          </div>
        </details>
      )}
    </div>
  );
}

function Card({ c, name, meId, now, canCancel, onCancel }: { c: Comp; name: (id: string) => string; meId: string; now: number; canCancel: boolean; onCancel: (id: string) => void }) {
  const r = c.results;
  const max = r ? Math.max(r.a.score, r.b.score, 1) : 1;
  const winner = r && (c.status === "ended") ? (r.leader === "tied" ? "Tied" : `${r.leader === "a" ? c.sideA.name : c.sideB.name} won`) : null;
  const side = (key: "a" | "b") => {
    const s = key === "a" ? c.sideA : c.sideB;
    const res = r ? r[key] : null;
    const leading = r && r.leader === key;
    return (
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex items-baseline justify-between gap-2">
          <span className={`truncate text-[13px] font-semibold ${s.reps.includes(meId) ? "text-brand" : "text-primary"}`}>{c.oneOnOne ? name(s.reps[0]!) : s.name}</span>
          {res && <span className={`text-lg font-bold tabular-nums ${leading ? "text-emerald-700 dark:text-emerald-400" : "text-primary"}`}>{res.score}</span>}
        </div>
        {res && (
          <div className="h-2 overflow-hidden rounded-full bg-surface" aria-hidden>
            <div className={`h-full rounded-full ${leading ? "bg-emerald-500" : "bg-slate-400"}`} style={{ width: `${Math.round((res.score / max) * 100)}%` }} />
          </div>
        )}
        {!c.oneOnOne && (
          <ul className="space-y-0.5">
            {(res ? res.reps : s.reps.map((repId) => ({ repId, value: null as number | null }))).map((p) => (
              <li key={p.repId} className={`flex justify-between gap-2 text-[11px] ${p.repId === meId ? "font-semibold text-brand" : "text-secondary"}`}>
                <span className="truncate">{name(p.repId)}</span>
                {p.value !== null && <span className="tabular-nums">{p.value}</span>}
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  };
  return (
    <section className="space-y-3 rounded-2xl border border-default bg-surface p-4" aria-label={c.title}>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-sm font-semibold text-primary">{c.title}</h2>
        <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${c.status === "live" ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300" : "border border-default text-muted"}`}>
          {STATUS_LABEL[c.status]}
        </span>
        <span className="text-[11px] text-muted">
          {MEASURE_LABEL[c.measure]} · {day(c.startsAt)} – {lastDay(c.endsAt)}
          {c.status === "live" && ` · ${timeLeft(c.endsAt, now)}`}
        </span>
        {canCancel && (
          <button type="button" onClick={() => onCancel(c.id)} className="ml-auto text-[11px] text-muted hover:text-primary">Cancel</button>
        )}
      </div>
      {c.prize && <p className="text-[12px] text-primary"><span className="font-semibold">Prize:</span> {c.prize}</p>}
      {winner && <p className="text-[12px] font-semibold text-emerald-700 dark:text-emerald-400">{winner}</p>}
      <div className="flex gap-4">
        {side("a")}
        <span className="self-center text-[11px] font-semibold text-muted">vs</span>
        {side("b")}
      </div>
      {c.status === "upcoming" && <p className="text-[11px] text-muted">Starts {new Date(c.startsAt).toLocaleString()}.</p>}
      {c.scoresHidden && <p className="text-[11px] text-muted">Phone and video scores are set to managers only, so results aren&apos;t shown here.</p>}
      {r && r.by === "per_rep" && <p className="text-[11px] text-muted">The sides are different sizes, so they&apos;re compared on the average per rep.</p>}
      {c.capped && <p className="text-[11px] text-amber-700 dark:text-amber-400">This window has more scored calls than one read returns, so results cover only part of it.</p>}
    </section>
  );
}

function NewCompetition({ people, knownIds, onDone, onRecheck }: { people: Array<{ id: string; name: string }>; knownIds: string[]; onDone: (made: boolean) => void; onRecheck: () => Promise<Comp[] | null> }) {
  const today = new Date();
  // Local YYYY-MM-DD (en-CA), not toISOString(): submit reads these as LOCAL days, and the UTC date pre-filled
  // tomorrow for a US evening and yesterday for an Asian morning (2026-12-15).
  const iso = (d: Date) => d.toLocaleDateString("en-CA");
  const [title, setTitle] = useState("");
  const [measure, setMeasure] = useState<CompetitionMeasure>("points");
  const [prize, setPrize] = useState("");
  const [start, setStart] = useState(iso(today));
  const [end, setEnd] = useState(iso(new Date(today.getFullYear(), today.getMonth(), today.getDate() + 7)));
  const [aName, setAName] = useState("Team A");
  const [bName, setBName] = useState("Team B");
  const [sides, setSides] = useState<Record<string, "a" | "b" | "">>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const repsOn = (k: "a" | "b") => Object.entries(sides).filter(([, v]) => v === k).map(([id]) => id);
  // A competition whose set-up got no answer and is not in the list read again (round 36): while the form holds what
  // was sent, Start turns into a deliberate "Start again anyway" with its own reason line, so one more press cannot
  // give the team two by accident, and the same true competition can still be set up (supervisor round 37, broken 2: the only
  // way out was to change a fact). Compared with the form now, so a change brings back the plain button.
  const formKey = JSON.stringify([title.trim(), measure, prize.trim(), start, end, aName, bName, repsOn("a").sort(), repsOn("b").sort()]);
  type Sent = { key: string; known: Set<string>; title: string; startsAt: string; endsAt: string };
  const [unsure, setUnsure] = useState<{ key: string; listRead: boolean; sent: Sent } | null>(null);
  const held = unsure !== null && unsure.key === formKey;
  // A failed re-read keeps Start off, with Try again that reads in place (cross-exam round 39, D6).
  const shut = held && unsure?.listRead === false;
  // Reads the list after a set-up with no answer: a new competition with this name and these days means it went.
  const judgeUnknown = async (p: Sent) => {
    const list = await onRecheck();
    if (list && list.some((c) => !p.known.has(c.id) && c.title.trim() === p.title && Date.parse(c.startsAt) === Date.parse(p.startsAt) && Date.parse(c.endsAt) === Date.parse(p.endsAt))) return onDone(true);
    setUnsure({ key: p.key, listRead: list !== null, sent: p });
  };
  const sendingRef = useRef(false);
  // A cleared date field is "", and new Date("T00:00:00") throws on toISOString — after the button had already said
  // "Starting…", so it stayed that way with nothing said (2026-12-15). Checked before anything is built or sent.
  const reversed = !!start && !!end && end < start;
  const submit = async () => {
    if (!start || !end) return setError("Set a first and a last day.");
    if (reversed) return setError("The last day can't be before the first.");
    if (sendingRef.current || shut) return;
    sendingRef.current = true;
    const sentKey = formKey;
    const known = new Set(knownIds);
    setBusy(true);
    setError(null);
    // Dates are local days: from the start of the first to the end of the last.
    const startsAt = new Date(`${start}T00:00:00`).toISOString();
    const endsAt = midnightAfter(end);
    const r = await sendJson("/api/coach/remote/competitions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title, measure, prize, startsAt, endsAt, sideA: { name: aName, reps: repsOn("a") }, sideB: { name: bName, reps: repsOn("b") } }),
    });
    if (r.ok) {
      sendingRef.current = false;
      setBusy(false);
      return onDone(true);
    }
    // No answer: the competition may have been set up (2026-12-24 sweep; supervisor B2). The list behind the form is read
    // again: a new competition with this name and these days means it was, and the form closes. Otherwise the form stays,
    // and Start waits until something in it changes. A failed re-read keeps the last results, with a notice.
    if (r.unknown) {
      try {
        await judgeUnknown({ key: sentKey, known, title: title.trim(), startsAt, endsAt });
      } finally {
        sendingRef.current = false;
        setBusy(false);
      }
      return;
    }
    setUnsure(null);
    sendingRef.current = false;
    setBusy(false);
    setError((r.j as { error?: string }).error ?? "Couldn't set it up.");
  };

  const input = "rounded border border-default bg-base px-2 py-1 text-xs text-primary";
  return (
    <form className="space-y-3 rounded-2xl border border-strong bg-surface p-4" aria-label="New competition" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="space-y-1 text-[11px] text-secondary">Name
          <input className={`${input} w-full`} value={title} maxLength={LIMITS.title} onChange={(e) => setTitle(e.currentTarget.value)} placeholder="December sprint" />
        </label>
        <label className="space-y-1 text-[11px] text-secondary">Counts
          <select className={`${input} w-full`} value={measure} onChange={(e) => setMeasure(e.currentTarget.value as CompetitionMeasure)}>
            {(Object.keys(MEASURE_LABEL) as CompetitionMeasure[]).map((m) => <option key={m} value={m}>{MEASURE_LABEL[m]}</option>)}
          </select>
        </label>
        <label className="space-y-1 text-[11px] text-secondary">From
          <input type="date" className={`${input} w-full`} value={start} onChange={(e) => setStart(e.currentTarget.value)} />
        </label>
        <label className="space-y-1 text-[11px] text-secondary">To (last day)
          <input type="date" className={`${input} w-full`} value={end} min={start || undefined} aria-invalid={reversed || undefined} onChange={(e) => setEnd(e.currentTarget.value)} />
        </label>
        <label className="space-y-1 text-[11px] text-secondary sm:col-span-2">Prize (optional)
          <input className={`${input} w-full`} value={prize} maxLength={LIMITS.prize} onChange={(e) => setPrize(e.currentTarget.value)} placeholder="Team lunch" />
        </label>
        <label className="space-y-1 text-[11px] text-secondary">Side A name
          <input className={`${input} w-full`} value={aName} maxLength={LIMITS.sideName} onChange={(e) => setAName(e.currentTarget.value)} />
        </label>
        <label className="space-y-1 text-[11px] text-secondary">Side B name
          <input className={`${input} w-full`} value={bName} maxLength={LIMITS.sideName} onChange={(e) => setBName(e.currentTarget.value)} />
        </label>
      </div>
      <fieldset className="space-y-1">
        <legend className="text-[11px] font-semibold text-secondary">Who is on each side — one rep on each makes it a 1-on-1</legend>
        <ul className="max-h-56 space-y-0.5 overflow-y-auto">
          {people.map((p) => (
            <li key={p.id} className="flex items-center justify-between gap-2 text-xs">
              <span className="truncate text-primary">{p.name}</span>
              <select aria-label={`Side for ${p.name}`} className={input} value={sides[p.id] ?? ""} onChange={(e) => { const v = e.currentTarget.value as "a" | "b" | ""; setSides((s) => ({ ...s, [p.id]: v })); }}>
                <option value="">Not in it</option>
                <option value="a">{aName || "Side A"}</option>
                <option value="b">{bName || "Side B"}</option>
              </select>
            </li>
          ))}
        </ul>
      </fieldset>
      {/* Said as soon as the days are the wrong way round: the To picker's min also stops the form, with only the
          browser's own bubble to say why. */}
      {reversed && <p role="alert" className="text-[11px] text-amber-700 dark:text-amber-400">The last day can&apos;t be before the first.</p>}
      {error && !reversed && <p role="alert" className="text-[11px] text-amber-700 dark:text-amber-400">{error}</p>}
      {held && unsure && !unsure.listRead && (
        <LoadFailedLine onRetry={() => judgeUnknown(unsure.sent)} className="text-[11px] text-amber-700 dark:text-amber-400">
          The server did not answer, so the competition may have been set up, and the list could not be read again. Start waits, because pressing it again would set up a second one if it went.
        </LoadFailedLine>
      )}
      {held && unsure?.listRead && (
        <p role="status" className="text-[11px] text-amber-700 dark:text-amber-400">
          The server did not answer, and this competition is not in the list read again, so it was probably not set up. Press Start again anyway to set it up.
        </p>
      )}
      <div className="flex gap-2">
        <button type="submit" disabled={busy || shut} className="rounded-full bg-brand px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50">{busy ? "Starting…" : held && !shut ? "Start again anyway" : "Start competition"}</button>
        <button type="button" onClick={() => onDone(false)} className="text-xs text-muted hover:text-primary">Cancel</button>
      </div>
    </form>
  );
}
