"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { FeedbackPanel } from "@/components/feedback/FeedbackPanel";
import {
  AlertTriangle,
  Bug,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  HelpCircle,
  Lightbulb,
  Loader2,
  MessageSquarePlus,
  ThumbsUp,
} from "lucide-react";
import TopBar from "@/components/layout/TopBar";
import { useToast } from "@/components/ui/toast";
import { MentionText } from "@/components/ui/MentionText";
import { LearningHint } from "@/components/learning/LearningHint";
import { SupportReplyBox, SupportThreadView } from "@/components/feedback/SupportThread";
import { SUPPORT_STATUS_LABELS, type SupportThread } from "@/lib/support/supportRequests";
import { answerUnseen, latestAnswerAt, markAnswerSeen, SUPPORT_SEEN_EVENT } from "@/lib/support/supportWaiting";
import { sendJson } from "@/lib/http/fetchJson";
import { screenshotSrc } from "@/lib/feedback/screenshotSrc";

/**
 * /dashboard/feedback — tester-facing "My feedback" view.
 *
 * Why this exists: the admin inbox at /dashboard/admin/feedback is
 * gated to admin/CEO/COO. Testers who file reports need somewhere to
 * see them too — both so they can verify the report was received and
 * to watch the §3.6 "make-learning-visible" journey of the report:
 * open → triaged → in progress → resolved. Without this surface, the
 * report disappears from the tester's view the moment they submit,
 * which feels like the chain "ate" their input.
 *
 * This page calls /api/feedback?mine=1 — the server uses the row's
 * author_id matched to the authenticated user, so RLS guarantees a
 * tester only ever sees their own reports here.
 */

type FeedbackKind =
  | "bug"
  | "idea"
  | "question"
  | "friction"
  | "praise"
  | "smoke_test_result";

type FeedbackStatus =
  | "open"
  | "triaged"
  | "in_progress"
  | "resolved"
  | "declined"
  | "duplicate";

type FeedbackRow = {
  id: string;
  kind: FeedbackKind;
  title: string;
  body: string;
  page_path: string;
  payload: Record<string, unknown>;
  status: FeedbackStatus;
  triaged_at: string | null;
  resolved_at: string | null;
  resolution_note: string | null;
  duplicate_of: string | null;
  created_at: string;
  /** Sent to EloState support (C-COM-14, 2026-12-26): its thread, or null when not sent. */
  support?: SupportThread | null;
};

const KIND_ICONS: Record<
  FeedbackKind,
  React.ComponentType<{ className?: string }>
> = {
  bug: Bug,
  idea: Lightbulb,
  question: HelpCircle,
  friction: AlertTriangle,
  praise: ThumbsUp,
  smoke_test_result: CheckCircle2,
};

const STATUS_LABELS: Record<FeedbackStatus, string> = {
  open: "Open",
  triaged: "Triaged",
  in_progress: "In progress",
  resolved: "Resolved",
  declined: "Declined",
  duplicate: "Duplicate",
};

const STATUS_COLORS: Record<FeedbackStatus, string> = {
  open: "border-default bg-surface text-secondary",
  triaged: "border-arc-400/40 bg-arc-400/10 text-arc-300",
  in_progress: "border-ember-400/40 bg-ember-400/10 text-brand",
  resolved: "border-emerald-500/40 bg-emerald-500/10 text-emerald-300",
  declined: "border-default bg-surface-raised text-muted",
  duplicate: "border-default bg-surface-raised text-muted",
};

// useSearchParams() needs a Suspense boundary or the page fails to prerender (missing-suspense-with-csr-bailout).
export default function MyFeedbackPage() {
  return (
    <Suspense fallback={null}>
      <MyFeedbackInner />
    </Suspense>
  );
}

