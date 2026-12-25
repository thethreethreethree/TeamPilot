"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { SCORE_LABEL } from "@/lib/coach/doorlog/scoreLabels";
import { mmss, speakerLetters, type DoorConversation, type FieldStats, type PitchLine } from "@/lib/coach/doorlog/pitchLines";
import { ArrowLeft, CheckCircle2, AlertTriangle, Drama } from "lucide-react";
import LoadFailedLine from "@/components/ui/LoadFailedLine";

/**
 * Per-pitch detail (Macro Mode Report Card drill-down): transcript + per-pitch analysis (summary,
 * strengths, improvements, scores). Read-only; a failed pitch shows the honest failure here (never the
 * Door Log). Reuses the same rubric dimensions the rest of the Sales Coach scores against.
 */
type Detail = {
  id: string;
  name: string;
  status: string;
  error: string | null;
  recordedAt: string;
  outcome: string;
  transcript: string | null;
  /** A short-lived link to the recording (rep + their managers only); null when there is no recording to play. */
  audioUrl: string | null;
  lines: PitchLine[] | null;
  fieldStats: FieldStats | null;
  conversation: DoorConversation | null;
  analysis: {
    summary: string;
    strengths: string[];
    improvements: string[];
    scores: Record<string, number>;
  } | null;
};

