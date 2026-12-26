"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import { COMMENT_ROUTE_MAX_S } from "@/lib/coach/remote/commentRouteWindow";
import StillRunningLine from "@/components/ui/StillRunningLine";
import { lostRunEndsAt, startLostRun } from "@/lib/http/lostAnswer";
import { OutcomeBadge } from "@/components/sales-coach/OutcomeBadge";
import { Mic, Play, Pause, RotateCcw, RotateCw, Send, SlidersHorizontal, Share2, Info } from "lucide-react";
import type { PitchRecordingRow, PitchRecordingDetail } from "@/lib/coach/recordings/readRecordings";
import type { MomentKind } from "@/lib/coach/recordings/keyMoments";
import type { ShareState } from "@/lib/coach/recordings/shareState";
import { linesAround } from "@/lib/coach/recordings/keyMoments";
import { momentLabel } from "@/lib/coach/recordings/momentLabel";
import { loadPeaks } from "@/lib/coach/recordings/peaks";
import { useCallMediaSession } from "@/lib/hooks/useCallMediaSession";
import { namingSignedOut } from "@/lib/http/signedOut";
import { answerMayHaveLanded } from "@/lib/http/fetchJson";
import { heldIn } from "@/lib/care/sendReadBack";

/**
 * The Recordings tab — Project 4 of the 2026-09-19 coaching build.
 *
 * Built from the board opened and read 2026-09-22, recorded in
 * `docs/SYSTEM UPDATES AND REVISION 09-22-2026/EVIDENCE.md`:
 * `Coach Assessment  Recordings tab open (web).pdf` — a list on the left, a player with a marker
 * strip and a legend (Missed / Pattern / Bonus / Comment), KEY MOMENTS, TRANSCRIPT AT 7:22, and
 * three buttons: Save and send to rep, Adjust score, Save as team example.
 *
 * WHY THIS SCREEN IS THE ONE THE OTHER FOUR DEPEND ON. Every number on every board in this
 * product traces back to an LLM's reading of a recording. Until a manager can press play at the
 * second a score moved and hear it, the whole system asks to be trusted rather than checked.
 * Section 3.3 is explicit that making the human a participant is what makes an
 * accurate-but-unwelcome finding survivable, and A11 that the system mirrors rather than judges.
 * The audio IS the mirror.
 *
 * NOTHING HERE DERIVES A MOMENT, A POINT VALUE OR A PERMISSION. `keyMoments()` builds the marker
 * set once and the strip and the list render the same array, or the strip would show eight marks
 * above a list of seven. `shareState()` replays the consent log and returns `shareable`; this
 * component branches on that field and never asks itself whether a revocation counted (2.2).
 */

type Wire = PitchRecordingDetail & { share: ShareState; viewerId: string };

const SPEEDS = [1, 1.25, 1.5, 2] as const;

/** The board's legend, in its colours and its words. */
const MARKER: Record<MomentKind, { dot: string; label: string }> = {
  missed: { dot: "bg-red-500", label: "Missed" },
  violation: { dot: "bg-red-500", label: "Missed" },
  pattern: { dot: "bg-amber-700", label: "Pattern" },
  bonus: { dot: "bg-emerald-500", label: "Bonus" },
  /**
   * A bonus the scorer HEARD and declined — confidence under the floor — or one a manager removed
   * (0256 demotes rather than deletes). Grey, because the one thing it must not read as is a
   * bonus: it moved the score by nothing. "Considered" is the honest word — the judgement
   * happened and this is its record, which is the entire reason these rows are stored.
   *
   * Its absence from this map is what blanked the whole tab: `MARKER[m.kind].dot` on a kind with
   * no entry is `undefined.dot`.
   */
  rejected_bonus: { dot: "bg-ink-500", label: "Considered" },
  comment: { dot: "bg-sky-500", label: "Comment" },
};

/**
 * Every marker lookup driven by WIRE DATA goes through here, never `MARKER[kind]` directly.
 *
 * The map is `Record<MomentKind, …>`, so TypeScript treats an index by `MomentKind` as always
 * present — which is true of the TYPE and was not true of the DATA. A value the database allowed
 * and this union did not reached `.dot` on `undefined` and took the entire tab down with it.
 *
 * Narrowing at the read boundary (`asEventType`) is the real fix; this is the second wall. A
 * manager losing one dot is recoverable. A manager losing the screen is what happened.
 */
function markerFor(kind: MomentKind): { dot: string; label: string } {
  return MARKER[kind] ?? { dot: "bg-ink-500", label: "Moment" };
}

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

/*
 * Outcome labels come from `outcomeLabel`, not from a local map.
 *
 * There used to be one here — `{ sold: "Sold", follow_up: "Follow-up", no_sale: "No sale" }` —
 * with strings identical to the first three entries of OUTCOME_LABELS, and a `?? outcome`
 * fallback identical to the one `outcomeLabel` already applies.
 *
 * `outcomeLabels.ts` exists precisely to stop that. Its own header: "Shared Sales Coach outcome
 * labels + display order (audit F7 — §A21, one source instead of four copies)." This was the
 * fifth, written after the consolidation that removed the first four.
 *
 * `pitch_scores.outcome` only allows three of the five values (0252:99), so the other two are
 * unreachable from this surface — which is why a local three-entry map felt reasonable. It is the
 * same reasoning that produced the four copies F7 deleted.
 *
 * NOT the same as PitchPerformance's OUTCOME_BADGE: that renders `knock_outcome` (0215), a
 * different vocabulary with different values AND per-outcome styling. Five vocabularies share the
 * name `outcome` in this schema; only two of them are this one.
 */