function MyFeedbackInner() {
  const toast = useToast();
  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState<FeedbackRow[]>([]);
  // A failed load must not read as "you haven't filed any feedback yet".
  const [loadError, setLoadError] = useState(false);
  // Whether reports were sent to EloState support could not be read: never shown as "not sent".
  const [supportFailed, setSupportFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [expanded, setExpanded] = useState<string | null>(null);
  // Compose panel state — opens immediately when the page is
  // entered via ?intent=feedback (from the landing-page Feedback
  // link routing through /login), or when the user explicitly
  // clicks "Submit new feedback" below.
  const searchParams = useSearchParams();
  const [composing, setComposing] = useState(false);
  useEffect(() => {
    if (searchParams?.get("intent") === "feedback") {
      setComposing(true);
    }
  }, [searchParams]);
  const [statusFilter, setStatusFilter] = useState<FeedbackStatus | "all">(
    "all"
  );

  useEffect(() => {
    // Rows for a status filter no longer selected are dropped (review 2026-12-14): quick filter clicks start one
    // read each, and the slowest answer used to win.
    let live = true;
    void (async () => {
      setLoading(true);
      setLoadError(false);
      try {
        const params = new URLSearchParams({ mine: "1" });
        if (statusFilter !== "all") params.set("status", statusFilter);
        const res = await fetch(`/api/feedback?${params.toString()}`);
        if (!live) return;
        if (!res.ok) {
          toast.error("Couldn't load your feedback");
          setLoadError(true);
          return;
        }
        const data = (await res.json()) as { feedback: FeedbackRow[]; supportFailed?: boolean };
        if (!live) return;
        setRows(data.feedback);
        setSupportFailed(!!data.supportFailed);
      } catch {
        if (!live) return;
        // Network throw / non-JSON body — the toast branch above never fired,
        // so without this the page would silently show the empty state.
        setLoadError(true);
      } finally {
        if (live) setLoading(false);
      }
    })();
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusFilter, attempt]);

  // Read the list again in place after a support send or reply (no spinner, the open row stays open). Null on failure.
  const readMine = async (): Promise<FeedbackRow[] | null> => {
    try {
      const params = new URLSearchParams({ mine: "1" });
      if (statusFilter !== "all") params.set("status", statusFilter);
      const res = await fetch(`/api/feedback?${params.toString()}`, { cache: "no-store" });
      if (!res.ok) return null;
      const data = (await res.json()) as { feedback?: FeedbackRow[]; supportFailed?: boolean };
      if (!Array.isArray(data.feedback) || data.supportFailed) return null;
      return data.feedback;
    } catch {
      return null;
    }
  };
  const refresh = async () => {
    const next = await readMine();
    if (next) {
      setRows(next);
      setSupportFailed(false);
    }
    return next;
  };

  const counts = useMemo(() => {
    const c: Record<FeedbackStatus, number> = {
      open: 0,
      triaged: 0,
      in_progress: 0,
      resolved: 0,
      declined: 0,
      duplicate: 0,
    };
    for (const r of rows) c[r.status]++;
    return c;
  }, [rows]);

  return (
    <div className="min-h-screen bg-base">
      <TopBar
        title="My feedback"
        subtitle="The journey of every report you've filed — open, triaged, resolved"
      />
      <div className="p-4 md:p-6 max-w-3xl mx-auto space-y-5">
        {/* Composer entry — replaces the misleading "use the
            floating button" copy. Floating button is suppressed on
            dashboard routes; this page IS the submission entry. */}
        <LearningHint
          as="block"
          category="Feedback · My feedback"
          title="Submit new feedback"
          whatItIs="The entry point for filing a report — a bug, an idea, a question, a friction, or praise — from wherever you are in the product."
          why="Every report you file lands on the §3.1 chain as a permanent, append-only event. Nothing you say here is discarded; a dead end or a complaint is an asset equal to a success, because retrospective diagnosis reuses all of it."
          how="Click it whenever something surprises you — good or bad. Capture it while it's fresh; the report carries the page you were on, so you don't have to reconstruct context later."
          principle="Data-as-asset: no input is noise. Every report is permanent material for a future diagnosis."
        >
        <div className="flex items-center justify-end">
          <button
            type="button"
            onClick={() => setComposing(true)}
            className="inline-flex items-center gap-1.5 bg-ember-400 hover:bg-ember-500 text-[#09090B] font-semibold px-3 py-1.5 rounded-lg text-xs transition-colors"
          >
            <MessageSquarePlus className="w-3.5 h-3.5" aria-hidden />
            Submit new feedback
          </button>
        </div>
        </LearningHint>
        {/* Why this page exists, in one line — answers the user's
            silent question "did my submission go anywhere?" */}
        <LearningHint
          as="block"
          category="Feedback · My feedback"
          title="Where your report goes"
          whatItIs="A one-line explanation of the path a report takes: filed here, triaged by admins, and every state change reflected back to you."
          why="Without this surface a report vanishes from your view the moment you submit — which feels like the chain ate your input. Seeing it move is the §3.6 make-learning-visible discipline: a system that acts on you invisibly is indistinguishable from one that ignored you."
          how="Read it as the promise the loop makes to you. When you file, come back here to watch the status advance rather than wondering whether anyone saw it."
          principle="Close the loop visibly — a report you can't track reads as a report that was ignored."
        >
        <div className="glass-card p-4 border border-ember-400/30 bg-ember-400/5">
          <p className="text-xs text-secondary leading-relaxed">
            Each report you file lands on the §3.1 chain as a permanent
            event. Admins triage from{" "}
            <code className="text-brand font-mono">
              /dashboard/admin/feedback
            </code>{" "}
            — every transition (triaged, in progress, resolved) shows up
            here so you can see your report actually moved.
          </p>
        </div>
        </LearningHint>

        {/* Status filter */}
        <LearningHint
          as="block"
          category="Feedback · My feedback"
          title="Status filter"
          whatItIs="Buttons that narrow your reports to a single stage — open, triaged, in progress, resolved, declined, or duplicate — with a live count beside each."
          why="The status set is the honest journey of a report, not a verdict on it. 'Declined' and 'duplicate' are legitimate outcomes with reasons attached, not failures — surfacing them keeps the loop truthful instead of hiding what didn't get built."
          how="Filter to 'in progress' to see what's actively moving, or 'resolved' to confirm what landed. The counts tell you where your reports are clustered at a glance."
          principle="Show every outcome, including the no's — an honest status set is worth more than a flattering one."
        >
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              "all",
              "open",
              "triaged",
              "in_progress",
              "resolved",
              "declined",
              "duplicate",
            ] as const
          ).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setStatusFilter(s)}
              className={`text-[11px] px-2.5 py-1 rounded-lg border transition-colors ${
                statusFilter === s
                  ? "border-brand bg-ember-400/8 text-brand"
                  : "border-default text-muted hover:text-primary"
              }`}
            >
              {s === "all" ? "All" : STATUS_LABELS[s]}
              {s !== "all" && (
                <span className="ml-1 opacity-70">({counts[s]})</span>
              )}
            </button>
          ))}
        </div>
        </LearningHint>

        {/* Rows */}
        {loading ? (
          <div className="flex items-center justify-center gap-2 text-xs text-muted py-10">
            <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden />
            Loading…
          </div>
        ) : loadError ? (
          <div role="alert" className="glass-card p-8 text-center">
            <MessageSquarePlus
              className="w-7 h-7 text-muted mx-auto mb-3"
              aria-hidden
            />
            <p className="text-sm text-primary mb-1">
              Couldn&apos;t load your feedback.
            </p>
            <p className="text-xs text-muted max-w-sm mx-auto leading-relaxed">
              This is a load error, not an empty list.
            </p>
            <button type="button" onClick={() => setAttempt((n) => n + 1)} className="mt-3 rounded-lg border border-default px-3 py-1 text-xs text-primary hover:bg-surface-raised">
              Try again
            </button>
          </div>
        ) : rows.length === 0 ? (
          <div className="glass-card p-8 text-center">
            <MessageSquarePlus
              className="w-7 h-7 text-muted mx-auto mb-3"
              aria-hidden
            />
            <p className="text-sm text-primary mb-1">
              You haven&apos;t filed any feedback yet.
            </p>
            <p className="text-xs text-muted max-w-sm mx-auto leading-relaxed mb-3">
              Click <span className="text-primary font-medium">Submit new
              feedback</span> above to file a report. It&apos;ll appear
              here, and every triage transition admins make will show
              up too.
            </p>
            <button
              type="button"
              onClick={() => setComposing(true)}
              className="inline-flex items-center gap-1.5 bg-ember-400 hover:bg-ember-500 text-[#09090B] font-semibold px-3 py-1.5 rounded-md text-xs transition-colors"
            >
              <MessageSquarePlus className="w-3.5 h-3.5" aria-hidden />
              Submit new feedback
            </button>
          </div>
        ) : (
          <LearningHint
            as="block"
            category="Feedback · My feedback"
            title="Your reports"
            whatItIs="The list of reports you've filed. Each row expands to show the body, any screenshot, an admin resolution note, and a journey timeline of timestamps."
            why="The journey timeline — filed, triaged, resolved — is the proof the report wasn't ignored (§3.6). Even three timestamps make the chain's work visible. RLS guarantees you only ever see your own rows here."
            how="Tap a row to expand it. Watch the journey ladder fill in over time; if it's still 'waiting for an admin to triage', the report is on the chain but hasn't moved yet."
            principle="A record you can watch move is a record you can trust — the timeline is the loop closing in view."
          >
          <div className="space-y-2">
            {rows.map((row) => (
              <MyFeedbackRow
                key={row.id}
                row={row}
                supportFailed={supportFailed}
                refresh={refresh}
                expanded={expanded === row.id}
                onToggle={() =>
                  setExpanded((curr) => (curr === row.id ? null : row.id))
                }
              />
            ))}
          </div>
          </LearningHint>
        )}
      </div>
      {composing && (
        <FeedbackPanel
          onClose={() => setComposing(false)}
        />
      )}
    </div>
  );
}

