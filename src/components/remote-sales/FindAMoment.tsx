"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Loader2, Pause, Play, Search } from "lucide-react";
import { answerMayHaveLanded } from "@/lib/http/fetchJson";

// A search saves nothing (it may cut a clip copy, which is the same file each time), so a lost answer is a result that
// did not come back and searching again is safe (sweep 2026-12-26).
const SEARCH_NO_ANSWER = "The server did not answer, so the results did not come back. Searching again is safe.";

/**
 * Library → Find a moment (founder's Coaching mode edits, 2026-12-18): "We want this simple … 2 questions, What do you
 * want to look up / What are you struggling with … Who do you want to look up: Everyone, Aaron, John … Then button to
 * click search. Then Elo generates those recordings" — not whole calls, "just that part", or the call with "fast
 * forward to 2:03".
 *
 * Every recorded call is searched (the route), so nothing has to be saved first. A teammate's call plays only its
 * matched minute (founder's picker, "Just that moment"); the rep's own calls and a manager's team open in full.
 */
type Person = { id: string; name: string; me: boolean };
type Moment = {
  sessionId: string;
  repName: string | null;
  callLabel: string | null;
  callStartedAt: string;
  skill: string;
  evidence: string | null;
  grade: string | null;
  startMs: number;
  endMs: number;
  canOpenCall: boolean;
  clipOnly: boolean;
  preparing: boolean;
  trimmed: boolean;
  audioUrl: string | null;
};
type Result = { kind: "idle" } | { kind: "busy" } | { kind: "failed"; message: string } | { kind: "done"; topic: string | null; moments: Moment[]; windowed?: number | null };

const mmss = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

function MomentPlayer({ m }: { m: Moment }) {
  const ref = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  // A clip's own copy starts at 0; the full recording starts at the moment and stops at its end.
  const offset = m.clipOnly ? 0 : m.startMs / 1000;
  const end = m.clipOnly ? Infinity : m.endMs / 1000;
  if (!m.audioUrl) return null;
  return (
    <>
      <button
        type="button"
        onClick={() => {
          const a = ref.current;
          if (!a) return;
          if (playing) {
            a.pause();
            return;
          }
          if (a.currentTime < offset || a.currentTime >= end) a.currentTime = offset;
          void a.play();
        }}
        aria-label={playing ? "Pause" : `Play from ${mmss(m.startMs)}`}
        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-ember-400 text-ink-950"
      >
        {playing ? <Pause className="h-4 w-4" aria-hidden /> : <Play className="h-4 w-4" aria-hidden />}
      </button>
      <audio
        ref={ref}
        src={m.audioUrl}
        preload="none"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onTimeUpdate={(e) => {
          if (e.currentTarget.currentTime >= end) e.currentTarget.pause();
        }}
      />
    </>
  );
}