export default function RecordingsTab({
  repId,
  isManager,
  onCount,
  module,
}: {
  repId: string;
  isManager: boolean;
  /** "remote_sales" on Remote Sales' rep metrics board: the rep's phone and video calls (2026-12-18). */
  module?: "sales_coach" | "remote_sales";
  /** Reports the rep's total scored-pitch count once, so the tab label can show it. */
  onCount?: (total: number) => void;
}) {
  const [list, setList] = useState<{
    rows: PitchRecordingRow[];
    capped: boolean;
    /**
     * How many scored pitches this rep has, not how many are in `rows`.
     *
     * Optional because a browser holding a bundle from before this field will not receive it, and
     * absent must mean "no count" rather than zero — the fifth new wire field today, and the first
     * four taught this the hard way.
     */
    total?: number;
  } | null>(null);
  const [listFailed, setListFailed] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    setList(null);
    setListFailed(false);
    fetch(`/api/coach/sales-session/pitch-recordings?repId=${encodeURIComponent(repId)}${module === "remote_sales" ? "&module=remote_sales" : ""}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: { rows: PitchRecordingRow[]; capped: boolean; total?: number }) => {
        if (!live) return;
        setList({ rows: d.rows, capped: d.capped, total: d.total });
        // The board's tab label needs this number while the OTHER tab is showing, so it is handed
        // upward rather than kept here.
        //
        // NO GUARD FLAG, deliberately. The first version kept one in state and read it inside the
        // effect, which lint caught as a stale closure — and it was right: the flag would have been
        // read at its value from the previous render. The effect already runs once per `repId` and
        // this fetch resolves once per run, with `live` covering a late resolve, so a second
        // notification for the same rep is not reachable. A flag guarding an unreachable case is a
        // flag that will be wrong about a reachable one later.
        if (typeof d.total === "number") onCount?.(d.total);
        // Open the newest automatically. A manager who clicked Recordings came to listen to
        // something; a list beside an empty panel makes them click twice to start (1.5.1 layer 3).
        setOpenId(d.rows[0]?.pitchId ?? null);
      })
      .catch(() => live && setListFailed(true));
    return () => {
      live = false;
    };
  }, [repId, onCount, module]);

  if (listFailed) {
    return (
      <Shell>
        <p className="text-sm text-muted">
          The recordings could not be loaded. This is a failed read, not an empty history — reload
          before concluding anything about this rep.
        </p>
      </Shell>
    );
  }

  if (!list) {
    return (
      <Shell>
        <p className="text-sm text-muted">Loading recordings…</p>
      </Shell>
    );
  }

  if (list.rows.length === 0) {
    return (
      <Shell>
        <p className="text-sm text-muted">
          No scored recordings yet. A pitch appears here once it has been scored — the list is
          built from Pitch Scores, so a recording that has not been through scoring will not show.
        </p>
      </Shell>
    );
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
      <div>
        {/*
          The design's list header: "RECENT RECORDINGS" on the left, "7 all time" on the right.
          The count is NOT rows.length — this read is bounded at LIST_LIMIT and the surface says so
          below, so for any rep with more the two numbers differ and "100 all time" would be a page
          presented as the whole set.
        */}
        <div className="mb-2 flex items-baseline justify-between gap-2">
          <h4 className="text-xs font-semibold uppercase tracking-wide text-muted">
            Recent recordings
          </h4>
          {typeof list.total === "number" && (
            <span className="text-[11px] text-muted">{list.total} all time</span>
          )}
        </div>
      <ol className="space-y-2">
        {list.rows.map((r) => (
          <li key={r.pitchId}>
            <button
              type="button"
              onClick={() => setOpenId(r.pitchId)}
              className={`w-full rounded-xl border p-3 text-left transition ${
                openId === r.pitchId
                  ? "border-ember-400 bg-ember-400/10"
                  : "border-subtle bg-surface hover:border-ember-400/50"
              }`}
            >
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-sm font-medium text-strong">{when(r.recordedAt)}</span>
                <span className="text-lg font-semibold tabular-nums text-strong">
                  {r.total.toFixed(1)}
                </span>
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted">
                {r.durationS !== null && <span className="tabular-nums">{clock(r.durationS)}</span>}
                {r.outcome && <OutcomeBadge outcome={r.outcome} />}
                {/* The board labels an excluded pitch rather than hiding it: a rep who sees a
                    score and a manager who does not would be looking at different histories. */}
                {!r.qualifying && (
                  <span className="rounded bg-red-500/15 px-1.5 py-0.5 font-medium text-red-600 dark:text-red-400">
                    Not counted
                  </span>
                )}
                {r.patternMoments > 0 && (
                  <span className="text-amber-700 dark:text-amber-500">
                    {r.patternMoments} pattern moment{r.patternMoments === 1 ? "" : "s"}
                  </span>
                )}
                {!r.hasAudio && <span className="italic">No audio</span>}
              </div>
            </button>
          </li>
        ))}
        {list.capped && (
          <li className="px-1 text-xs text-muted">
            {/*
              SAYS WHAT IT IS SHOWING OF, now that the total exists. The old line named the bound
              (100) and not the set, which is the same sentence three of today's fixes replaced —
              and it named the number itself, a second copy of LIST_LIMIT that would drift the
              first time that moved (§2.2). Both come from the data now.
            */}
            Showing the {list.rows.length} most recent
            {typeof list.total === "number" ? ` of ${list.total}` : ""}. Older recordings are on
            the record and not on this list.
          </li>
        )}
      </ol>
      </div>

      {openId ? <Player key={openId} pitchId={openId} isManager={isManager} module={module} /> : null}
    </div>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-subtle bg-surface p-6">
      <div className="mb-2 flex items-center gap-2 text-strong">
        <Mic className="h-4 w-4" aria-hidden />
        <h3 className="text-sm font-semibold">Recordings</h3>
      </div>
      {children}
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════════════════════════════════
   The player
   ═══════════════════════════════════════════════════════════════════════════════════════════ */

function Player({ pitchId, isManager, module }: { pitchId: string; isManager: boolean; module?: "sales_coach" | "remote_sales" }) {
  const [wire, setWire] = useState<Wire | null>(null);
  const [failed, setFailed] = useState(false);
  const [at, setAt] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>(1);
  const [peaks, setPeaks] = useState<number[] | null>(null);
  const [peaksNote, setPeaksNote] = useState<string | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);
  // Lock screen / car controls while the call plays (F30.8). A neutral title: a lock screen is visible to anyone nearby,
  // so the customer's name is never shown there.
  useCallMediaSession(audio, { title: "Recorded call", artist: "ELOSTATE", ready: !!wire?.audioUrl });

  useEffect(() => {
    let live = true;
    fetch(`/api/coach/sales-session/pitch-recordings?pitchId=${encodeURIComponent(pitchId)}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: Wire) => live && setWire(d))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [pitchId]);
  // Read the call again after a comment, so one that was saved shows on the strip. A failed re-read keeps what is shown.
  // Reads the call again after a save. Resolves to the call read, or null when the read failed, and the call on screen is
  // kept as it was. The call read carries its share state, which a lost ask settles against (sweep 2026-12-25).
  const reread = useCallback(async (): Promise<Wire | null> => {
    try {
      const r = await fetch(`/api/coach/sales-session/pitch-recordings?pitchId=${encodeURIComponent(pitchId)}`);
      if (!r.ok) return null;
      const d = (await r.json()) as Wire;
      setWire(d);
      return d;
    } catch {
      return null;
    }
  }, [pitchId]);

  // Real peaks or none. See peaks.ts — a drawn-from-nothing waveform under clickable markers is
  // a picture of audio that is not this audio, on the one screen built for checking the machine.
  const audioUrl = wire?.audioUrl ?? null;
  useEffect(() => {
    if (!audioUrl) return;
    const ac = new AbortController();
    let live = true;
    setPeaks(null);
    setPeaksNote(null);
    void loadPeaks(audioUrl, ac.signal).then((res) => {
      if (!live) return;
      if (res.status === "ok") setPeaks(res.peaks);
      else setPeaksNote(res.reason);
    });
    return () => {
      live = false;
      ac.abort();
    };
  }, [audioUrl]);

  const seek = useCallback((to: number) => {
    const el = audio.current;
    const next = Math.max(0, to);
    setAt(next);
    if (el) el.currentTime = next;
  }, []);

  useEffect(() => {
    const el = audio.current;
    if (el) el.playbackRate = speed;
  }, [speed, wire]);

  if (failed) {
    return (
      <div className="rounded-xl border border-subtle bg-surface p-6 text-sm text-muted">
        This recording could not be loaded.
      </div>
    );
  }
  if (!wire) {
    return (
      <div className="rounded-xl border border-subtle bg-surface p-6 text-sm text-muted">Loading…</div>
    );
  }

  const duration = wire.durationS ?? 0;
  const pct = duration > 0 ? Math.min(100, (at / duration) * 100) : 0;
  const win = linesAround(wire.lines, at, 2);

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-subtle bg-surface p-4">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-sm font-semibold text-strong">{when(wire.recordedAt)}</h3>
          {/*
            THE DESIGN'S ARITHMETIC, not a list of the parts: "58.5 base +5.0 −2.0 = 61.5", with
            the total large and in the accent colour. The numbers were already all here; what was
            missing is that they add up in front of the reader. A manager arguing with a score
            needs to see the sum working, not four values and a comma.
          */}
          <p className="flex items-baseline gap-1.5 text-xs text-muted">
            <span className="tabular-nums">{wire.base.toFixed(1)} base</span>
            <span className="tabular-nums text-emerald-600 dark:text-emerald-400">
              +{wire.bonus.toFixed(1)}
            </span>
            <span className="tabular-nums text-red-600 dark:text-red-400">
              −{wire.violations.toFixed(1)}
            </span>
            <span aria-hidden>=</span>
            {/*
              `text-brand`, NOT `text-ember-400`. --brand-text is the contrast-aware token: ember.400
              on dark, ember.700 on light. globals.css:120 records why — "ember.600 measured only
              2.7-2.9:1 on light bg (FAILS WCAG AA, founder flagged 'too light, hard to see')".
              
              I wrote this line two days ago against the raw scale, which bypasses that fix at the
              one place it matters most: the pitch total is the largest number on a manager's screen
              and the one they argue about. Caught by rendering the panel in light mode for the
              first time (2026-09-24), which had never been possible inside Sales Coach until a
              ThemeToggle reached its header that morning.
            */}
            <span className="text-lg font-semibold tabular-nums text-brand">
              {wire.total.toFixed(1)}
            </span>
            <span>{wire.band ? `· ${wire.band}` : "· Not counted"}</span>
          </p>
        </div>

        {wire.audioUrl ? (
          <>
            {/* eslint-disable-next-line jsx-a11y/media-has-caption -- the transcript panel below
                IS the caption, placed and highlighted at the playhead. */}
            <audio
              ref={audio}
              src={wire.audioUrl}
              preload="metadata"
              onTimeUpdate={(e) => setAt(e.currentTarget.currentTime)}
              onPlay={() => setPlaying(true)}
              onPause={() => setPlaying(false)}
              onEnded={() => setPlaying(false)}
              className="hidden"
            />

            <MarkerStrip
              moments={wire.moments}
              duration={duration}
              peaks={peaks}
              pct={pct}
              at={at}
              onSeek={seek}
            />
            {peaksNote && <p className="mt-1 text-[11px] text-muted">{peaksNote}</p>}

            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => seek(at - 10)}
                className="rounded-lg border border-subtle p-2 text-muted hover:text-strong"
                aria-label="Back 10 seconds"
              >
                <RotateCcw className="h-4 w-4" aria-hidden />
              </button>
              <button
                type="button"
                onClick={() => {
                  const el = audio.current;
                  if (!el) return;
                  if (el.paused) void el.play();
                  else el.pause();
                }}
                className="rounded-lg bg-ember-400 p-2 text-ink-950"
                aria-label={playing ? "Pause" : "Play"}
              >
                {playing ? <Pause className="h-4 w-4" aria-hidden /> : <Play className="h-4 w-4" aria-hidden />}
              </button>
              <button
                type="button"
                onClick={() => seek(at + 10)}
                className="rounded-lg border border-subtle p-2 text-muted hover:text-strong"
                aria-label="Forward 10 seconds"
              >
                <RotateCw className="h-4 w-4" aria-hidden />
              </button>

              <span className="ml-1 text-xs tabular-nums text-muted">
                {clock(at)}
                {duration > 0 && ` / ${clock(duration)}`}
              </span>

              <div className="ml-auto flex gap-1">
                {SPEEDS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setSpeed(s)}
                    className={`rounded px-2 py-1 text-xs tabular-nums ${
                      speed === s ? "bg-ember-400 text-ink-950" : "text-muted hover:text-strong"
                    }`}
                  >
                    {s}x
                  </button>
                ))}
              </div>
            </div>
          </>
        ) : (
          <p className="text-sm text-muted">
            This pitch was scored without audio, so there is nothing to play. The key moments below
            are still the scorer&apos;s findings.
          </p>
        )}

        <Legend />
      </div>

      <KeyMoments wire={wire} onSeek={seek} />
      <Transcript win={win} approximate={wire.linesApproximate} at={at} />
      {isManager && <Actions wire={wire} at={at} module={module} onSaved={reread} />}
    </div>
  );
}