export function PitchDetail({ pitchId }: { pitchId: string }) {
  const [detail, setDetail] = useState<Detail | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  // Error-as-no-data fix (audit F4, 2026-08-23): only a real 404 is "not available". A 500 / network drop must
  // NOT collapse into the permanent no-data state (the honesty class the sibling surfaces already handle —
  // PitchPerformance/TodaysMetrics set an explicit error + Retry). Distinct `loadError` → an honest, retryable card.
  const [loadError, setLoadError] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  // A recording this browser can't play (e.g. a WebM file on an older iPhone) or a link that expired says so,
  // instead of a player that silently does nothing. Try again fetches a fresh link in place (2026-12-24 sweep: it
  // said to reload the page, which also lost the rep's place in the transcript).
  const [audioFailed, setAudioFailed] = useState(false);
  const mountedRef = useRef(true);
  useEffect(() => () => { mountedRef.current = false; }, []);
  // Jump the player to a line and play from there (door player, 2026-12-06).
  const playAt = useCallback((ms: number) => {
    const a = audioRef.current;
    if (!a) return;
    a.currentTime = Math.max(0, ms / 1000 - 0.3);
    void a.play().catch(() => {});
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setNotFound(false);
    setLoadError(false);
    try {
      const r = await fetch(`/api/coach/sales-session/report-card/${pitchId}`);
      if (r.status === 404) {
        setNotFound(true);
        return;
      }
      if (!r.ok) {
        setLoadError(true);
        return;
      }
      setDetail(await r.json());
    } catch {
      setLoadError(true); // network drop / parse throw → error, not "missing pitch"
    } finally {
      setLoading(false);
    }
  }, [pitchId]);

  useEffect(() => {
    void load();
  }, [load]);

  // A fresh recording link without the page going back to its loading state. A read that fails leaves the line up,
  // and the line then says it still did not load.
  const freshAudio = useCallback(async () => {
    try {
      const r = await fetch(`/api/coach/sales-session/report-card/${pitchId}`);
      if (!r.ok) return;
      const next = (await r.json()) as Detail;
      if (!mountedRef.current) return;
      setDetail(next);
      setAudioFailed(false);
    } catch {
      /* the line stays and says it still did not load */
    }
  }, [pitchId]);

  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-base px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-6 max-w-2xl mx-auto w-full">
      {/* Back link: below the status-bar safe area (was under the clock and untappable), with a real tap target. */}
      <Link
        href="/dashboard/sales-coach/doors/report-card"
        className="inline-flex items-center gap-1.5 -ml-2 px-2 py-2 rounded-lg text-sm font-medium text-secondary hover:text-primary active:bg-surface-raised transition-colors mb-3"
      >
        <ArrowLeft className="w-4 h-4" aria-hidden /> Pitch Performance
      </Link>

      {loadError ? (
        <div role="alert" className="glass-card p-4 border border-red-500/30">
          <p className="text-sm text-red-600 dark:text-red-300">
            Couldn&apos;t load this pitch — this is an error, not a missing pitch. Check your connection and try again.
          </p>
          <button
            type="button"
            onClick={() => void load()}
            className="mt-3 text-sm font-semibold text-brand hover:underline"
          >
            Retry
          </button>
        </div>
      ) : loading ? (
        <p className="text-sm text-muted">Loading…</p>
      ) : notFound || !detail ? (
        <p className="text-sm text-muted">This pitch isn&apos;t available.</p>
      ) : (
        <>
          <h1 className="text-xl font-bold text-primary">{detail.name}</h1>
          <p className="text-xs text-muted mb-5">
            {new Date(detail.recordedAt).toLocaleString()} · {detail.outcome}
          </p>

          {detail.status === "failed" ? (
            <div className="glass-card p-4 mb-5 border border-red-500/30">
              <p className="flex items-center gap-2 text-sm text-red-600 dark:text-red-400 font-semibold">
                <AlertTriangle className="w-4 h-4" aria-hidden /> Processing failed
              </p>
              <p className="text-xs text-secondary mt-1">
                {detail.error ?? "This pitch couldn't be analyzed."}
              </p>
            </div>
          ) : !detail.analysis ? (
            detail.status === "complete" ? (
              // Honest state for a completed pitch with no analysis row (audit H3): the data write failed at some
              // point. NEVER show "still processing" for a terminal pitch — that spinner would never resolve.
              <div className="glass-card p-4 mb-5 border border-amber-500/30">
                <p className="flex items-center gap-2 text-sm text-amber-700 dark:text-amber-400 font-semibold">
                  <AlertTriangle className="w-4 h-4" aria-hidden /> Analysis unavailable
                </p>
                <p className="text-xs text-secondary mt-1">
                  This pitch finished, but its analysis didn&apos;t save. The transcript below is still here.
                </p>
              </div>
            ) : (
              <p className="text-sm text-muted mb-5">
                Still processing — the analysis will appear here shortly.
              </p>
            )
          ) : (
            <>
              {/* Scores */}
              <div className="glass-card p-4 mb-5">
                <h2 className="text-xs font-semibold uppercase tracking-wide text-secondary mb-3">Scores</h2>
                <div className="space-y-2.5">
                  {Object.entries(detail.analysis.scores).map(([dim, val]) => (
                    <div key={dim}>
                      <div className="flex justify-between text-xs mb-1">
                        <span className="text-secondary">{SCORE_LABEL[dim] ?? dim}</span>
                        <span className="text-primary tabular-nums">{val}</span>
                      </div>
                      <div className="h-1.5 rounded-full bg-surface-raised overflow-hidden">
                        <div
                          className="h-full bg-ember-400 rounded-full"
                          style={{ width: `${Math.max(0, Math.min(100, val))}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {detail.fieldStats && <DoorStats s={detail.fieldStats} />}

              {/* Summary */}
              <div className="glass-card p-4 mb-5">
                <h2 className="text-xs font-semibold uppercase tracking-wide text-secondary mb-2">Summary</h2>
                <p className="text-sm text-primary leading-relaxed">{detail.analysis.summary}</p>
              </div>

              {/* Strengths / Improvements */}
              {detail.analysis.strengths.length > 0 && (
                <div className="mb-5">
                  <h2 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-400 mb-2">
                    <CheckCircle2 className="w-3.5 h-3.5" aria-hidden /> Strengths
                  </h2>
                  <ul className="space-y-1.5">
                    {detail.analysis.strengths.map((s, i) => (
                      <li key={i} className="text-sm text-secondary leading-relaxed">• {s}</li>
                    ))}
                  </ul>
                </div>
              )}
              {detail.analysis.improvements.length > 0 && (
                <div className="mb-5">
                  <h2 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-brand mb-2">
                    <AlertTriangle className="w-3.5 h-3.5" aria-hidden /> Growth opportunities
                  </h2>
                  <ul className="space-y-1.5">
                    {detail.analysis.improvements.map((s, i) => (
                      <li key={i} className="text-sm text-secondary leading-relaxed">• {s}</li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          )}

          {/* Role Play (founder 2026-08-28): re-practice THIS exact pitch. The AI reconstructs the customer +
              the objections they raised from the transcript below and plays them, scored on the pitch's weak
              spot — repetition on the real thing. Only when a completed pitch has a transcript to rebuild from. */}
          {detail.status === "complete" && detail.transcript && (
            <div className="glass-card p-4 mb-5 border border-ember-400/30">
              <h2 className="text-sm font-semibold text-primary">Practice this pitch</h2>
              <p className="text-xs text-secondary mt-1 leading-relaxed">
                Run it back as a role play. The coach plays this same customer and the objections they raised, so you
                can re-pitch it until it lands.
              </p>
              <Link
                href={`/dashboard/sales-coach/roleplay?pitchId=${detail.id}`}
                className="mt-3 inline-flex items-center gap-2 rounded-lg bg-ember-400 px-4 py-2 text-sm font-semibold text-black hover:bg-ember-300 active:scale-[0.99] transition"
              >
                <Drama className="w-4 h-4" aria-hidden /> Role play
              </Link>
            </div>
          )}

          {/* The recording (door player, 2026-12-06). The link lasts 15 minutes; Try again gets a new one. */}
          {detail.audioUrl && (
            <div className="glass-card p-4 mb-5">
              <h2 className="text-xs font-semibold uppercase tracking-wide text-secondary mb-2">Recording</h2>
              {audioFailed ? (
                <LoadFailedLine onRetry={freshAudio} className="text-sm text-secondary">
                  This recording won&apos;t play in this browser. You can also open it on a computer.
                </LoadFailedLine>
              ) : (
                <audio ref={audioRef} controls preload="metadata" src={detail.audioUrl} onError={() => setAudioFailed(true)} className="w-full" />
              )}
              {detail.lines && detail.lines.length > 0 && (
                <p className="text-xs text-muted mt-2">Tap a line&apos;s time in the transcript to play from there.</p>
              )}
            </div>
          )}

          {detail.conversation && <Conversation c={detail.conversation} onPlay={detail.audioUrl && !audioFailed ? playAt : null} />}

          {/* Transcript — timed lines with the stats' moments marked, when the pitch kept its clock (RSS Phase 25). */}
          {detail.lines && detail.lines.length > 0 ? (
            <TimedTranscript lines={detail.lines} s={detail.fieldStats} onPlay={detail.audioUrl && !audioFailed ? playAt : null} />
          ) : detail.transcript && (
            <div className="glass-card p-4">
              <h2 className="text-xs font-semibold uppercase tracking-wide text-secondary mb-2">Transcript</h2>
              <p className="text-sm text-secondary leading-relaxed whitespace-pre-wrap">
                {detail.transcript}
              </p>
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** RSS Phase 25 (F10.14): the door session stats for one pitch. Times are from the start of the recording. */
function DoorStats({ s }: { s: FieldStats }) {
  const time = (ms: number | null) => (ms === null ? "—" : mmss(ms));
  const tiles: Array<[string, string]> = [
    ["First question", time(s.firstQuestionMs)],
    ["Pitch started", time(s.pitchStartMs)],
    ["Objections", String(s.objections)],
    ["Close attempts", String(s.closeAttempts)],
  ];
  return (
    <div className="glass-card p-4 mb-5">
      <h2 className="text-xs font-semibold uppercase tracking-wide text-secondary mb-3">At the door</h2>
      <dl className="grid grid-cols-2 gap-3">
        {tiles.map(([label, value]) => (
          <div key={label}>
            <dt className="text-xs text-muted">{label}</dt>
            <dd className="text-lg font-semibold text-primary tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="text-xs text-muted mt-3 leading-relaxed">
        {s.timed
          ? "Times are from when the recording started. The AI read the transcript to find these moments."
          : "This pitch has no times (it was transcribed before times were kept). The AI read the transcript to count these."}
        {s.repSpeaker ? " The recording told the two voices apart; the AI picked which one is the rep." : ""}
      </p>
    </div>
  );
}

/**
 * Who talked when, and for how long (2026-12-06): the remote call page's lanes and tiles, on a door pitch. Same
 * definitions as remote calls (remote/stats.ts). Tapping a stretch plays it when there is a recording.
 */
function Conversation({ c, onPlay }: { c: DoorConversation; onPlay: ((ms: number) => void) | null }) {
  const pct = (x: number | null) => (x == null ? "—" : `${Math.round(x * 100)}%`);
  const sec = (x: number | null) => (x == null ? "—" : `${(x / 1000).toFixed(1)} s`);
  const label = { rep: "Rep", customer: "Customer" } as const;
  const fill = { rep: "bg-ember-400", customer: "bg-emerald-500" } as const;
  const tiles: Array<[string, string, string?]> = [
    ["Rep talk share (time)", pct(c.talkRatioTime)],
    ["Longest rep monologue", mmss(c.longestRepMonologueMs)],
    ["Longest customer story", mmss(c.longestCustomerStoryMs)],
    ["Patience", sec(c.patienceMs), c.patienceMs == null ? "The rep never answered right after the customer." : undefined],
  ];
  return (
    <div className="glass-card p-4 mb-5">
      <h2 className="text-xs font-semibold uppercase tracking-wide text-secondary mb-3">Conversation</h2>
      <div className="space-y-1.5 mb-3" aria-label="Talk-time lanes">
        {(["rep", "customer"] as const).map((side) => (
          <div key={side} className="flex items-center gap-2">
            <span className="w-16 shrink-0 text-xs text-muted">{label[side]}</span>
            <div className="relative h-3.5 flex-1 overflow-hidden rounded bg-surface-raised">
              {c.lanes[side].map(([s, e]) => (
                <button
                  key={`${s}-${e}`}
                  type="button"
                  disabled={!onPlay}
                  onClick={() => onPlay?.(s)}
                  aria-label={`${label[side]} ${mmss(s)} to ${mmss(e)}`}
                  className={`absolute top-0 h-full ${fill[side]} opacity-80 hover:opacity-100`}
                  style={{ left: `${(s / c.totalMs) * 100}%`, width: `${Math.max(0.6, ((e - s) / c.totalMs) * 100)}%` }}
                />
              ))}
            </div>
          </div>
        ))}
      </div>
      <dl className="grid grid-cols-2 gap-3">
        {tiles.map(([k, v, why]) => (
          <div key={k}>
            <dt className="text-xs text-muted">{k}</dt>
            <dd className="text-lg font-semibold text-primary tabular-nums" title={why}>{v}</dd>
          </div>
        ))}
      </dl>
      <p className="text-xs text-muted mt-3 leading-relaxed">
        Measured from the recording: who spoke is told apart by voice, and the AI picked which voice is the rep. Pauses
        count for nobody.
      </p>
    </div>
  );
}

/** The transcript as timed lines; the lines behind the stats carry a word label, not colour alone. */
function TimedTranscript({ lines, s, onPlay }: { lines: PitchLine[]; s: FieldStats | null; onPlay: ((ms: number) => void) | null }) {
  const tag = (i: number): string[] => {
    if (!s) return [];
    const t: string[] = [];
    if (s.lines.firstQuestion === i) t.push("First question");
    if (s.lines.pitchStart === i) t.push("Pitch");
    if (s.lines.objections.includes(i)) t.push("Objection");
    if (s.lines.closeAttempts.includes(i)) t.push("Close attempt");
    return t;
  };
  // Who said each line, in words (never colour alone): Rep / Customer when the rep's voice is known, else the
  // recording's speaker letters.
  const letters = speakerLetters(lines);
  const rep = s?.repSpeaker ?? null;
  const who = (l: PitchLine): string | null =>
    !l.speaker ? null : rep ? (l.speaker === rep ? "Rep" : "Customer") : `Speaker ${letters.get(l.speaker) ?? "?"}`;
  return (
    <div className="glass-card p-4">
      <h2 className="text-xs font-semibold uppercase tracking-wide text-secondary mb-2">Transcript</h2>
      <ol className="space-y-1.5">
        {lines.map((l, i) => {
          const tags = tag(i);
          const speaker = who(l);
          return (
            <li key={i} className={`flex gap-2 text-sm leading-relaxed ${tags.length ? "text-primary" : "text-secondary"}`}>
              {onPlay ? (
                <button
                  type="button"
                  onClick={() => onPlay(l.startMs)}
                  aria-label={`Play from ${mmss(l.startMs)}`}
                  className="text-xs text-ember-500 dark:text-ember-300 underline underline-offset-2 tabular-nums pt-0.5 w-10 shrink-0 text-left"
                >
                  {mmss(l.startMs)}
                </button>
              ) : (
                <span className="text-xs text-muted tabular-nums pt-0.5 w-10 shrink-0">{mmss(l.startMs)}</span>
              )}
              <span className="min-w-0">
                {speaker && <span className="mr-1.5 text-xs font-semibold text-muted">{speaker}:</span>}
                {tags.map((t) => (
                  <span key={t} className="mr-1.5 inline-block rounded border border-ember-400/50 px-1.5 text-[11px] font-semibold text-ember-500 dark:text-ember-300">
                    {t}
                  </span>
                ))}
                {l.text}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
