"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import {
  AlertTriangle,
  Bug,
  Camera,
  CheckCircle2,
  HelpCircle,
  Lightbulb,
  Loader2,
  Send,
  Sparkles,
  ThumbsUp,
  X,
} from "lucide-react";
import { captureScreenshot } from "@/lib/feedback/screenshot";
import { useToast } from "@/components/ui/toast";
import { useKeepTyped } from "@/components/ui/useDialog";
import { FeedbackScreenshotEditor } from "./FeedbackScreenshotEditor";
import { MentionInput, type MentionMember } from "@/components/ui/MentionInput";
import { fetchTeam } from "@/lib/data/team";
import { CoachPanelV5 } from "@/components/chats/CoachPanelV5";
import { AskCoachButton } from "@/components/chats/AskCoachButton";
import { useCoachEnabled } from "@/lib/coach/useCoachEnabled";
import type { CoachContextPayload } from "@/lib/coach/v5/types";
import { LearningHint } from "@/components/learning/LearningHint";
import { errorText } from "@/lib/http/errorText";
import { fetchJson, sendJson } from "@/lib/http/fetchJson";
import { madeSincePress } from "@/lib/http/madeSincePress";

/**
 * FeedbackPanel — slide-out form for submitting feedback.
 *
 * Constitutional shape:
 *   - kind picker frames the input deliberately (§3.3 — the user
 *     names what they're saying before the System interprets it)
 *   - context capture is automatic — viewport, path, theme, user agent
 *     — so the feedback row has everything needed to reproduce
 *   - screenshot toggle uses the hybrid getDisplayMedia → html2canvas
 *     path. The user clicks once; the tool tries the high-accuracy
 *     path and falls back silently.
 *
 * The submit hits POST /api/feedback which inserts an immutable row
 * and emits a feedback.submitted event into the §3.1 chain.
 */

type FeedbackKind = "bug" | "idea" | "question" | "friction" | "praise";

const KIND_OPTIONS: ReadonlyArray<{
  value: FeedbackKind;
  label: string;
  hint: string;
  Icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    value: "bug",
    label: "Bug",
    hint: "Something is broken or wrong.",
    Icon: Bug,
  },
  {
    value: "friction",
    label: "Friction",
    hint: "It works but feels confusing or slow.",
    Icon: AlertTriangle,
  },
  {
    value: "idea",
    label: "Idea",
    hint: "Suggestion for something new or different.",
    Icon: Lightbulb,
  },
  {
    value: "question",
    label: "Question",
    hint: "Not sure how this should work.",
    Icon: HelpCircle,
  },
  {
    value: "praise",
    label: "Praise",
    hint: "Worked exactly how it should.",
    Icon: ThumbsUp,
  },
];

