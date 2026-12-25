"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Video, DoorOpen, Mic, Phone, ListChecks, MessageSquareText } from "lucide-react";
import {
  DeckCard,
  DeckGhostButton,
  DeckButton,
} from "@/components/sales-coach/ui/deck";
import { LearningHint } from "@/components/learning/LearningHint";
import { micHearsRepOnly, type SalesContext } from "@/lib/coach/sessionContext";
import { errorText } from "@/lib/http/errorText";
import { sendJson } from "@/lib/http/fetchJson";

/**
 * StartSessionPanel — the "Start a coaching session" card, self-contained so it
 * can live on more than one surface (founder 2026-07-04: the "Live AI Coach &
 * Sessions" card routes to Sessions and must be able to START a session, not
 * just list them). Own state + start logic. §A21 — one reusable panel.
 */
/**
 * `module` (founder 2026-11-22: Remote Sales completely separate from Sales Coach): Sales Coach starts in-person
 * sessions only; Remote Sales starts Online video or Phone calls and opens them on its own call page.
 */
export function StartSessionPanel({ module = "sales_coach" }: { module?: "sales_coach" | "remote_sales" } = {}) {
  const router = useRouter();
  const remote = module === "remote_sales";
  const [context, setContext] = useState<SalesContext>(remote ? "video" : "in_person");
  const [clientLabel, setClientLabel] = useState("");
  const [territory, setTerritory] = useState("");
  const [approach, setApproach] = useState("");
  const [offer, setOffer] = useState("");
  const [showCapture, setShowCapture] = useState(false);
  // Founder 2026-12-20: a call the scoring rubric does not describe (a first intro, for example) is coached on what
  // was said instead of scored. Off by default, so an ordinary call is scored exactly as before.
  const [noRubric, setNoRubric] = useState(false);
  const [starting, setStarting] = useState(false);
  const startingRef = useRef(false);
  const [error, setError] = useState<string | null>(null);
  // The session may have started (no answer, or an answer cut off): the button stays off and the line opens the calls
  // list fresh, so the same session is not started twice (cross-exam round 29, the After Pitch rule; A21).
  const [startMaybe, setStartMaybe] = useState(false);
  // Voice-enrollment prompt (9/2 meeting): NON-BLOCKING for now (founder rollout choice — prompt now,
  // hard-enforce after the flow is verified in prod). null = unknown/loading, false = show the prompt.
  const [voiceEnrolled, setVoiceEnrolled] = useState<boolean | null>(null);
  useEffect(() => {
    let live = true;
    void fetch("/api/coach/voice-enrollment")
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { enrolled?: boolean } | null) => { if (live) setVoiceEnrolled(d ? Boolean(d.enrolled) : null); })
      .catch(() => { if (live) setVoiceEnrolled(null); });
    return () => { live = false; };
  }, []);

  const start = async () => {
    const label = clientLabel.trim();
    if (!label) {
      setError("Give the session a client / campaign title before starting.");
      return;
    }
    // Synchronous latch: the Start button is not disabled while the POST is
    // in flight, so without this a second click (during the session-create
    // round-trip) would create a duplicate sales session.
    if (startingRef.current) return;
    startingRef.current = true;
    setStarting(true);
    setError(null);
    try {
      const res = await sendJson("/api/coach/sales-session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          context,
          clientLabel: label,
          territory: territory.trim() || undefined,
          approach: approach.trim() || undefined,
          offer: offer.trim() || undefined,
          ...(noRubric ? { rubric: false } : {}),
        }),
      });
      // No answer: the session may exist already, and the route has no duplicate guard, so a second press made a
      // second session. Same words and checks as the Sales Coach home start (A21: one feature, one behavior).
      if (res.unknown) {
        setError("The server did not answer, so the session may have started. Check your sessions before starting another, so it is not counted twice.");
        setStartMaybe(true);
        setStarting(false);
        return;
      }
      if (!res.ok) throw new Error((res.j as { error?: string } | null)?.error ?? "Couldn't start");
      const sessionId = (res.j as { session?: { id?: unknown } } | null)?.session?.id;
      if (typeof sessionId !== "string" || !sessionId) {
        setError("The session started, but the answer was cut off. Check your sessions to open it, rather than starting another.");
        setStartMaybe(true);
        setStarting(false);
        return;
      }
      router.push(remote ? `/dashboard/remote-sales/calls/${sessionId}` : `/dashboard/sales-coach/${sessionId}`);
    } catch (e) {
      setError(errorText(e));
      startingRef.current = false;
      setStarting(false);
    }
    // No finally: on success we navigate away (router.push) and the
    // component unmounts, so the latch intentionally stays set.
  };

  return (
    <DeckCard className="p-4">
      <div className="mb-3 flex items-start justify-between gap-3">
        <h2 className="text-sm font-semibold text-primary pt-1.5">
          Start a coaching session
        </h2>
        <button
          type="button"
          aria-pressed={noRubric}
          onClick={() => setNoRubric((v) => !v)}
          title="For a call the scoring rubric doesn't cover, like a first intro call"
          className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors ${
            noRubric
              ? "border-ember-400/50 bg-ember-400/10 text-brand"
              : "border-default text-secondary hover:text-primary hover:border-strong"
          }`}
        >
          {noRubric ? <MessageSquareText className="w-3.5 h-3.5" aria-hidden /> : <ListChecks className="w-3.5 h-3.5" aria-hidden />}
          {noRubric ? "Coaching without rubric" : "Not a rubric call?"}
        </button>
      </div>
      {noRubric && (
        <p role="status" className="mb-3 rounded-lg border border-ember-400/30 bg-ember-400/[0.06] px-3 py-2 text-[11px] text-secondary">
          This call won&apos;t be scored against the rubric and earns no points. You&apos;ll get coaching on what you
          actually said: what you did well and what to work on. Tap the button again to score it as usual.
        </p>
      )}
      {/* Voice-enrollment prompt — non-blocking (rep can still start). Links to Settings.
          The copy no longer promises sharper attribution: the enrolled pitch is NOT seeded into the live
          cluster (un-wired 2026-09-09 — a fixed seed >~25 Hz from the rep's live pitch inverts attribution,
          worse than the bootstrap). Saying otherwise here teaches a rep that the app's claims are decorative. */}
      {/* Not on Remote Sales (2026-12-24): the link opens Sales Coach settings, which a Remote-Sales-only account cannot
          reach, and the prompt itself says enrollment is not used yet. Sales Coach keeps it. */}
      {voiceEnrolled === false && !remote && (
        <Link
          href="/dashboard/sales-coach/settings"
          className="mb-3 flex items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/[0.06] px-3 py-2 text-[11px] text-amber-700 dark:text-amber-300 hover:border-amber-500/70 transition-colors"
        >
          <Mic className="w-3.5 h-3.5 shrink-0" aria-hidden />
          <span>
            <span className="font-semibold">Enroll your voice</span> — a one-time 6-second check in
            Settings. Not used for speaker attribution yet; it is being reworked.
          </span>
        </Link>
      )}
      <LearningHint
        as="block"
        category={remote ? "Remote Sales · Call" : "Sales Coach · Session"}
        title={remote ? "Video or phone" : "In-person session"}
        whatItIs={remote
          ? "Whether this call happens on an online video meeting or over the phone."
          : "An in-person conversation: a door or a field visit. Phone and video calls are recorded in Remote Sales."}
        why={remote
          ? "The coach reads each channel differently: framing and pacing on video, voice and listening on the phone. Set right, the scoring and the review fit the call."
          : "Sales Coach is built for the doorstep: timing, body language and the next door. Remote calls have their own module so each is coached on its own terms."}
        how={remote
          ? "Pick the one that matches the call, start it, then record it live or upload the recording on its page."
          : "Start the session at the door; the coach listens and the review follows."}
        principle="Coach the channel you're actually in."
      >
        {remote ? (
          <div className="grid grid-cols-2 gap-2 mb-2.5">
            <DeckGhostButton active={context === "video"} onClick={() => setContext("video")}>
              <Video className="w-3.5 h-3.5" aria-hidden />
              Online video
            </DeckGhostButton>
            <DeckGhostButton active={context === "phone"} onClick={() => setContext("phone")}>
              <Phone className="w-3.5 h-3.5" aria-hidden />
              Phone
            </DeckGhostButton>
          </div>
        ) : (
          <p className="mb-2.5 inline-flex items-center gap-1.5 text-xs text-secondary">
            <DoorOpen className="w-3.5 h-3.5" aria-hidden />
            In-person session. Phone and video calls live in Remote Sales.
          </p>
        )}
        {/* §3.4 honesty: on video the device mic hears the REP's side only —
            the prospect is on the far end of the call, not in the mic. Say so
            plainly so the rep's mental model matches what the coach can
            actually do, rather than expecting it to react to the prospect's
            live words. The far end is captured by sharing the call's tab audio at
            live Start (callAudio.ts, founder 2026-11-22). */}
        {micHearsRepOnly(context) && (
          <p className="flex items-start gap-1.5 text-[11px] leading-snug text-secondary mb-2.5">
            <Mic className="w-3 h-3 mt-0.5 shrink-0" aria-hidden />
            <span>
              On {context === "phone" ? "a phone call" : "video"}, your mic hears <strong className="text-primary">your</strong> side. To
              record and transcribe the <strong className="text-primary">prospect</strong>{" "}too, share the call&apos;s tab with its audio when
              you start live (desktop Chrome or Edge). A call in the Zoom or Teams app has no tab to share: join it from the
              browser instead — or upload the call&apos;s recording afterwards. Wear headphones: through speakers your mic hears
              the prospect too, and their words get saved twice.
            </span>
          </p>
        )}
      </LearningHint>
      <LearningHint
        as="block"
        category="Sales Coach · Session"
        title="Client / campaign label"
        whatItIs="A short label for who or what this session is about — a client name, a campaign, or a door number."
        why="It's how you find this exact conversation later to learn from it. A pile of untitled sessions is a history you can't navigate."
        how="Give it something you'll recognize ('Door 17', 'Acme renewal'). It's required — the session won't start without it."
        principle="A conversation you can't find later is a lesson you can't revisit."
      >
        <input aria-label="Client / campaign"
          type="text"
          value={clientLabel}
          onChange={(e) => setClientLabel(e.target.value)}
          placeholder="Client / campaign (required)"
          className="w-full text-xs bg-surface border border-default rounded-xl px-3 py-2.5 text-primary placeholder:text-muted focus:outline-none focus:border-ember-400/50 mb-2.5"
        />
      </LearningHint>
      <LearningHint
        as="block"
        category="Sales Coach · Session"
        title={remote ? "Start Coaching" : "Start session"}
        whatItIs="Begins a coaching session and opens its page, where you run live coaching or upload a recording, then review it."
        why="This is the front door of the whole loop — capture → coach → review → next door. No session, no coaching."
        how="Add a client label, then start. You'll land on the session page to begin live coaching or attach a recording."
        principle="The coaching only compounds if you actually start the door."
      >
        <DeckButton
          pending={starting}
          onClick={() => void start()}
          disabled={!clientLabel.trim() || starting || startMaybe}
          icon={<Mic className={micHearsRepOnly(context) ? "w-6 h-6" : "w-4 h-4"} aria-hidden />}
          // Founder edits 2026-11-30 (E4): on a phone/video call the start button is the one thing on the screen —
          // tall, large and glowing, so nobody wonders "how do I start the session".
          className={micHearsRepOnly(context) ? "w-full !py-5 !text-lg tracking-wide shadow-[0_0_34px_-6px_rgba(250,204,21,0.75)]" : "w-full"}
        >
          {/* Team feedback 2026-12-01 (video, V1): "replace start knocking with Start Coaching" — the phone/video start. */}
          {remote ? "Start Coaching" : "Start session"}
        </DeckButton>
      </LearningHint>
      {micHearsRepOnly(context) && !clientLabel.trim() && (
        <p className="mt-1.5 text-center text-[11px] text-muted">Name the client above, then tap {remote ? "Start Coaching" : "Start session"}.</p>
      )}
      {error && (
        <p role="alert" className="text-[11px] text-amber-300 mt-2">
          {error}
          {startMaybe && (
            <>
              {" "}
              {/* A full load, not a client link: the panel can sit on the very list it points to, which must be read again. */}
              <a href={remote ? "/dashboard/remote-sales/recordings" : "/dashboard/sales-coach/sessions"} className="font-semibold underline">
                Open your sessions
              </a>
            </>
          )}
        </p>
      )}
      <button
        type="button"
        onClick={() => setShowCapture((v) => !v)}
        className="mt-3 text-[11px] text-muted hover:text-secondary transition-colors"
      >
        {showCapture
          ? "− Hide details"
          : "+ Add details (where / how / what) — optional"}
      </button>
      {showCapture && (
        <div className="mt-2 grid grid-cols-1 gap-2">
          <PanelInput
            value={territory}
            onChange={setTerritory}
            placeholder="Where (territory / area)"
          />
          <PanelInput
            value={approach}
            onChange={setApproach}
            placeholder="How (referral / cold / follow-up)"
          />
          <PanelInput
            value={offer}
            onChange={setOffer}
            placeholder="What (the offer)"
          />
        </div>
      )}
    </DeckCard>
  );
}

function PanelInput({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
}) {
  return (
    <input aria-label={placeholder}
      type="text"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      className="w-full text-xs bg-surface border border-default rounded-xl px-3 py-2.5 text-primary placeholder:text-muted focus:outline-none focus:border-ember-400/50"
    />
  );
}
