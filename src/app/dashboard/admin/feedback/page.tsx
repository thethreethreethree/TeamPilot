"use client";

import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Bug,
  CheckCircle2,
  Filter,
  HelpCircle,
  Lightbulb,
  Loader2,
  MessageSquarePlus,
  ThumbsUp,
} from "lucide-react";
import TopBar from "@/components/layout/TopBar";
import { LearningHint } from "@/components/learning/LearningHint";
import { useToast } from "@/components/ui/toast";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import { MentionText } from "@/components/ui/MentionText";
import { CoachPanelV5 } from "@/components/chats/CoachPanelV5";
import { AskCoachButton } from "@/components/chats/AskCoachButton";
import type { CoachContextPayload } from "@/lib/coach/v5/types";
import { useCoachEnabled } from "@/lib/coach/useCoachEnabled";
import { sendJson, UNSURE_TITLE } from "@/lib/http/fetchJson";
import { SUPPORT_STATUS_LABELS, type SupportThread } from "@/lib/support/supportRequests";
import { screenshotSrc } from "@/lib/feedback/screenshotSrc";

/**
 * /dashboard/admin/feedback
 *
 * Triage inbox for the admin role. Lists every feedback report for
 * the company; each transition through status (open → triaged →
 * in_progress → resolved / declined / duplicate) emits a separate
 * `feedback.status_changed` event into the §3.1 chain, so the
 * journey is on the record.
 *
 * Per §3.6 "make-learning-visible," users who submitted feedback can
 * see the journey of their report — admins use this surface to drive
 * those transitions.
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
  author_id: string | null;
  parent_id: string | null;
  triaged_at: string | null;
  resolved_at: string | null;
  resolution_note: string | null;
  duplicate_of: string | null;
  created_at: string;
  /** Its author sent it to EloState support (C-COM-14, 2026-12-26): the company sees that, and support's status. */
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

const STATUS_COLORS: Record<FeedbackStatus, string> = {
  open: "border-default bg-surface text-secondary",
  triaged: "border-arc-400/40 bg-arc-400/10 text-arc-300",
  in_progress: "border-ember-400/40 bg-ember-400/10 text-brand",
  resolved: "border-emerald-500/40 bg-emerald-500/10 text-emerald-300",
  declined: "border-default bg-surface-raised text-muted",
  duplicate: "border-default bg-surface-raised text-muted",
};