function MyFeedbackRow({
  row,
  expanded,
  onToggle,
  supportFailed,
  refresh,
}: {
  row: FeedbackRow;
  expanded: boolean;
  onToggle: () => void;
  supportFailed: boolean;
  refresh: () => Promise<FeedbackRow[] | null>;
}) {
  const Icon = KIND_ICONS[row.kind];
  const screenshot = screenshotSrc(row.payload);
  const annotations = row.payload["screenshot_annotations"] as
    | number
    | undefined;
  // A support answer not opened on this device, marked on the row so the sidebar's count can be found (review round
  // 51). Read after mount: the seen store is this browser's, so the server's render never claims either way.
  const lastAnswer = latestAnswerAt(row.support?.events);
  const [newAnswer, setNewAnswer] = useState(false);
  useEffect(() => {
    const check = () => setNewAnswer(lastAnswer ? answerUnseen(row.id, lastAnswer) : false);
    check();
    window.addEventListener(SUPPORT_SEEN_EVENT, check);
    return () => window.removeEventListener(SUPPORT_SEEN_EVENT, check);
  }, [row.id, lastAnswer]);

  return (
    <div className="glass-card p-3">
      <button
        type="button"
        onClick={onToggle}
        className="w-full text-left flex items-start gap-3"
      >
        {expanded ? (
          <ChevronDown
            className="w-3.5 h-3.5 text-muted mt-1 flex-shrink-0"
            aria-hidden
          />
        ) : (
          <ChevronRight
            className="w-3.5 h-3.5 text-muted mt-1 flex-shrink-0"
            aria-hidden
          />
        )}
        <Icon className="w-4 h-4 text-brand mt-0.5 flex-shrink-0" aria-hidden />
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-1">
            <p className="text-sm font-semibold text-primary truncate flex-1">
              {row.title}
            </p>
            <span
              className={`text-[10px] uppercase tracking-widest font-bold px-2 py-0.5 rounded border ${STATUS_COLORS[row.status]}`}
            >
              {STATUS_LABELS[row.status]}
            </span>
            {row.support && (
              <span className="rounded border border-brand/40 bg-brand/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-widest text-brand">
                EloState: {row.support.status ? SUPPORT_STATUS_LABELS[row.support.status] : "Sent"}
              </span>
            )}
            {newAnswer && (
              <span className="rounded bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold uppercase tracking-widest text-amber-700 dark:text-amber-300">
                New answer
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 text-[10px] text-muted font-mono">
            <span>{row.kind.replace("_", " ")}</span>
            <span>·</span>
            <span className="truncate">{row.page_path}</span>
            <span>·</span>
            <span>{new Date(row.created_at).toLocaleString()}</span>
          </div>
        </div>
      </button>

      {expanded && (
        <div className="mt-3 pt-3 border-t border-default space-y-3">
          {row.body && (
            <p className="text-xs text-secondary leading-relaxed whitespace-pre-wrap break-words">
              <MentionText text={row.body} />
            </p>
          )}
          {screenshot && (
            <div className="space-y-1.5">
              <div className="rounded-lg border border-default overflow-hidden">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={screenshot}
                  alt="Screenshot"
                  className="w-full h-auto"
                />
              </div>
              {annotations ? (
                <p className="text-[10px] text-muted font-mono">
                  {annotations} annotation{annotations === 1 ? "" : "s"} baked
                  into the screenshot
                </p>
              ) : null}
            </div>
          )}
          {row.resolution_note && (
            <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3">
              <p className="text-[10px] uppercase tracking-widest text-emerald-300 mb-1 font-bold">
                Admin note
              </p>
              <p className="text-xs text-secondary leading-relaxed whitespace-pre-wrap">
                <MentionText text={row.resolution_note} />
              </p>
            </div>
          )}

          <SupportSection row={row} supportFailed={supportFailed} refresh={refresh} />

          {/* Journey timeline — surfaces the §3.6 "the chain knows"
              moment: even just three timestamps (filed, triaged,
              resolved) is enough to prove the report wasn't ignored. */}
          <div className="space-y-1.5">
            <p className="text-[10px] uppercase tracking-widest text-muted font-bold">
              Journey
            </p>
            <ul className="text-xs text-secondary space-y-1">
              <li className="flex items-center gap-2">
                <span className="w-1.5 h-1.5 rounded-full bg-brand" />
                Filed —{" "}
                <span className="text-muted">
                  {new Date(row.created_at).toLocaleString()}
                </span>
              </li>
              {row.triaged_at && (
                <li className="flex items-center gap-2">
                  <span className="w-1.5 h-1.5 rounded-full bg-arc-300" />
                  Triaged —{" "}
                  <span className="text-muted">
                    {new Date(row.triaged_at).toLocaleString()}
                  </span>
                </li>
              )}
              {row.resolved_at && (
                <li className="flex items-center gap-2">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                  Resolved —{" "}
                  <span className="text-muted">
                    {new Date(row.resolved_at).toLocaleString()}
                  </span>
                </li>
              )}
              {!row.triaged_at && !row.resolved_at && (
                <li className="text-muted italic">
                  Waiting for an admin to triage on the §3.1 chain.
                </li>
              )}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Send a report to EloState support, or follow what support says about it (C-COM-14, 2026-12-26). Sending is safe to
 * press again (a report goes to support once), so a lost answer just says so. A reply adds a note, so a lost reply is
 * read back first (SupportReplyBox).
 */
function SupportSection({ row, supportFailed, refresh }: { row: FeedbackRow; supportFailed: boolean; refresh: () => Promise<FeedbackRow[] | null> }) {
  const [busy, setBusy] = useState(false);
  const [line, setLine] = useState<{ text: string; alert: boolean; reread?: boolean } | null>(null);
  const [still, setStill] = useState(false);
  // The thread is on screen: its latest support answer is seen, so the count on "My feedback" drops (C-COM-14
  // notifications, 2026-12-26).
  const lastAnswer = latestAnswerAt(row.support?.events);
  useEffect(() => {
    if (lastAnswer) markAnswerSeen(row.id, lastAnswer);
  }, [row.id, lastAnswer]);
  const retry = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const ok = !!(await refresh());
      setStill(!ok);
      if (ok) setLine(null);
    } finally {
      setBusy(false);
    }
  };
  const send = async () => {
    if (busy) return;
    setBusy(true);
    setLine(null);
    try {
      const res = await sendJson(`/api/feedback/${row.id}/support`, { method: "POST" });
      if (res.ok) {
        if (!(await refresh())) setLine({ text: "Sent to EloState support. The list could not be read again, so the thread is not shown yet.", alert: false, reread: true });
        return;
      }
      if (res.unknown) return setLine({ text: "The server did not answer, so it may have been sent. Pressing again is safe: a report goes to EloState support only once.", alert: true });
      setLine({ text: (res.j as { error?: string }).error ?? "Couldn't send it to EloState support. Try again.", alert: true });
    } finally {
      setBusy(false);
    }
  };
  return (
    <section aria-label="EloState support" className="space-y-2 rounded-lg border border-default p-3">
      <p className="text-[10px] font-bold uppercase tracking-widest text-muted">EloState support</p>
      {supportFailed ? (
        <p role="alert" className="text-xs text-secondary">
          Couldn&apos;t read whether this was sent to EloState support.{still ? " It still did not load." : ""}{" "}
          <button type="button" disabled={busy} onClick={() => void retry()} className="underline">Try again</button>
        </p>
      ) : row.support ? (
        <>
          <SupportThreadView events={row.support.events} sentAt={row.support.sentAt} supportSide={false} />
          <SupportReplyBox
            url={`/api/feedback/${row.id}/support/reply`}
            bySupport={false}
            readBack={async () => (await refresh())?.find((r) => r.id === row.id)?.support?.events ?? null}
            onDone={async () => Boolean(await refresh())}
          />
        </>
      ) : line?.reread ? null : (
        // Sent, but the list could not be read again: the line below says so. The unsent text and the Send button would
        // contradict it (cross-exam round 50).
        <>
          <p className="text-xs text-secondary">Only your company sees this report. Send it to EloState support and they see it too, with its screenshot and the page it was filed on, and answer here.</p>
          <button type="button" onClick={() => void send()} disabled={busy} className="rounded-lg bg-brand px-3 py-1.5 text-xs font-semibold text-black disabled:opacity-50">
            {busy ? "Sending…" : "Send to EloState support"}
          </button>
        </>
      )}
      {line && (
        <p role={line.alert ? "alert" : "status"} className="text-xs text-secondary">
          {line.text}
          {line.reread && (
            <>
              {still ? " It still did not load." : ""}{" "}
              <button type="button" disabled={busy} onClick={() => void retry()} className="underline">Try again</button>
            </>
          )}
        </p>
      )}
    </section>
  );
}