function Legend() {
  // "violation" is deliberately absent: it shares the red dot AND the "Missed" label with
  // `missed`, so listing it would print the same chip twice. `rejected_bonus` is NOT a duplicate
  // — it is its own colour and its own word, and a manager seeing a grey dot needs the key.
  const shown: MomentKind[] = ["missed", "pattern", "bonus", "rejected_bonus", "comment"];
  return (
    <ul className="mt-3 flex flex-wrap gap-3 text-[11px] text-muted">
      {shown.map((k) => (
        <li key={k} className="flex items-center gap-1.5">
          <span className={`h-2 w-2 rounded-full ${MARKER[k].dot}`} aria-hidden />
          {MARKER[k].label}
        </li>
      ))}
    </ul>
  );
}

function MarkerStrip({
  moments,
  duration,
  peaks,
  pct,
  at,
  onSeek,
}: {
  moments: PitchRecordingDetail["moments"];
  duration: number;
  peaks: number[] | null;
  pct: number;
  at: number;
  onSeek: (s: number) => void;
}) {
  const placeable = useMemo(
    () => (duration > 0 ? moments.filter((m) => m.atSeconds !== null) : []),
    [moments, duration]
  );

  return (
    <div className="relative">
      <div className="relative h-16 overflow-hidden rounded-lg bg-elevated">
        {peaks ? (
          <div className="absolute inset-0 flex items-center gap-px px-px">
            {peaks.map((p, i) => (
              <span
                key={i}
                className="flex-1 rounded-sm bg-ember-400/40"
                style={{ height: `${Math.max(2, p * 100)}%` }}
              />
            ))}
          </div>
        ) : (
          <div className="absolute inset-x-0 top-1/2 h-px bg-subtle" />
        )}

        {/* The playhead. */}
        <div className="absolute inset-y-0 w-px bg-strong" style={{ left: `${pct}%` }} aria-hidden />

        {placeable.map((m) => (
          <button
            key={m.id}
            type="button"
            onClick={() => onSeek(m.atSeconds ?? 0)}
            title={`${clock(m.atSeconds ?? 0)} · ${momentLabel(m)}`}
            aria-label={`Jump to ${clock(m.atSeconds ?? 0)}, ${momentLabel(m)}`}
            className="absolute top-0 h-3 w-3 -translate-x-1/2 rounded-full ring-2 ring-base"
            style={{ left: `${((m.atSeconds ?? 0) / duration) * 100}%` }}
          >
            <span className={`block h-full w-full rounded-full ${markerFor(m.kind).dot}`} />
          </button>
        ))}
      </div>

      <input
        type="range"
        min={0}
        max={Math.max(1, Math.floor(duration))}
        value={Math.min(at, Math.max(1, Math.floor(duration)))}
        onChange={(e) => onSeek(Number(e.currentTarget.value))}
        aria-label="Seek"
        className="mt-1 w-full accent-ember-400"
      />
    </div>
  );
}