export default function AdminFeedbackPage() {
  const toast = useToast();
  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState<FeedbackRow[]>([]);
  const [statusFilter, setStatusFilter] = useState<FeedbackStatus | "all">(
    "open"
  );
  const [kindFilter, setKindFilter] = useState<FeedbackKind | "all">("all");
  const [expanded, setExpanded] = useState<string | null>(null);

  // A failed read is said where the list goes, with Try again (2026-12-24). Before, a failure showed "No feedback
  // matching your filter", or the last filter's rows under the new filter, and no answer said nothing at all.
  const [loadFailed, setLoadFailed] = useState(false);
  const load = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (statusFilter !== "all") params.set("status", statusFilter);
      if (kindFilter !== "all") params.set("kind", kindFilter);
      const res = await fetch(`/api/feedback?${params.toString()}`).catch(() => null);
      const data = res && res.ok ? ((await res.json().catch(() => null)) as { feedback?: FeedbackRow[] } | null) : null;
      if (!data || !Array.isArray(data.feedback)) {
        setLoadFailed(true);
        return;
      }
      setLoadFailed(false);
      setRows(data.feedback);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusFilter, kindFilter]);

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

  const transition = async (
    id: string,
    next: FeedbackStatus,
    resolution_note?: string
  ) => {
    const res = await sendJson(`/api/feedback/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: next, resolution_note }),
    });
    if (!res.ok) {
      if (res.unknown) void load();
      const data = res.j;
      toast.error(res.unknown ? UNSURE_TITLE : "Triage failed", data.error ?? "The server turned this down without saying why. Try again in a moment.");
      return;
    }
    toast.success(`Marked ${next.replace("_", " ")}`);
    void load();
  };

  return (
    <div className="min-h-screen bg-base">
      <TopBar
        title="Feedback inbox"
        subtitle="Triage tester reports — every transition lands on the event chain"
      />
      <div className="p-4 md:p-6 max-w-5xl mx-auto space-y-5">
        {/* Filters */}
        <div className="glass-card p-4">
          <div className="flex items-center gap-2 mb-3">
            <Filter className="w-3.5 h-3.5 text-brand" aria-hidden />
            <p className="text-xs uppercase tracking-widest text-muted">
              Filter
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 mb-2">
            {(
              ["all", "open", "triaged", "in_progress", "resolved", "declined", "duplicate"] as const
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
                {s === "all" ? "All" : s.replace("_", " ")}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              ["all", "bug", "friction", "idea", "question", "praise", "smoke_test_result"] as const
            ).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setKindFilter(k)}
                className={`text-[10px] px-2 py-0.5 rounded-md border transition-colors ${
                  kindFilter === k
                    ? "border-brand bg-ember-400/8 text-brand"
                    : "border-default text-muted hover:text-primary"
                }`}
              >
                {k === "all" ? "All kinds" : k.replace("_", " ")}
              </button>
            ))}
          </div>
        </div>

        {/* Stats */}
        <div className="grid grid-cols-3 md:grid-cols-6 gap-2">
          {(
            ["open", "triaged", "in_progress", "resolved", "declined", "duplicate"] as const
          ).map((s) => (
            <div
              key={s}
              className={`glass-card p-3 ${s === statusFilter ? "border-brand" : ""}`}
            >
              <p className="text-[10px] uppercase tracking-widest text-muted">
                {s.replace("_", " ")}
              </p>
              <p className="text-lg font-bold text-primary">{counts[s]}</p>
            </div>
          ))}
        </div>

        {/* List */}
        {loading ? (
          <div className="flex items-center justify-center gap-2 text-xs text-muted py-10">
            <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden /> Loading…
          </div>
        ) : loadFailed ? (
          <div className="glass-card p-6">
            <LoadFailedLine onRetry={load} className="justify-center text-xs text-muted">
              Couldn&apos;t load feedback for this filter.
            </LoadFailedLine>
          </div>
        ) : rows.length === 0 ? (
          <div className="glass-card p-6 text-center">
            <MessageSquarePlus
              className="w-6 h-6 text-muted mx-auto mb-2"
              aria-hidden
            />
            <p className="text-sm text-primary mb-1">No feedback matching your filter.</p>
            <p className="text-xs text-muted">
              Either nothing has been reported yet, or your filter is too narrow.
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            {rows.map((row) => (
              <FeedbackRowCard
                key={row.id}
                row={row}
                expanded={expanded === row.id}
                onToggle={() =>
                  setExpanded((curr) => (curr === row.id ? null : row.id))
                }
                onTransition={transition}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function FeedbackRowCard({
  row,
  expanded,
  onToggle,
  onTransition,
}: {
  row: FeedbackRow;
  expanded: boolean;
  onToggle: () => void;
  onTransition: (
    id: string,
    next: FeedbackStatus,
    resolution_note?: string
  ) => void | Promise<void>;
}) {
  const [note, setNote] = useState(row.resolution_note ?? "");
  // Coach v5 — the admin is writing a resolution note. The
  // feedbackKind tells the Coach what kind of feedback is being
  // resolved (bug / idea / friction / praise) so the right
  // Knowledge Base layer is applied.
  const [askCoachToken, setAskCoachToken] = useState(0);
  const coachV5Payload = useMemo<CoachContextPayload>(
    () => ({ feedbackKind: row.kind }),
    [row.kind]
  );
  const Icon = KIND_ICONS[row.kind];
  const screenshot = screenshotSrc(row.payload);
  const { enabled: coachEnabled } = useCoachEnabled();

  return (
    <div className="glass-card p-3">
      <button
        type="button"
        onClick={onToggle}
        className="w-full text-left flex items-start gap-3"
      >
        <Icon className="w-4 h-4 text-brand mt-0.5 flex-shrink-0" aria-hidden />
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-1">
            <p className="text-sm font-semibold text-primary truncate flex-1">
              {row.title}
            </p>
            <span
              className={`text-[10px] uppercase tracking-widest font-bold px-2 py-0.5 rounded border ${STATUS_COLORS[row.status]}`}
            >
              {row.status.replace("_", " ")}
            </span>
            {row.support && (
              <span title="Its author sent this report to EloState support" className="rounded border border-brand/40 bg-brand/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-widest text-brand">
                {/* An admin reading this is often not the sender: "Needs more from you" would name the wrong person (review round 50). */}
                EloState: {row.support.status === "need_more_info" ? "Needs more from the sender" : row.support.status ? SUPPORT_STATUS_LABELS[row.support.status] : "Sent"}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 text-[10px] text-muted font-mono">
            <span>{row.kind}</span>
            <span>·</span>
            <span>{row.page_path}</span>
            {/* Per TT.md A21 audit MED fix — surface the source
                context so smoke-test-spawned feedback can be
                triaged differently than floating-button feedback
                (different urgency, different §1.6 close-the-loop
                relationship). */}
            {row.payload["source_context"] === "smoke_test" && (
              <>
                <span>·</span>
                <span className="text-brand">smoke test</span>
              </>
            )}
            <span>·</span>
            <span>{new Date(row.created_at).toLocaleString()}</span>
          </div>
        </div>
      </button>

      {expanded && (
        <div className="mt-3 pt-3 border-t border-default space-y-3">
          {row.body && (
            <p className="text-xs text-secondary leading-relaxed whitespace-pre-wrap">
              <MentionText text={row.body} />
            </p>
          )}

          {screenshot && (
            <div className="rounded-lg border border-default overflow-hidden">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={screenshot} alt="Screenshot" className="w-full h-auto" />
            </div>
          )}

          {/* Triage actions */}
          <div>
            {coachEnabled && (
              <>
                <CoachPanelV5
                  draft={note}
                  contextType="feedback"
                  contextPayload={coachV5Payload}
                  askCoachToken={askCoachToken}
                  onAcceptRevision={(revised) => setNote(revised)}
                />
                <div className="mb-2 flex justify-end">
                  <AskCoachButton
                    disabled={!note.trim()}
                    onAsk={() => setAskCoachToken((t) => t + 1)}
                  />
                </div>
              </>
            )}
            <textarea aria-label="Resolution / decline note (saved with the transition event)"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={2}
              placeholder="Resolution / decline note (saved with the transition event)"
              className="w-full bg-surface border border-default rounded-lg px-3 py-2 text-xs text-primary placeholder:text-muted focus:outline-none focus:border-ember-400/50 focus:ring-1 focus:ring-ember-400/30 resize-none mb-2"
            />
            <div className="flex flex-wrap items-center gap-2">
              {(["triaged", "in_progress", "resolved", "declined"] as FeedbackStatus[]).map(
                (s) => {
                  const hints: Record<FeedbackStatus, { whatItIs: string; why: string; how: string; principle?: string }> = {
                    open: { whatItIs: "", why: "", how: "" },
                    triaged: {
                      whatItIs: "Moves the report from Open to Triaged — meaning an admin has READ it and acknowledged its category and severity. The tester sees the move on their My Feedback page.",
                      why: "Triaged is the first acknowledgment moment. Reports that sit in Open beyond a day or two erode the tester's belief that feedback matters. The triaged transition is the structural answer to 'did anyone see this?'",
                      how: "Click after reading the report and confirming the kind + severity look right. Write an optional note about scope or next steps before transitioning if useful.",
                      principle: "Acknowledgment within hours preserves the feedback channel. Silence kills it.",
                    },
                    in_progress: {
                      whatItIs: "Moves the report to In Progress — meaning someone is actively working on it. The tester sees this state and knows their report is being addressed RIGHT NOW.",
                      why: "Some reports get fixed within hours; others within months. The in-progress state separates 'we plan to do this someday' from 'we are doing this now', which materially changes the tester's read of the channel.",
                      how: "Click when work has actually started. Pair with a note explaining what's being attempted. Do NOT use this state as a parking lot for 'should fix eventually' — that's what Triaged is for.",
                      principle: "In Progress is a high-quality signal. Reserving it for actually-being-worked-on keeps it meaningful.",
                    },
                    resolved: {
                      whatItIs: "Marks the report as RESOLVED — meaning the underlying issue has been addressed (bug fixed, feature shipped, friction smoothed). The tester sees the move and can verify whether their original problem is gone.",
                      why: "Resolved is the closure moment that proves the channel works. The tester filed a report; an admin engaged with it; a fix shipped; the loop closed. Compound effect: testers who see closure file more (and better-shaped) reports next time.",
                      how: "Click when the underlying issue is actually addressed in the product. Add a note explaining what changed so the tester knows what to verify. The chain event makes the resolution auditable.",
                      principle: "Resolution is what makes the feedback channel a real channel. Closure beats acknowledgment.",
                    },
                    declined: {
                      whatItIs: "Closes the report WITHOUT addressing the underlying issue — meaning the team has decided not to act on this report. Requires a reason note explaining WHY (out of scope, won't fix, working as intended, duplicate handled elsewhere).",
                      why: "Declining is the honest path when an issue isn't worth addressing. Without the explicit decline state, those reports would either sit Open forever (silent gap) or get marked Resolved without actually being fixed (lies). The reason note routes future similar reports correctly — duplicates can be merged, scope conversations can refer back.",
                      how: "Click. Write the reason honestly. 'Won't fix because X' is honest; 'declined' alone is not. The reason becomes the record.",
                      principle: "Declining honestly is more respectful than ghosting. The reason is the structural respect.",
                    },
                    duplicate: { whatItIs: "", why: "", how: "" },
                  };
                  const h = hints[s];
                  return (
                    <LearningHint
                      key={s}
                      category="Feedback · Triage"
                      title={`Mark ${s.replace("_", " ")}`}
                      whatItIs={h.whatItIs}
                      why={h.why}
                      how={h.how}
                      principle={h.principle}
                    >
                      <button
                        type="button"
                        disabled={row.status === s}
                        onClick={() => void onTransition(row.id, s, note)}
                        className="text-[11px] font-semibold px-3 py-1.5 rounded-lg border border-default hover:border-strong text-secondary hover:text-primary disabled:opacity-40 disabled:cursor-not-allowed"
                      >
                        Mark {s.replace("_", " ")}
                      </button>
                    </LearningHint>
                  );
                }
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