export function FindAMoment() {
  const [people, setPeople] = useState<Person[]>([]);
  // A failed read of the team is said, never drawn as a team of nobody (Everyone still searches).
  const [peopleFailed, setPeopleFailed] = useState(false);
  const [question, setQuestion] = useState("");
  const [who, setWho] = useState("everyone");
  const [result, setResult] = useState<Result>({ kind: "idle" });

  useEffect(() => {
    let live = true;
    fetch("/api/coach/remote/library/moments")
      .then(async (r) => {
        if (!r.ok) throw new Error(String(r.status));
        const j = (await r.json()) as { people?: Person[] };
        if (live) setPeople(j.people ?? []);
      })
      .catch(() => live && setPeopleFailed(true));
    return () => {
      live = false;
    };
  }, []);

  const search = async () => {
    setResult({ kind: "busy" });
    try {
      const r = await fetch("/api/coach/remote/library/moments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: question.trim(), rep: who }),
      });
      const j = (await r.json().catch(() => ({}))) as { error?: string; topic?: string | null; moments?: Moment[]; windowed?: number | null };
      if (!r.ok) {
        setResult({ kind: "failed", message: answerMayHaveLanded(r.status, j) ? SEARCH_NO_ANSWER : j.error ?? "Couldn't search right now. Try again." });
        return;
      }
      setResult({ kind: "done", topic: j.topic ?? null, moments: j.moments ?? [], windowed: j.windowed ?? null });
    } catch {
      setResult({ kind: "failed", message: SEARCH_NO_ANSWER });
    }
  };

  const whoName = who === "everyone" ? null : people.find((p) => p.id === who)?.name ?? null;

  return (
    <section aria-label="Find a moment" className="space-y-3 rounded-2xl border border-default bg-surface p-4">
      <div>
        <h2 className="text-sm font-semibold text-primary">Find a moment</h2>
        <p className="text-xs text-secondary">Every recorded call is in here. Ask, and hear just the part you need.</p>
      </div>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (question.trim().length >= 2) void search();
        }}
      >
        <label className="block text-xs">
          <span className="mb-1 block font-medium text-primary">What do you want to look up? What are you struggling with?</span>
          <input
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            maxLength={300}
            placeholder="e.g. closing, price objections, my opening"
            className="w-full rounded-lg border border-default bg-base px-3 py-2 text-sm text-primary placeholder:text-muted"
          />
        </label>
        <label className="block text-xs">
          <span className="mb-1 block font-medium text-primary">Who do you want to look up?</span>
          <select
            value={who}
            onChange={(e) => setWho(e.target.value)}
            className="w-full rounded-lg border border-default bg-base px-3 py-2 text-sm text-primary"
          >
            <option value="everyone">Everyone</option>
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.me ? `${p.name} (me)` : p.name}
              </option>
            ))}
          </select>
          {peopleFailed && <span role="status" className="mt-1 block text-muted">Couldn&apos;t load your team&apos;s names — Everyone still searches every call.</span>}
        </label>
        <button
          type="submit"
          disabled={question.trim().length < 2 || result.kind === "busy"}
          className="inline-flex items-center gap-2 rounded-xl bg-ember-400 px-4 py-2 text-sm font-semibold text-ink-950 disabled:opacity-50"
        >
          {result.kind === "busy" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Search className="h-4 w-4" aria-hidden />}
          Search
        </button>
      </form>

      {result.kind === "failed" && <p role="alert" className="text-xs text-amber-700 dark:text-amber-300">{result.message}</p>}
      {result.kind === "done" && result.topic === null && (
        <p className="text-xs text-secondary">
          Elo finds moments by the skills on the scorecard — try closing, objections, opening, discovery, follow ups, decision makers, the speed test,
          pace or tone. To find exact words said on a call, use{" "}
          <Link href="/dashboard/remote-sales/search" className="text-brand hover:underline">Search calls</Link>.
        </p>
      )}
      {result.kind === "done" && result.topic !== null && result.moments.length === 0 && (
        <p className="text-xs text-secondary">
          {result.windowed
            ? `None of the newest ${result.windowed} scored calls${whoName ? ` by ${whoName}` : ""} has a ${result.topic.toLowerCase()} moment. Older calls weren't searched; try Search calls for exact words.`
            : `No scored call${whoName ? ` by ${whoName}` : ""} has a ${result.topic.toLowerCase()} moment yet. Moments appear once calls are scored.`}
        </p>
      )}
      {result.kind === "done" && result.moments.length > 0 && (
        <div className="space-y-2">
          <p className="text-xs text-secondary">
            {result.topic}{whoName ? ` · ${whoName}` : ""} — the strongest examples first.
          </p>
          <ul className="space-y-2">
            {result.moments.map((m) => (
              <li key={`${m.sessionId}-${m.startMs}`} className="flex items-start gap-3 rounded-xl border border-default bg-base p-3 text-xs">
                <MomentPlayer m={m} />
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="text-primary">
                    <span className="font-semibold">{m.repName ?? "A rep"}</span> · {m.skill}
                    {m.grade === "partial" && <span className="ml-1 text-muted">(partly)</span>}
                  </p>
                  <p className="text-secondary">
                    {m.clipOnly ? "Plays just this part" : `Fast forward to ${mmss(m.startMs)}`} · {m.callLabel ?? "a call"} ·{" "}
                    {new Date(m.callStartedAt).toLocaleDateString()}
                  </p>
                  {m.evidence && <p className="text-muted">{m.evidence}</p>}
                  {m.preparing && <p className="text-muted">This part is being cut — search again in a minute to hear it.</p>}
                  {m.trimmed && <p className="text-muted">A manager trimmed part of this call, so it isn&apos;t played here.</p>}
                  {m.canOpenCall && (
                    <Link href={`/dashboard/remote-sales/calls/${m.sessionId}?t=${Math.round(m.startMs / 1000)}`} className="text-brand hover:underline">
                      Open the call at {mmss(m.startMs)}
                    </Link>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