function KeyMoments({ wire, onSeek }: { wire: Wire; onSeek: (s: number) => void }) {
  return (
    <div className="rounded-xl border border-subtle bg-surface p-4">
      <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">
        {/*
          "· click to jump" is the affordance half of the design's label, and it is the half that
          tells a manager these rows DO something. The rows have been clickable since they were
          built; nothing said so.
        */}
        Key moments <span className="font-normal">· click to jump</span>
      </h4>
      {wire.moments.length === 0 ? (
        <p className="text-sm text-muted">Nothing was flagged in this pitch.</p>
      ) : (
        <ul className="space-y-1">
          {wire.moments.map((m) => {
            const placed = m.atSeconds !== null;
            return (
              <li key={m.id}>
                <button
                  type="button"
                  disabled={!placed}
                  onClick={() => onSeek(m.atSeconds ?? 0)}
                  className="flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left enabled:hover:bg-elevated disabled:cursor-default"
                >
                  <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${markerFor(m.kind).dot}`} aria-hidden />
                  <span className="w-12 shrink-0 text-xs tabular-nums text-muted">
                    {placed ? clock(m.atSeconds ?? 0) : "—"}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm text-strong">{momentLabel(m)}</span>
                    {m.detail && <span className="block truncate text-xs text-muted">{m.detail}</span>}
                  </span>
                  {m.points !== null && (
                    <span
                      /*
                       * THREE cases, not two. A rejected bonus is stored with `points: 0`, and
                       * the old binary painted everything not-negative green — so "considered and
                       * declined" rendered as a green 0, the one reading it must never have.
                       */
                      className={`shrink-0 text-sm font-semibold tabular-nums ${
                        m.points < 0
                          ? "text-red-600 dark:text-red-400"
                          : m.points > 0
                            ? "text-emerald-600 dark:text-emerald-400"
                            : "text-muted"
                      }`}
                    >
                      {m.points > 0 ? "+" : ""}
                      {m.points}
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {/* BOTH counts, never just the placeable one. Eight flagged moments of which three can be
          jumped to is not three flagged moments, and a strip showing three agrees with itself and
          disagrees with the pitch. */}
      {wire.coverage.unplaced > 0 && (
        <p className="mt-2 flex items-start gap-1.5 text-xs text-muted">
          <Info className="mt-0.5 h-3 w-3 shrink-0" aria-hidden />
          {wire.coverage.unplaced} of {wire.coverage.total} moments have no timestamp — they were
          scored from a transcript without timing, so they are listed but cannot be jumped to.
        </p>
      )}
    </div>
  );
}

function Transcript({
  win,
  approximate,
  at,
}: {
  win: ReturnType<typeof linesAround>;
  approximate: boolean;
  at: number;
}) {
  return (
    <div className="rounded-xl border border-subtle bg-surface p-4">
      <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">
        Transcript at {clock(at)}
        {approximate && <span className="ml-2 normal-case tracking-normal">(approximate)</span>}
      </h4>
      {!win ? (
        <p className="text-sm text-muted">No transcript was stored for this recording.</p>
      ) : (
        <ol className="space-y-1">
          {win.lines.map((l, i) => (
            <li
              key={`${i}-${l.text.slice(0, 12)}`}
              className={`rounded px-2 py-1 text-sm ${
                i === win.focusIndex ? "bg-ember-400/15 text-strong" : "text-muted"
              }`}
            >
              {l.speaker !== "unknown" && (
                <span className="mr-2 text-xs uppercase tracking-wide text-muted">
                  {l.speaker === "agent" ? "Rep" : "Customer"}
                </span>
              )}
              {l.text}
            </li>
          ))}
        </ol>
      )}
      {approximate && win && (
        <p className="mt-2 text-xs text-muted">
          This transcript has no per-line timing, so the highlighted line is the nearest by
          position, not by the clock.
        </p>
      )}
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════════════════════════════════
   The three buttons
   ═══════════════════════════════════════════════════════════════════════════════════════════ */

function Actions({ wire, at, module, onSaved }: { wire: Wire; at: number; module?: "sales_coach" | "remote_sales"; onSaved?: () => Promise<Wire | null> | void }) {
  const [text, setText] = useState("");
  // A comment whose save got no answer may be on the call (cross-exam round 32, D6). Held by the words alone: keying it on
  // the moment as well freed it on the next playback tick (supervisor round 35), and only the very words sent are held,
  // so an added line frees it (supervisor round 33). The call is read again: a comment of yours with these words that was
  // not there before the press counts as saved; a read that worked and does not show it turns both Save buttons into
  // "… again anyway"; a read that failed keeps them off behind Try again (sweep 2026-12-25: the only way out was to
  // change the words).
  // "running" (sweep 2026-12-26, as in RemoteCallComments): a read that worked straight after a lost answer can come
  // before the insert still in flight, so "not there" holds Save until the route has had time (endsAt), then reads again.
  const [unsure, setUnsure] = useState<{ body: string; read: "absent" | "failed" | "running"; before: Set<string>; endsAt: number } | null>(null);
  const held = !!unsure && heldIn(text, unsure.body) === "whole";
  const shut = held && (unsure?.read === "failed" || unsure?.read === "running");
  const settleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (settleTimer.current) clearTimeout(settleTimer.current); }, []);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const [share, setShare] = useState<ShareState>(wire.share);
  // A lost ask (sweep 2026-12-25): "failed" keeps the button off behind Try again, because a second request
  // tells the rep again; "absent" (a read that worked and shows no request) offers Ask again anyway.
  const [askUnsure, setAskUnsure] = useState<null | "absent" | "failed">(null);
  // RSS F9.8 (0293): who may read the comment, and who is @mentioned (they're notified). The server checks that each
  // person named can see this call, with the database's own rule, and says who can't.
  const [visibility, setVisibility] = useState<"everyone" | "named" | "only_me">("everyone");
  const [mentions, setMentions] = useState<string[]>([]);
  const [people, setPeople] = useState<Array<{ id: string; name: string }> | null>(null);
  // A failed teammate read hid the mention list with no word, so "Only the people I mention" named nobody (review 2026-12-17).
  const [peopleFailed, setPeopleFailed] = useState(false);
  const [peopleAttempt, setPeopleAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    fetch("/api/team")
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { members?: Array<{ id: string; full_name?: string | null }> } | null) => {
        if (!live) return;
        if (!d?.members) return setPeopleFailed(true);
        setPeople(d.members.filter((m) => m.id !== wire.viewerId).map((m) => ({ id: m.id, name: m.full_name ?? "Unnamed teammate" })));
      })
      .catch(() => live && setPeopleFailed(true));
    return () => {
      live = false;
    };
  }, [wire.viewerId, peopleAttempt]);
  const toggleMention = (id: string) => setMentions((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));

  // Only a box still holding what was saved is cleared: words typed while it saved are the next comment.
  const clearSentComment = (sent: string) => setText((t) => (t.trim() === sent ? "" : t));
  // Reads the call after a lost save and settles the hold; Try again runs it again. Resolves true when the read worked.
  const settleComment = async (sent: string, before: Set<string>, endsAt: number) => {
    if (settleTimer.current) { clearTimeout(settleTimer.current); settleTimer.current = null; }
    const fresh = await onSaved?.();
    if (!fresh) {
      setUnsure({ body: sent, read: "failed", before, endsAt });
      return false;
    }
    const saved = fresh.moments.some((m) => m.kind === "comment" && m.authorId === wire.viewerId && m.detail === sent && !before.has(m.id));
    if (saved) {
      setUnsure(null);
      clearSentComment(sent);
      setMentions([]);
      setSaid("The server did not answer, but the comment was saved: the call read again shows it.");
    } else if (Date.now() < endsAt) {
      setUnsure({ body: sent, read: "running", before, endsAt });
      settleTimer.current = setTimeout(() => void settleComment(sent, before, endsAt), endsAt - Date.now() + 250);
    } else setUnsure({ body: sent, read: "absent", before, endsAt });
    return true;
  };

  const comment = async (sendToRep: boolean) => {
    if (!text.trim() || busy || shut) return;
    const sent = text.trim();
    const clearSent = () => clearSentComment(sent);
    // The comments on the call before this press, so one the read shows that was not there is this press.
    const before = new Set(wire.moments.filter((m) => m.kind === "comment").map((m) => m.id));
    // When a lost save's insert has had time to land: the route's time from the press plus the margin.
    const endsAt = lostRunEndsAt(startLostRun(COMMENT_ROUTE_MAX_S));
    setBusy(true);
    setSaid(null);
    try {
      const res = await fetch("/api/coach/sales-session/pitch-recordings/comment", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pitchId: wire.pitchId,
          timestampS: Math.round(at),
          body: sent,
          sendToRep,
          visibility,
          mentions: visibility === "only_me" ? [] : mentions,
        }),
      });
      const d = namingSignedOut(res.status, await res.json().catch(() => null)) as
        | { error?: string; notified?: boolean; mentioned?: number }
        | null;
      // A failure with no sentence (a gateway page, a body cut off) is as unknown as no answer, as in RemoteCallComments (A21).
      if (answerMayHaveLanded(res.status, d)) throw new Error("no answer");
      if (!res.ok) setSaid(d?.error ?? "Could not save the comment.");
      else if (!d) {
        // Saved, but what was said about it was cut off: the comment is there, so clear the box and read again.
        setUnsure(null);
        clearSent();
        setMentions([]);
        setSaid(`Saved at ${clock(at)}.`);
        onSaved?.();
      } else {
        setUnsure(null);
        clearSent();
        setMentions([]);
        const told = d.mentioned ? ` ${d.mentioned} mentioned ${d.mentioned === 1 ? "person was" : "people were"} told.` : "";
        setSaid(
          (visibility === "only_me"
            ? `Saved at ${clock(at)} as a note only you can see.`
            : sendToRep
              ? d.notified
                ? `Sent to the rep at ${clock(at)}.`
                : `Saved at ${clock(at)} and visible to the rep, but the notification did not go out.`
              : `Saved at ${clock(at)}. Not sent — the rep cannot see it yet.`) + told
        );
        onSaved?.();
      }
    } catch {
      // The comment may have been saved (and the rep told): the call is read again and the words kept (round 30 sweep).
      await settleComment(sent, before, endsAt);
    } finally {
      setBusy(false);
    }
  };

  // Reads the call after a lost ask and settles the line; Try again runs it again. Resolves true when the read worked.
  const settleAsk = async () => {
    const fresh = await onSaved?.();
    if (!fresh) {
      setAskUnsure("failed");
      return false;
    }
    setShare(fresh.share);
    if (fresh.share.status === "pending") {
      setAskUnsure(null);
      setSaid("The server did not answer, but the rep was asked. Nobody else can hear it until they say yes.");
    } else setAskUnsure("absent");
    return true;
  };

  const askToShare = async () => {
    if (busy || askUnsure === "failed") return;
    setBusy(true);
    setSaid(null);
    try {
      const res = await fetch("/api/coach/sales-session/pitch-recordings/share", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pitchId: wire.pitchId, kind: "requested" }),
      });
      const d = namingSignedOut(res.status, await res.json().catch(() => null)) as { error?: string; alreadyAsked?: boolean } | null;
      // A lost answer is not a refusal: say it may have gone (round 30 sweep).
      if (answerMayHaveLanded(res.status, d)) throw new Error("no answer");
      if (!res.ok) setSaid(d?.error ?? "Could not send the request.");
      else {
        setAskUnsure(null);
        setShare({ ...share, status: "pending", requestedAt: share.status === "pending" ? share.requestedAt : new Date().toISOString() });
        // The route answers an open request with that request, and does not tell the rep twice (sweep 2026-12-25).
        setSaid(d?.alreadyAsked
          ? "The rep was already asked and has not answered yet, so they were not asked or told again. Nobody else can hear it until they say yes."
          : "Asked the rep. Nobody else can hear it until they say yes.");
      }
    } catch {
      // The call read again says whether the rep was asked: a request waiting on them means it went (sweep 2026-12-25).
      await settleAsk();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-xl border border-subtle bg-surface p-4">
      <label
        htmlFor="rec-comment"
        className="mb-1 block text-xs font-semibold uppercase tracking-wide text-muted"
      >
        Comment at {clock(at)}
      </label>
      <textarea
        id="rec-comment"
        value={text}
        onChange={(e) => setText(e.currentTarget.value)}
        rows={2}
        maxLength={2000}
        placeholder="What should the rep hear here?"
        className="w-full rounded-lg border border-subtle bg-base p-2 text-sm text-strong"
      />

      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
        <label htmlFor="rec-visibility" className="text-muted">Who can read it</label>
        <select
          id="rec-visibility"
          value={visibility}
          onChange={(e) => setVisibility(e.currentTarget.value as typeof visibility)}
          className="rounded-lg border border-subtle bg-base px-2 py-1 text-xs text-strong"
        >
          <option value="everyone">Everyone who can see this call</option>
          <option value="named">Only the people I mention</option>
          <option value="only_me">Only me</option>
        </select>
      </div>
      {visibility !== "only_me" && peopleFailed && (
        <LoadFailedLine
          onRetry={() => {
            setPeopleFailed(false);
            setPeopleAttempt((n) => n + 1);
          }}
          className="mt-2 text-xs text-muted"
        >
          Couldn&apos;t load your teammates, so no one can be mentioned right now.
        </LoadFailedLine>
      )}
      {visibility !== "only_me" && people && people.length > 0 && (
        <fieldset className="mt-2">
          <legend className="mb-1 text-xs text-muted">Mention (they&apos;re notified)</legend>
          <div className="flex flex-wrap gap-1.5">
            {people.map((p) => (
              <button
                key={p.id}
                type="button"
                aria-pressed={mentions.includes(p.id)}
                onClick={() => toggleMention(p.id)}
                className={`rounded-full border px-2 py-0.5 text-xs ${mentions.includes(p.id) ? "border-ember-400 bg-ember-400/10 text-strong" : "border-subtle text-muted hover:text-strong"}`}
              >
                @{p.name}{p.id === wire.repId ? " (rep)" : ""}
              </button>
            ))}
          </div>
        </fieldset>
      )}

      <div className="mt-2 flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={busy || shut || !text.trim() || visibility === "only_me"}
          title={visibility === "only_me" ? "A note only you can see isn't sent to the rep." : undefined}
          onClick={() => void comment(true)}
          className="flex items-center gap-1.5 rounded-lg bg-ember-400 px-3 py-1.5 text-xs font-medium text-ink-950 disabled:opacity-50"
        >
          <Send className="h-3.5 w-3.5" aria-hidden />
          {held ? "Save and send to rep again anyway" : "Save and send to rep"}
        </button>
        <button
          type="button"
          disabled={busy || shut || !text.trim()}
          onClick={() => void comment(false)}
          className="rounded-lg border border-subtle px-3 py-1.5 text-xs text-muted hover:text-strong disabled:opacity-50"
        >
          {held ? "Save privately again anyway" : "Save privately"}
        </button>

        {/* Adjust score is the DISPUTE QUEUE's write path, not a second one. The override log is
            append-only and `apply_pitch_score_override` recomputes the total; a button here that
            wrote its own would bypass both (2.2). A phone or video call's dispute is in Remote Sales → Coaching; the door
            queue filters it out (supervisor 2026-12-24). */}
        <a
          href={
            module === "remote_sales"
              ? `/dashboard/remote-sales/coaching#dispute-${wire.pitchId}`
              : `/dashboard/sales-coach/coach-assessment#dispute-${wire.pitchId}`
          }
          className="flex items-center gap-1.5 rounded-lg border border-subtle px-3 py-1.5 text-xs text-muted hover:text-strong"
        >
          <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden />
          Adjust score
        </a>

        <ShareButton share={share} busy={busy || askUnsure === "failed"} again={askUnsure === "absent"} onAsk={() => void askToShare()} />
      </div>

      {said && (
        <p role="status" className="mt-2 text-xs text-muted">
          {said}
        </p>
      )}
      {askUnsure === "failed" && (
        <LoadFailedLine onRetry={settleAsk} className="mt-2 text-xs text-muted">
          The server did not answer, so the rep may have been asked, and the call could not be read again. Asking waits until
          Try again reads it, because a second request would tell the rep again.
        </LoadFailedLine>
      )}
      {askUnsure === "absent" && share.status !== "pending" && (
        <p role="status" className="mt-2 text-xs text-muted">
          The server did not answer, and the call read again shows no request to the rep, so it probably did not go. Press
          Ask again anyway to ask.
        </p>
      )}
      {/* The reason the Save buttons are held stays on screen whatever else the line above says (supervisor round 34). */}
      {held && unsure && unsure.read === "running" && (
        <StillRunningLine onCheck={() => settleComment(unsure.body, unsure.before, unsure.endsAt)} className="mt-2 text-xs text-muted">
          The server did not answer, and the call read again does not show this comment yet, but it may still be on its
          way. Save waits until it has had time to arrive, so the comment is not posted twice.
        </StillRunningLine>
      )}
      {held && unsure && unsure.read !== "running" && (unsure.read === "failed" ? (
        <LoadFailedLine onRetry={() => settleComment(unsure.body, unsure.before, unsure.endsAt)} className="mt-2 text-xs text-muted">
          The server did not answer, so the comment may have been saved, and the call could not be read again. Save waits
          until Try again reads it, so the comment is not posted twice.
        </LoadFailedLine>
      ) : (
        <p role="status" className="mt-2 text-xs text-muted">
          The server did not answer, and the call read again does not show this comment, so it was probably not saved.
          Press Save privately again anyway or Save and send to rep again anyway to save it.
        </p>
      ))}
    </div>
  );
}

/**
 * "Save as team example" — a REQUEST, never a switch.
 *
 * The guide: *needs the rep's permission before other reps can hear it.* A10 says a user sees
 * what the system sees about them; this is stronger, because it is other people hearing a
 * recording of them. The button asks, and `shareState().shareable` — replayed from the
 * append-only log, not recomputed here — decides whether it may actually be played.
 */
function ShareButton({ share, busy, again, onAsk }: { share: ShareState; busy: boolean; again: boolean; onAsk: () => void }) {
  if (share.shareable) {
    return (
      <span className="flex items-center gap-1.5 rounded-lg bg-emerald-500/15 px-3 py-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
        <Share2 className="h-3.5 w-3.5" aria-hidden />
        Cleared as a team example
      </span>
    );
  }
  if (share.status === "pending") {
    return (
      <span className="rounded-lg border border-subtle px-3 py-1.5 text-xs text-muted">
        Waiting on the rep&apos;s permission
      </span>
    );
  }
  return (
    <button
      type="button"
      disabled={busy}
      onClick={onAsk}
      className="flex items-center gap-1.5 rounded-lg border border-subtle px-3 py-1.5 text-xs text-muted hover:text-strong disabled:opacity-50"
    >
      <Share2 className="h-3.5 w-3.5" aria-hidden />
      {again
        ? "Ask again anyway"
        : share.status === "declined" || share.status === "revoked"
          ? "Ask again to use as a team example"
          : "Save as team example"}
    </button>
  );
}