export function FeedbackPanel({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const pathname = usePathname() ?? "/";

  const [kind, setKind] = useState<FeedbackKind>("bug");
  // Coach v5 Ask-Coach token for the feedback composer.
  const [askCoachToken, setAskCoachToken] = useState(0);
  // Coach v5 contextPayload — the Coach reads feedbackKind so it can
  // tailor which Knowledge Base layer to apply (friction/bug → NVC;
  // praise → Crucial Conv. Start with Heart + Cialdini Liking; idea
  // → Heath Brothers Simplicity; etc.).
  const coachV5Payload = useMemo<CoachContextPayload>(
    () => ({ feedbackKind: kind }),
    [kind]
  );
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [screenshot, setScreenshot] = useState<{
    dataUrl: string;
    method: string;
    bytes: number;
    annotations?: number;
  } | null>(null);
  const [capturing, setCapturing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  // Also send this report to EloState support (C-COM-14, 2026-12-26): off unless ticked; only the company sees it otherwise.
  const [toSupport, setToSupport] = useState(false);
  // Re-entrancy latch: `submitting` state + `disabled` both need a re-render to take effect, so two
  // fast clicks run the SAME render's `submit` closure (which still sees submitting===false) and BOTH
  // POST → duplicate rows in the append-only `feedback` table (unrecoverable). A ref updates
  // synchronously, so the second click short-circuits before its first await. See
  // reference_append_only_double_write_react_flag_guard.
  const submittingRef = useRef(false);
  // What was sent when no answer came: it may be on the record (2026-12-25: the toast said to check first, but the
  // button still filed a second copy on the next press). The person's own feedback is read again: a report with this
  // title and these words made since the press is this one; "absent" (the read worked and shows none) offers Submit
  // again anyway; "unclear" (one whose time cannot be read) says it may be an earlier one; "failed" keeps Submit off
  // until Try again reads it (sweep 2026-12-25: the only way out was to change the title or the words). `still`: a Try
  // again whose read failed again.
  type Held = { key: string; kind: string; title: string; body: string; pressedAt: number; read: "absent" | "unclear" | "failed"; still: boolean };
  const [unsure, setUnsure] = useState<Held | null>(null);
  const sentKey = `${title.trim()}|${body.trim()}`;
  const held = unsure !== null && unsure.key === sentKey;
  const shut = held && unsure?.read === "failed";
  const [rechecking, setRechecking] = useState(false);
  const [done, setDone] = useState(false);
  const [editingScreenshot, setEditingScreenshot] = useState(false);
  const [members, setMembers] = useState<MentionMember[]>([]);
  const { enabled: coachEnabled } = useCoachEnabled();
  // A stray Escape or backdrop click no longer throws away a half-written report (2026-12-25, useKeepTyped).
  const dialogRef = useKeepTyped<HTMLDivElement>(onClose);

  // Pull the company roster once on open so @-autocomplete has the
  // candidate list ready before the tester starts typing.
  useEffect(() => {
    let cancelled = false;
    void fetchTeam().then((snap) => {
      if (cancelled) return;
      setMembers(
        snap.members
          .filter((m) => m.status === "active" && m.fullName)
          .map((m) => ({ id: m.id, fullName: m.fullName as string }))
      );
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Esc to close + focus trap-ish behavior. We keep this minimal —
  // shared Modal would be heavier; this panel is its own surface.
  // While the screenshot editor is open, the editor owns Esc — let it
  // handle the key and skip our own handler so we don't tear down the
  // whole panel when the user just wants out of annotation mode.
  // Body scroll lock — runs once on mount / cleans up on unmount.
  // Don't bind to onClose / editingScreenshot deps; doing so was
  // the same bug class as the Modal (parent passing a new onClose
  // reference every render thrashed the scroll lock).
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  // Esc handler — rebound when onClose / editingScreenshot change
  // so we always read the latest values. No scroll-lock side effects
  // here; those belong to the mount effect above.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (editingScreenshot) return;
      if (dialogRef.escapeIsMine(e)) dialogRef.requestClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [dialogRef, editingScreenshot]);

  // Clipboard paste handler — Ctrl+V (Windows/Linux) or Cmd+V (macOS)
  // anywhere in the panel pulls an image off the clipboard and sets it
  // as the screenshot. The browser fires the `paste` event whenever
  // the modifier-combo lands in our window, so we don't need a custom
  // keydown listener — we just consume the event. This lets a tester
  // paste an image they captured with Snipping Tool / Cmd+Shift+4 /
  // any other native screenshot tool, side-stepping html2canvas
  // entirely when they want absolute pixel control. Skips when the
  // annotation editor is open so its own keys keep working.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (editingScreenshot || done) return;
      if (!e.clipboardData) return;
      const imageItem = Array.from(e.clipboardData.items).find((item) =>
        item.type.startsWith("image/")
      );
      if (!imageItem) return;
      const blob = imageItem.getAsFile();
      if (!blob) return;
      e.preventDefault();
      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = reader.result;
        if (typeof dataUrl !== "string") return;
        setScreenshot({
          dataUrl,
          method: "clipboard",
          bytes: blob.size,
        });
        toast.success("Screenshot pasted", "From your clipboard — annotate below.");
      };
      reader.readAsDataURL(blob);
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, [editingScreenshot, done, toast]);

  const captureNow = async () => {
    if (capturing) return;
    setCapturing(true);
    try {
      const result = await captureScreenshot();
      if (!result) {
        toast.warn(
          "Couldn't capture screenshot",
          "The page render returned nothing. Try again, or submit without a screenshot."
        );
        return;
      }
      setScreenshot({
        dataUrl: result.dataUrl,
        method: result.method,
        bytes: result.bytes,
      });
    } finally {
      setCapturing(false);
    }
  };

  // The person's own feedback, or null when the read failed.
  const readMine = async (): Promise<Array<{ kind?: string; title?: string; body?: string | null; created_at?: string }> | null> => {
    try {
      const j = await fetchJson<{ feedback?: unknown }>("/api/feedback?mine=1", { cache: "no-store" });
      return Array.isArray(j.feedback) ? j.feedback : null;
    } catch {
      return null;
    }
  };
  const settle = (h: Omit<Held, "read" | "still">, mine: NonNullable<Awaited<ReturnType<typeof readMine>>>) => {
    const same = mine.filter((f) => f.kind === h.kind && (f.title ?? "").trim() === h.title && (f.body ?? "").trim() === h.body);
    const since = same.map((f) => madeSincePress(f.created_at, h.pressedAt));
    if (since.includes(true)) {
      setUnsure(null);
      setDone(true);
      toast.success("Feedback received", "The server did not answer, but it is on the record in My feedback." + (toSupport ? " Check there whether it reached EloState support; sending it again from there is safe." : ""));
      return;
    }
    setUnsure({ ...h, read: since.includes(null) ? "unclear" : "absent", still: false });
  };
  const recheck = async () => {
    const h = unsure;
    if (!h || rechecking) return;
    setRechecking(true);
    try {
      const mine = await readMine();
      if (!mine) return setUnsure({ ...h, still: true });
      settle(h, mine);
    } finally {
      setRechecking(false);
    }
  };
  const heldLine = !held || !unsure
    ? null
    : unsure.read === "absent"
      ? "The server did not answer, and your feedback read again does not show this report, so it probably was not received. Press Submit again anyway to send it."
      : unsure.read === "unclear"
        ? "The server did not answer. Your feedback shows a report with this title and these words, but it may be an earlier one: check My feedback, and press Submit again anyway only if it is not this one."
        : "The server did not answer, so this may have been received, and your feedback could not be read again. Submit waits until Try again reads it, so it is not filed twice." +
          (unsure.still ? " It still did not load." : "");

  const submit = async () => {
    if (submittingRef.current || !title.trim() || shut) return;
    const sent = sentKey;
    const sentTitle = title.trim();
    const sentBody = body.trim();
    const pressedAt = Date.now();
    submittingRef.current = true;
    setSubmitting(true);
    try {
      const viewport = {
        width: window.innerWidth,
        height: window.innerHeight,
        devicePixelRatio: window.devicePixelRatio,
        theme: document.documentElement.getAttribute("data-theme") ?? null,
        userAgent: navigator.userAgent,
      };
      const payload: Record<string, unknown> = {};
      if (screenshot) {
        // Inline base64 in payload for now. A future migration can
        // move this to Supabase Storage if size becomes an issue.
        // See `src/lib/feedback/screenshot.ts` for rationale.
        payload.screenshot_data_url = screenshot.dataUrl;
        payload.screenshot_method = screenshot.method;
        payload.screenshot_bytes = screenshot.bytes;
        if (screenshot.annotations) {
          payload.screenshot_annotations = screenshot.annotations;
        }
      }
      // Per TT.md A21 audit (2026-06-18) MED finding — surface the
      // origin context in the payload so admin triage can tell
      // smoke-test-spawned feedback from floating-button feedback.
      // Closes the §1.6 close-the-loop gap that auditors flagged.
      const sourceContext = pathname.startsWith("/dashboard/smoke-test")
        ? "smoke_test"
        : "floating_button";
      const res = await sendJson("/api/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind,
          title: title.trim(),
          body: body.trim(),
          page_path: pathname,
          viewport,
          payload: { ...payload, source_context: sourceContext },
          ...(toSupport ? { to_support: true } : {}),
        }),
      });
      // No answer, or a gateway page with no sentence: the feedback may be on the record, and sending again would file it
      // twice. What was written stays, and the person's own list is where to check (supervisor round 27 sweep).
      if (res.unknown) {
        const h = { key: sent, kind, title: sentTitle, body: sentBody, pressedAt };
        const mine = await readMine();
        if (!mine) return setUnsure({ ...h, read: "failed", still: false });
        return settle(h, mine);
      }
      if (!res.ok) {
        // The route's own sentence, never a status code.
        toast.error("Couldn't submit", (res.j as { error?: string }).error ?? "Try again.");
        return;
      }
      // Coach v2 (mirror, A11) — log per-heuristic observations on the
      // final feedback body. Subject is the feedback id when the API
      // returns it; otherwise stays generic. Async, non-blocking.
      const submitted = res.j as {
        id?: string;
        supportSent?: boolean;
      };
      const fbSubject = submitted.id
        ? `feedback:${submitted.id}`
        : "feedback:draft";
      void import("@/lib/coach/observe").then(({ observePatterns }) =>
        observePatterns({ subject: fbSubject, bodyText: body.trim() })
      );
      setUnsure(null);
      setDone(true);
      if (submitted.supportSent === false) toast.error("Saved, but not sent to EloState support", "Open it in My feedback and press Send to EloState support.");
      else toast.success("Feedback received", submitted.supportSent ? "It's on the record, and EloState support has it too." : "Thanks — it's now on the record.");
    } catch (err) {
      toast.error(
        "Network error",
        errorText(err, "Try again")
      );
    } finally {
      setSubmitting(false);
      submittingRef.current = false;
    }
  };

  return (
    <div
      className="fixed inset-x-0 top-0 bottom-[var(--update-banner-h,0px)] z-[80] flex"
      role="dialog"
      aria-modal="true"
      aria-label="Send feedback"
      data-feedback-ignore
    >
      {/* Backdrop */}
      <button
        type="button"
        aria-label="Dismiss feedback"
        onClick={() => dialogRef.requestClose()}
        className="flex-1 bg-black/40 backdrop-blur-sm"
      />
      {/* Panel — the full height of the fixed overlay, which ends above the update notice (cross-exam round 61; at h-dvh
          the form's footer ran under it), + flex column keeps the iOS keyboard from eating the bottom of the form, and
          the safe-area-top push puts the header below the status bar / Dynamic Island. */}
      <div
        ref={dialogRef}
        className="w-full max-w-md bg-base border-l border-default shadow-2xl h-full flex flex-col overflow-hidden"
      >
        <div className="flex-shrink-0 z-10 flex items-center justify-between px-5 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))] bg-base border-b border-default">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-brand" aria-hidden />
            <h2 className="text-sm font-semibold text-primary">Send feedback</h2>
          </div>
          <button
            onClick={onClose}
            aria-label="Close"
            className="text-muted hover:text-primary p-1 rounded"
          >
            <X className="w-4 h-4" aria-hidden />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto pb-[max(1rem,env(safe-area-inset-bottom))]">
        {done ? (
          <div className="p-6 flex flex-col items-center text-center gap-3">
            <CheckCircle2 className="w-10 h-10 text-emerald-400" aria-hidden />
            <p className="text-sm text-primary">
              Thanks — your feedback is on the §3.1 record.
            </p>
            <p className="text-xs text-muted leading-relaxed max-w-xs">
              You&apos;ll see the journey of this report (triaged → in progress
              → resolved) in your feedback history.
            </p>
            <button
              onClick={onClose}
              className="mt-2 text-xs text-brand hover:text-primary px-3 py-1.5"
            >
              Close
            </button>
          </div>
        ) : (
          <div className="p-5 space-y-4">
            <p className="text-xs text-muted leading-relaxed">
              Submitting from <code className="font-mono text-brand">{pathname}</code>.
              Every report becomes a permanent §3.1 asset; patterns earn
              problem status via §3.2.
            </p>

            {/* Kind picker */}
            <div>
              <label className="block text-[10px] uppercase tracking-widest text-muted mb-2">
                Kind
              </label>
              <LearningHint
                as="block"
                category="Feedback · Report"
                title="What kind of feedback"
                whatItIs="Five frames for what you're about to say — bug, friction, idea, question, or praise. You name the intent before writing the details."
                why="Naming the kind first changes what you write and how it's triaged. 'Friction' and 'bug' are different problems even when they touch the same screen, and separating them keeps praise from being lost in a bug queue. The System interprets after you've framed it, not before."
                how="Pick the frame that fits before writing. Unsure between friction and bug? Friction is 'it works but fights me'; bug is 'it's broken or wrong.'"
                principle="Naming what you're saying before you say it makes the message land where it's useful."
              >
              <div className="grid grid-cols-1 gap-1.5">
                {KIND_OPTIONS.map((opt) => {
                  const Icon = opt.Icon;
                  const active = kind === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setKind(opt.value)}
                      className={`flex items-start gap-2.5 text-left p-2.5 rounded-lg border transition-colors ${
                        active
                          ? "border-brand bg-ember-400/8"
                          : "border-default bg-surface hover:border-strong"
                      }`}
                    >
                      <Icon
                        className={`w-4 h-4 mt-0.5 flex-shrink-0 ${
                          active ? "text-brand" : "text-muted"
                        }`}
                        aria-hidden
                      />
                      <div>
                        <p className="text-xs font-semibold text-primary">
                          {opt.label}
                        </p>
                        <p className="text-[11px] text-muted">{opt.hint}</p>
                      </div>
                    </button>
                  );
                })}
              </div>
              </LearningHint>
            </div>

            {/* Title */}
            <LearningHint
              as="block"
              category="Feedback · Report"
              title="Title"
              whatItIs="A one-line summary of what happened or what you noticed. The only required field."
              why="The title is what a triager scans in a list of dozens. A specific one — 'Save button does nothing on the team page' — gets acted on faster than 'bug.' It's required because a report with no summary is a report nobody can prioritize."
              how="One concrete sentence: what you saw or expected, not just where. Save the reproduction detail for the Details field below."
              principle="A report is only as findable as its first line."
            >
            <div>
              <label className="block text-[10px] uppercase tracking-widest text-muted mb-1.5">
                Title <span className="text-brand">*</span>
              </label>
              <input aria-label="One sentence — what happened or what you noticed"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="One sentence — what happened or what you noticed"
                maxLength={200}
                className="w-full bg-surface border border-default rounded-lg px-3 py-2 text-sm text-primary placeholder:text-muted focus:outline-none focus:border-ember-400/50 focus:ring-1 focus:ring-ember-400/30"
              />
            </div>
            </LearningHint>

            {/* Body — MentionInput supports @-tagging teammates. Type
                "@" + name to insert a styled mention; on submit the
                server emits mention.created events into the §3.1 chain
                so the tag is on the record. */}
            <LearningHint
              as="block"
              category="Feedback · Report"
              title="Details (and the writing coach)"
              whatItIs="The full description, with @-tagging to pull in a teammate. When the coach is on, it reads your draft and offers a clearer version you can accept or ignore."
              why="Most feedback fails not because the reporter was wrong but because the message was hard to act on — vague, or aimed at no one. @-tags put the report in front of the right person on the record; the coach helps you say it in a way the reader can use. The coach suggests; it never rewrites for you or sends on your behalf."
              how="Say what you expected, what happened, and anything that helps reproduce it. Type @ to tag a teammate. Read the coach's take — accept it if it's clearer, keep yours if it isn't."
              principle="Feedback that's easy to act on gets acted on; the clarity is the reporter's half of the job."
            >
            <div>
              <label className="block text-[10px] uppercase tracking-widest text-muted mb-1.5">
                Details
                <span className="ml-2 text-muted/70 font-normal normal-case tracking-normal">
                  · type <kbd className="font-mono text-brand">@</kbd> to tag a
                  teammate
                </span>
              </label>
              {/* Coach surface — v5 (LLM-primary, conversational) when
                  the migration flag is on; v4 chip as fallback. The v5
                  Coach reads the feedbackKind as the surface context so
                  it knows whether to apply NVC (for friction/bug),
                  Crucial Conversations (high-stakes), or Heath Brothers
                  Simplicity (for ideas / questions). */}
              {coachEnabled && (
                <>
                  <CoachPanelV5
                    draft={body}
                    contextType="feedback"
                    contextPayload={coachV5Payload}
                    askCoachToken={askCoachToken}
                    onAcceptRevision={(revised) => setBody(revised)}
                  />
                  <div className="mb-2 flex justify-end">
                    <AskCoachButton
                      disabled={!body.trim()}
                      onAsk={() => setAskCoachToken((t) => t + 1)}
                    />
                  </div>
                </>
              )}
              <MentionInput
                value={body}
                onChange={setBody}
                members={members}
                rows={5}
                placeholder="What you expected, what actually happened, anything that helps reproduce…"
                className="w-full bg-surface border border-default rounded-lg px-3 py-2 text-sm text-primary placeholder:text-muted focus:outline-none focus:border-ember-400/50 focus:ring-1 focus:ring-ember-400/30 resize-none leading-relaxed"
              />
            </div>
            </LearningHint>

            <label className="flex items-start gap-2 text-xs text-secondary">
              <input type="checkbox" checked={toSupport} onChange={(e) => setToSupport(e.currentTarget.checked)} className="mt-0.5" />
              <span>Also send to EloState support. Your company sees every report; EloState sees this one too, with its screenshot and page, and answers in My feedback.</span>
            </label>

            {/* Screenshot */}
            <LearningHint
              as="block"
              category="Feedback · Report"
              title="Screenshot"
              whatItIs="An optional image of what you're reporting — captured from the current page silently, or pasted from your clipboard. Click it to draw arrows, boxes, and labels pointing at the exact thing."
              why="A pixel a reader can see removes a paragraph you'd otherwise have to write, and an annotation removes the 'which button?' round-trip that stretches a fix across days. The capture asks for no permission prompt so adding it stays a single click instead of a decision."
              how="Click Capture for the current page, or paste a region you grabbed with Snipping Tool / Cmd+Shift+4. Then click the image to annotate the specific spot. Skip it entirely if words are enough."
              principle="One annotated screenshot ends the back-and-forth that three messages wouldn't."
            >
            <div>
              <label className="block text-[10px] uppercase tracking-widest text-muted mb-1.5">
                Screenshot (optional)
              </label>
              {!screenshot ? (
                <button
                  type="button"
                  onClick={captureNow}
                  disabled={capturing}
                  className="w-full flex items-center justify-center gap-2 border border-default hover:border-strong bg-surface text-secondary hover:text-primary px-3 py-2.5 rounded-lg text-xs disabled:opacity-50"
                >
                  {capturing ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden />
                      Capturing…
                    </>
                  ) : (
                    <>
                      <Camera className="w-3.5 h-3.5" aria-hidden />
                      Capture screenshot
                    </>
                  )}
                </button>
              ) : (
                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={() => setEditingScreenshot(true)}
                    title="Open annotation editor"
                    className="block w-full rounded-lg border border-default overflow-hidden hover:border-strong transition-colors"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={screenshot.dataUrl}
                      alt="Captured screenshot — click to annotate"
                      className="w-full h-auto"
                    />
                  </button>
                  <div className="flex items-center justify-between text-[10px] text-muted">
                    <span className="font-mono">
                      via {screenshot.method} · {Math.round(screenshot.bytes / 1024)} KB
                      {screenshot.annotations
                        ? ` · ${screenshot.annotations} mark${screenshot.annotations === 1 ? "" : "s"}`
                        : ""}
                    </span>
                    <div className="flex items-center gap-3">
                      <button
                        onClick={() => setEditingScreenshot(true)}
                        className="text-brand hover:text-primary font-semibold"
                      >
                        Annotate
                      </button>
                      <button
                        onClick={() => setScreenshot(null)}
                        className="text-brand hover:text-primary"
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                </div>
              )}
              <p className="mt-1.5 text-[10px] text-muted leading-relaxed">
                Captures the current page silently — no permission prompt.
                Click the captured image (or &ldquo;Annotate&rdquo;) to point
                at the thing you&apos;re reporting — arrow, text, highlight,
                box, or circle. You can also paste an image from your
                clipboard with{" "}
                <kbd className="font-mono text-brand">Ctrl/Cmd+V</kbd> (handy
                if you grabbed a region with Snipping Tool or{" "}
                <kbd className="font-mono text-brand">Cmd+Shift+4</kbd>).
              </p>
            </div>
            </LearningHint>

            {editingScreenshot && screenshot && (
              <FeedbackScreenshotEditor
                dataUrl={screenshot.dataUrl}
                onCancel={() => setEditingScreenshot(false)}
                onDone={(newDataUrl, annotationCount, bytes) => {
                  // Keep the existing method label intact, append a
                  // suffix only when marks were actually baked in so the
                  // metadata distinguishes annotated from raw captures.
                  const baseMethod = screenshot.method.replace(/\+annotated$/, "");
                  setScreenshot({
                    dataUrl: newDataUrl,
                    method:
                      annotationCount > 0 ? `${baseMethod}+annotated` : baseMethod,
                    bytes,
                    ...(annotationCount > 0
                      ? { annotations: (screenshot.annotations ?? 0) + annotationCount }
                      : {}),
                  });
                  setEditingScreenshot(false);
                }}
              />
            )}

            {heldLine && (
              <p role="alert" className="text-xs text-amber-700 dark:text-amber-300">
                {heldLine}
                {shut && (
                  <>
                    {" "}
                    <button type="button" onClick={() => void recheck()} disabled={rechecking} className="underline disabled:opacity-50">
                      {rechecking ? "Reading…" : "Try again"}
                    </button>
                  </>
                )}
              </p>
            )}
            {/* Submit */}
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-default">
              <button
                onClick={onClose}
                disabled={submitting}
                className="text-xs text-muted hover:text-primary px-3 py-2 disabled:opacity-40"
              >
                Cancel
              </button>
              <LearningHint
                category="Feedback · Report"
                title="Submit"
                whatItIs="Files the report as a permanent, append-only record and starts it moving through triage. Also captures the page, viewport, and theme automatically so the row can be reproduced."
                why="Every report is kept as an asset, not a transient note — because a single complaint is data, and the same complaint a dozen times is a problem the System can earn the right to surface. Nothing you send is discarded, even the dead ends."
                how="Title is required; everything else strengthens the report. After sending, you can follow it from triaged to in-progress to resolved in your feedback history."
                principle="One report is a note; the same report a dozen times is a pattern the record can prove."
              >
              <button
                onClick={submit}
                disabled={submitting || !title.trim() || shut}
                className="flex items-center gap-2 bg-ember-400 hover:bg-ember-500 disabled:opacity-40 disabled:cursor-not-allowed text-[#09090B] text-xs font-semibold px-4 py-2 rounded-lg transition-colors"
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden />
                    Sending…
                  </>
                ) : (
                  <>
                    <Send className="w-3.5 h-3.5" aria-hidden />
                    {held && !shut ? "Submit again anyway" : "Submit"}
                  </>
                )}
              </button>
              </LearningHint>
            </div>
          </div>
        )}
        </div>
      </div>
    </div>
  );
}
