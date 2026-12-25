"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  Mic,
  DoorOpen,
  ShieldCheck,
  GraduationCap,
  Sparkles,
  Lightbulb,
  MessageSquare,
  Star,
  Bot,
  Target,
  Library,
  ArrowLeft,
  Settings,
} from "lucide-react";
import TopBar from "@/components/layout/TopBar";
import { useExperienceMode } from "@/components/experience/ExperienceModeProvider";
import { MacroModeToggle } from "@/components/sales-coach/doorlog/MacroModeToggle";
import { DoorScreen } from "@/components/sales-coach/doorlog/DoorScreen";
import { MobileHomePager } from "@/components/sales-coach/doorlog/MobileHomePager";
import { StartKnockingButton } from "@/components/sales-coach/doorlog/StartKnockingButton";
import {
  DeckShell,
  DeckCard,
  DeckStat,
  DeckButton,
  SectionLabel,
} from "@/components/sales-coach/ui/deck";
import { LearningHint } from "@/components/learning/LearningHint";
import { ONE_LINERS_LABEL, ROLEPLAY_PRACTICE_LABEL } from "@/lib/coach/labels";
import type { SalesContext } from "@/lib/coach/sessionContext";
import { errorText } from "@/lib/http/errorText";
import { sendJson } from "@/lib/http/fetchJson";

/**
 * /dashboard/sales-coach — Sales Coach product home.
 *
 * Modeled on the C.A.R.E home (§3.6 make-learning-visible), re-centered
 * on sales coaching: this surface shows what the coach helped with this
 * week and whether the agent is growing — measured against their OWN
 * past, never ranked against others (§A18 digital-gym). Every number is
 * real (§3.4); the empty state is the honest truth, not a placeholder.
 */

type Stats = {
  sessionsTotal: number;
  sessionsThisWeek: number;
  activeCount: number;
  awaitingReview: number;
  reviewedCount: number;
  cuesTotal: number;
  reviewsGenerated: number;
  recentGrowth: string[];
};

export default function SalesCoachHome() {
  const router = useRouter();
  const [stats, setStats] = useState<Stats | null>(null);
  // A dashboard-fetch FAILURE (not a genuine zero) — the mobile Pitches pill shows "—" rather than a false "0"
  // that reads as "no pitches" (audit F4b, error-as-no-data honesty / INV22 client twin).
  const [statsError, setStatsError] = useState(false);
  // The rep's name for the mobile "Welcome, [name]" header (PWA home).
  const [name, setName] = useState<string | null>(null);
  // Sales Coach is in-person only (founder 2026-11-22): phone and video calls are started in Remote Sales.
  const context: SalesContext = "in_person";
  const { isStandard } = useExperienceMode();

  const [clientLabel, setClientLabel] = useState("");
  // Phase 2 capture (optional) — WHERE / HOW / WHAT, entered up front.
  const [territory, setTerritory] = useState("");
  const [approach, setApproach] = useState("");
  const [offer, setOffer] = useState("");
  const [showCapture, setShowCapture] = useState(false);
  const [starting, setStarting] = useState(false);
  const startingRef = useRef(false);
  const [error, setError] = useState<string | null>(null);
  // The session may have started (no answer, or an answer cut off): the start button stays off and the line links to
  // the sessions list, so the same session is not started twice (cross-exam round 29, the After Pitch rule).
  const [startMaybe, setStartMaybe] = useState(false);

  // Macro Mode (per-rep). The dashboard owns this so it can FOCUS the mobile home when it's on: hide the two
  // non-door-to-door cards and swap the stat pills for the 3 all-time door KPIs (founder 2026-08-18).
  const [macroOn, setMacroOn] = useState<boolean | null>(null);
  const [macroSaving, setMacroSaving] = useState(false);
  // A failed switch flips back; say why, or the rep sees a switch that will not move (audit 2026-12-15).
  const [macroError, setMacroError] = useState<string | null>(null);
  // The server did not answer a switch and a read-back failed too: the line offers Check again, in place.
  const [macroUnsure, setMacroUnsure] = useState(false);

  /** The setting as the server has it, or null when that cannot be read either. */
  const readMacro = useCallback(async (): Promise<boolean | null> => {
    try {
      const r = await fetch("/api/coach/sales-session/macro-mode");
      return r.ok ? Boolean(((await r.json()) as { enabled?: unknown }).enabled) : null;
    } catch {
      return null;
    }
  }, []);
  const showMacro = useCallback((actual: boolean) => {
    setMacroOn(actual);
    window.dispatchEvent(new CustomEvent("elostate:macro-mode", { detail: actual }));
  }, []);
  // Check again: reads the setting in place. "Reload the page" cleared what the rep had typed on this home
  // (supervisor round 27, the same class as the sign-in wipe the founder reported).
  const checkMacro = useCallback(async () => {
    if (macroSaving) return;
    setMacroSaving(true);
    const actual = await readMacro();
    setMacroSaving(false);
    if (actual === null) {
      setMacroError("Still no answer from the server, so where Macro Mode stands is unknown. Check again in a moment.");
      return;
    }
    showMacro(actual);
    setMacroUnsure(false);
    setMacroError(null);
  }, [macroSaving, readMacro, showMacro]);

  useEffect(() => {
    fetch("/api/coach/sales-session/macro-mode")
      .then((r) => (r.ok ? r.json() : { enabled: false }))
      .then((d) => setMacroOn(Boolean(d.enabled)))
      .catch(() => setMacroOn(false));
  }, []);

  const toggleMacro = useCallback(async () => {
    if (macroOn === null || macroSaving) return;
    const next = !macroOn;
    setMacroSaving(true);
    setMacroError(null);
    setMacroUnsure(false);
    setMacroOn(next); // optimistic
    // Broadcast so SalesCoachShell's sidebar hides/shows the two focus-out entries in sync with the toggle.
    window.dispatchEvent(new CustomEvent("elostate:macro-mode", { detail: next }));
    try {
      const res = await sendJson("/api/coach/sales-session/macro-mode", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ enabled: next }),
      });
      if (res.unknown) {
        // No answer: the switch may have changed on the server. Flipping it back and saying "didn't change" could be
        // untrue, so read the setting again and show the server's answer.
        const actual = await readMacro();
        if (actual === null) {
          setMacroUnsure(true);
          setMacroError(`The server did not answer, so Macro Mode may or may not be ${next ? "on" : "off"}.`);
        } else {
          showMacro(actual);
          if (actual !== next) setMacroError(`Couldn't turn Macro Mode ${next ? "on" : "off"}. Try again.`);
        }
        return;
      }
      if (!res.ok) {
        setMacroOn(!next);
        window.dispatchEvent(new CustomEvent("elostate:macro-mode", { detail: !next }));
        // The route's sentence when it gave one (a signed-out rep reads that the sign-in has ended, not "Try again").
        setMacroError((res.j as { error?: string } | null)?.error ?? `Couldn't turn Macro Mode ${next ? "on" : "off"}. Try again.`);
      }
    } catch {
      setMacroOn(!next);
      window.dispatchEvent(new CustomEvent("elostate:macro-mode", { detail: !next }));
      setMacroError("Couldn't reach the server, so Macro Mode didn't change. Check your connection and try again.");
    } finally {
      setMacroSaving(false);
    }
  }, [macroOn, macroSaving, readMacro, showMacro]);

  const load = useCallback(async () => {
    // Home fetches the dashboard stats (desktop tiles + mobile PITCHES pill)
    // and the rep's name (mobile Welcome header). The reliance trend, patterns,
    // growth ops, pipeline counts + session list moved to Sessions (2026-07-04).
    try {
      const [dRes, idRes] = await Promise.all([
        fetch("/api/coach/sales-session/dashboard").catch(() => null),
        fetch("/api/me/identity").catch(() => null),
      ]);
      if (dRes && dRes.ok) {
        const d = await dRes.json();
        setStats(d.stats ?? null);
      } else {
        // Error-as-no-data fix (audit F4b): a FAILED dashboard fetch is an error, not "0 pitches". The mobile
        // Pitches pill shows "—" on this flag (like the macro totals below); the desktop tiles keep their own
        // documented "honest empty" 0. INV22's client twin.
        setStatsError(true);
      }
      if (idRes && idRes.ok) {
        setName((await idRes.json()).fullName ?? null);
      }
    } catch {
      setStatsError(true); // a .json() throw is also a load failure, not zero pitches
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const start = async () => {
    // Spec 1b: Standard no longer forces a title up front — a door-to-door rep
    // shouldn't have to name a call before it happens; they name it AFTER, once
    // they know what it was ("angry customer"). Empty in Standard → a neutral
    // placeholder they rename on the post-call screen. Expert still requires a
    // title (its history workflow leans on it), unchanged.
    const label = clientLabel.trim() || (isStandard ? "New session" : "");
    if (!label) {
      setError("Give the session a client / campaign title before starting.");
      return;
    }
    // Synchronous latch: `pending={starting}` disables the button only a render
    // after the click, so a double-click would POST two sessions. (Same fix as
    // StartSessionPanel + after-pitch startNextDoor — this is a THIRD start
    // handler, on the coach landing page, that the earlier sweep missed.)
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
        }),
      });
      // No answer: the session may exist already; starting again would make a second one (2026-12-24 sweep).
      if (res.unknown) {
        setError("The server did not answer, so the session may have started. Check your sessions before starting another, so it is not counted twice.");
        setStartMaybe(true);
        setStarting(false);
        return;
      }
      if (!res.ok) throw new Error((res.j as { error?: string }).error ?? "Couldn't start");
      // An answer cut off on the way back is still a started session: say so, never a raw "cannot read 'id'" error
      // (supervisor round 27).
      const sessionId = (res.j as { session?: { id?: unknown } } | null)?.session?.id;
      if (typeof sessionId !== "string" || !sessionId) {
        setError("The session started, but the answer was cut off. Check your sessions to open it, rather than starting another.");
        setStartMaybe(true);
        setStarting(false);
        return;
      }
      router.push(`/dashboard/sales-coach/${sessionId}`);
    } catch (e) {
      setError(errorText(e));
      startingRef.current = false;
      setStarting(false);
    }
    // On success we router.push away and unmount, so the latch stays set.
  };

  return (
    <>
      {/* ── Mobile PWA home ─────────────────────────────────────────────── */}
      {macroOn === true ? (
        // Macro Mode → the swipeable two-page Home (founder "Door Tracker Screen" mockup 2026-09-10): page 0 is
        // the door tracker, swipe left for the original Macro home (page 1). "Back to ELOSTATE" stays ABOVE the
        // pager so it's reachable from either page. The 3 all-time door bubbles were REMOVED from page 1 — page 0
        // owns the funnel numbers now (founder decision, INSPECTION.md).
        <div className="md:hidden flex-1 min-h-0 flex flex-col bg-base pt-[max(0.75rem,env(safe-area-inset-top))]">
          <div className="shrink-0 px-4 pb-1 flex items-center justify-between gap-1.5">
            <Link
              href="/dashboard"
              className="inline-flex items-center gap-1.5 text-[11px] text-muted hover:text-secondary rounded-lg px-2 py-1 -ml-1 hover:bg-surface-raised transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden />
              Back to ELOSTATE
            </Link>

            {/*
              THE WAY OUT, ABOVE THE PAGER — founder report 2026-09-24: "it disappeared and now i
              can't see the button and the normal mode never was triggered and the system remains
              in MACRO mode."

              It was a one-way door, and by construction rather than by accident. Turning Macro
              Mode ON swaps this home for the two-page pager; the full MacroModeToggle card lives
              on PAGE 1; and MobileHomePager opens on PAGE 0 every launch on purpose (its own
              comment: "the index is NOT persisted"). So the only OFF switch moved to a page a rep
              has to know to swipe to — every launch, forever. Two individually-correct decisions
              composing into a trap neither intended, which is the §1.5.1 layer-3 failure: the
              feature works and the workflow dead-ends.

              Placed here for the reason the sibling link is here — this row sits ABOVE the pager
              precisely so it is reachable from either page. The full card stays on page 1; this is
              the escape hatch, not a second copy of the setting.
            */}
            {/* The two right-hand controls are ONE group. With three bare children, justify-between
                spreads them evenly and leaves the gear floating in the middle of the row — visible
                only by rendering it, which is how it was caught. */}
            <span className="flex shrink-0 items-center gap-1.5">
            {/*
              ACCOUNT, because Macro Mode's own bottom nav does not carry it.
              
              MACRO_MOBILE_TABS (SalesCoachShell.tsx) is a deliberate 4-tab bar — Home, Pitch
              Performance, Today's Metrics, Role Play — and the normal MOBILE_TABS' fifth entry,
              "Account" → /dashboard/sales-coach/settings, is not among them. So a Macro rep on a
              phone could reach NONE of what lives there: voice enrollment (which feeds their own
              speaker attribution and therefore their scoring), their rep goal, their name and
              role, learning mode and experience mode.
              
              The same class as the toggle beside it — a mode that hides the way to something —
              and the same fix, for the same reason: this row sits above the pager, so it is
              reachable from either page on every launch. Founder chose this over a fifth tab
              (2026-09-24) so the focused bar they specified in the annotated mockup stays four.
              
              Icon-only: three labelled controls do not fit a 390px row, and this one is a
              destination rather than a decision.
            */}
            <Link
              href="/dashboard/sales-coach/settings"
              aria-label="Account and settings"
              className="inline-flex shrink-0 items-center justify-center rounded-lg border border-default p-1.5 text-secondary hover:text-primary hover:border-strong transition-colors"
            >
              <Settings className="w-3.5 h-3.5" aria-hidden />
            </Link>

            <button
              type="button"
              onClick={toggleMacro}
              disabled={macroSaving}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-default px-2.5 py-1 text-[11px] text-secondary hover:text-primary hover:border-strong disabled:opacity-50 transition-colors"
            >
              <ArrowLeft className="w-3 h-3" aria-hidden />
              {macroSaving ? "Leaving…" : "Exit Macro Mode"}
            </button>
            {macroError && (
              <span role="alert" className="text-[11px] text-amber-700 dark:text-amber-300">
                {macroError}
                {macroUnsure && (
                  <button type="button" onClick={() => void checkMacro()} disabled={macroSaving} className="ml-1.5 underline font-medium disabled:opacity-50">
                    Check again
                  </button>
                )}
              </span>
            )}
            </span>
          </div>
          <MobileHomePager
            pages={[
              <DoorScreen key="door" />,
              <div key="home" className="px-4 pt-1 pb-5">
                {/* Welcome */}
                <div className="text-center pt-1 pb-5">
                  <h1 className="text-2xl font-bold text-brand inline-flex items-center gap-2">
                    Welcome
                    <Star className="w-5 h-5 fill-ember-400 text-ember-400" aria-hidden />
                  </h1>
                  <p className="text-2xl font-bold text-brand leading-tight">{name ?? "back"}</p>
                </div>
                {/* Door Log — the remaining primary door-to-door surface (Today's Metrics lives in the bottom
                    nav; Pitch Performance is reached from the Door Log since 2026-10-01). */}
                <div className="flex justify-center">
                  <div className="w-[calc(50%-0.375rem)]">
                    <MobileCard href="/dashboard/sales-coach/doors" icon={DoorOpen} title="Door Log" sub="Log every door, fast" />
                  </div>
                </div>
                <MacroModeToggle enabled={macroOn} saving={macroSaving} onToggle={toggleMacro} error={macroError} onCheck={macroUnsure ? () => void checkMacro() : undefined} />
                <Link
                  href="/extension/download-sales"
                  className="mt-3 hidden sm:flex items-center justify-between gap-2 rounded-xl border border-ember-400/30 bg-ember-400/[0.06] px-4 py-3 hover:bg-ember-400/[0.1] transition-colors"
                >
                  <span className="flex items-center gap-2 text-sm font-semibold text-primary">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                      <path d="M12 3v12m0 0l-4-4m4 4l4-4M4 17v2a2 2 0 002 2h12a2 2 0 002-2v-2" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                    Get the Sales Coach extension
                  </span>
                  <span className="text-[11px] text-muted">Install &amp; coach anywhere →</span>
                </Link>
                <div className="mt-4">
                  <StartKnockingButton onClick={() => router.push("/dashboard/sales-coach/doors")} />
                </div>
              </div>,
            ]}
          />
        </div>
      ) : (
      <div className="md:hidden flex-1 overflow-y-auto bg-base px-4 pt-[max(1.25rem,env(safe-area-inset-top))] pb-4">
        {/* Exit back to the main ELOSTATE app. The desktop sidebar carries
            this at its footer, but that sidebar is hidden on mobile — so the
            mobile user had no way out (audit F1). Home is a bottom-tab, so
            surfacing it on the hub makes ELOSTATE reachable from any Sales
            Coach page in ≤2 taps. Mirrors C.A.R.E's "Back to ELOSTATE"
            (§1.5.1 layer-3 continuity; §A21 cross-product parity). */}
        <div className="flex justify-start">
          <Link
            href="/dashboard"
            className="inline-flex items-center gap-1.5 text-[11px] text-muted hover:text-secondary rounded-lg px-2 py-1 -ml-1 hover:bg-surface-raised transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden />
            Back to ELOSTATE
          </Link>
        </div>
        {/* Welcome */}
        <div className="text-center pt-1 pb-5">
          <h1 className="text-2xl font-bold text-brand inline-flex items-center gap-2">
            Welcome
            <Star className="w-5 h-5 fill-ember-400 text-ember-400" aria-hidden />
          </h1>
          <p className="text-2xl font-bold text-brand leading-tight">
            {name ?? "back"}
          </p>
        </div>

        {/* Feature grid. Macro Mode shows the THREE door-to-door surfaces (founder wireframe 2026-08-19): Door
            Log + Today's Metrics on top, Pitch Performance full-width below. The normal Sales Coach shows its
            2×2 launchpad (unchanged when Macro is off). While the macro-mode fetch is in flight (macroOn===null)
            a skeleton holds — folding null into the OFF branch flashed the wrong product (+ wrong CTA) on every
            load for a Macro-ON rep (audit 2026-08-19). */}
        {macroOn === null ? (
          <div className="grid grid-cols-2 gap-3">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="rounded-xl border border-default bg-surface h-[88px] animate-pulse" />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3">
            <MobileCard
              href="/dashboard/sales-coach/analytics"
              icon={Mic}
              // Audit F3 (founder pick 2026-08-23): renamed from "Pitch Performance" to end the label collision —
              // that name now uniquely means the macro report card (/doors/report-card). This card opens Analytics.
              title="Pitch Analytics"
              sub="Analyze recent calls & feedback"
            />
            <MobileCard
              href="/dashboard/sales-coach/sessions"
              icon={Bot}
              title="Live AI Coach & Sessions"
              sub="Join live or start AI-coached sessions."
            />
            <MobileCard
              href="/dashboard/sales-coach/roleplay"
              icon={Target}
              title={ROLEPLAY_PRACTICE_LABEL}
              sub="Build your skills with simulated pitches"
            />
            <MobileCard
              href="/dashboard/sales-coach/strategy"
              // Founder 2026-08-01: "One Liners" is the universal name now, sourced from the shared constant so
              // it can't drift from the nav + page title.
              icon={Library}
              title={ONE_LINERS_LABEL}
              sub="Find your top-performing lines and sales strategies"
            />
          </div>
        )}

        {/* Macro Mode — per-rep door-to-door toggle (reveals Door Log + Report Card). */}
        <MacroModeToggle enabled={macroOn} saving={macroSaving} onToggle={toggleMacro} error={macroError} onCheck={macroUnsure ? () => void checkMacro() : undefined} />

        {/* Stat bubbles — Pitches + Roleplays (the non-macro home; Roleplays is honestly 0 until Roleplay
            Practice ships — the no-instant-results honesty rule). Held while macroOn===null so nothing flashes
            before the mode resolves. (The 3 all-time door bubbles moved to page 0 of the Macro pager.) */}
        {macroOn === false && (
          <div className="grid grid-cols-2 gap-3 mt-3">
            <div className="rounded-xl border border-default bg-surface px-3 py-2 flex items-center justify-center gap-2">
              <span className="text-[11px] uppercase tracking-widest text-muted font-bold">Pitches</span>
              <span className="text-lg font-bold text-primary">{statsError ? "—" : stats?.sessionsTotal ?? 0}</span>
            </div>
            <div className="rounded-xl border border-default bg-surface px-3 py-2 flex items-center justify-center gap-2">
              <span className="text-[11px] uppercase tracking-widest text-muted font-bold">Roleplays</span>
              <span className="text-lg font-bold text-primary">0</span>
            </div>
          </div>
        )}

        {/* Get the browser extension — coach the conversation you're viewing (founder request 2026-08-08).
            Hidden on mobile (founder 2026-08-11): the extension is a Chrome/desktop-only install, so promoting
            it on a phone is a dead end — a link the mobile user can't act on. `hidden sm:flex` shows it only at
            the ≥640px widths where installing it is possible. */}
        <Link
          href="/extension/download-sales"
          className="mt-3 hidden sm:flex items-center justify-between gap-2 rounded-xl border border-ember-400/30 bg-ember-400/[0.06] px-4 py-3 hover:bg-ember-400/[0.1] transition-colors"
        >
          <span className="flex items-center gap-2 text-sm font-semibold text-primary">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path d="M12 3v12m0 0l-4-4m4 4l4-4M4 17v2a2 2 0 002 2h12a2 2 0 002-2v-2" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            Get the Sales Coach extension
          </span>
          <span className="text-[11px] text-muted">Install &amp; coach anywhere →</span>
        </Link>

        {/* Start CTA — reveals the existing capture form (a title is required
            before a session can begin, § our rule). */}
        <div className="mt-4">
          {macroOn === null ? null : !showCapture ? (
            <DeckButton
              icon={<Mic className="w-4 h-4" aria-hidden />}
              onClick={() => setShowCapture(true)}
              className="w-full"
            >
              Start Next Pitch Session
            </DeckButton>
          ) : (
            <div className="rounded-xl border border-ember-400/40 bg-surface p-3 space-y-2.5">
              <p className="text-[11px] text-secondary">
                In-person session. Phone and video calls:{" "}
                <Link href="/dashboard/remote-sales" className="text-brand hover:underline">Remote Sales</Link>.
              </p>
              {/* Standard: no name field here (founder 2026-07-26, image 4 "take
                  this out"). The pitch is named AFTER the call on the After-Pitch
                  screen, once the rep knows what it was. Expert still names up
                  front (required — Start is disabled without it). */}
              {!isStandard && (
                <CaptureInput
                  value={clientLabel}
                  onChange={setClientLabel}
                  placeholder="Client / campaign (required)"
                />
              )}
              {error && (
                <p role="alert" className="text-[11px] text-amber-300">
                  {error}
                  {startMaybe && (
                <>
                  {" "}
                  <Link href="/dashboard/sales-coach/sessions" className="font-semibold underline">
                    Open your sessions
                  </Link>
                </>
              )}
                </p>
              )}
              <DeckButton
                pending={starting}
                icon={<Mic className="w-4 h-4" aria-hidden />}
                onClick={() => void start()}
                disabled={startMaybe}
                className="w-full"
              >
                Start session
              </DeckButton>
            </div>
          )}
        </div>
      </div>
      )}

      {/* ── Desktop dashboard (unchanged) ───────────────────────────────── */}
      <div className="hidden md:flex md:flex-col md:flex-1 md:min-h-0">
      <TopBar title="Sales Coach" subtitle="Your coaching, made visible" />
      <DeckShell>
        {/* §3.6 + §A18 reframe — this is a digital gym, not a scorecard. */}
        <LearningHint
          as="block"
          category="Sales Coach · Philosophy"
          title="Made visible, not ranked"
          whatItIs="The framing for this whole surface: it shows your selling made visible — what the coach helped with and whether you lean on fewer cues over time — measured against your OWN past."
          why="A coaching tool becomes surveillance the moment it's used to rank people. This reframe is deliberate: everything here is for growth against yourself, never a leaderboard. The label is what decides whether the data helps or punishes."
          how="Read every number here as a trend against your own history, not against a teammate. If you're a manager, use it to coach a person up — never to compare people."
          principle="Visibility serves growth, or it becomes surveillance — the framing decides which."
        >
          <DeckCard glow className="p-3.5 flex items-start gap-2.5">
            <ShieldCheck className="w-4 h-4 text-brand shrink-0 mt-0.5" aria-hidden />
            <p className="text-[11px] text-secondary leading-relaxed">
              This isn&apos;t a scorecard or a ranking. It&apos;s your selling,
              made visible — what the coach helped with and whether you&apos;re
              needing fewer cues over time, measured against your{" "}
              <span className="text-primary">own</span> past.
            </p>
          </DeckCard>
        </LearningHint>

        {/* Get the browser extension — coach the conversation you're viewing (founder request 2026-08-08).
            Hidden on mobile (founder 2026-08-11): the extension is a Chrome/desktop-only install, so it's a
            dead end on a phone. `hidden sm:block` shows it only at ≥640px widths where installing it works. */}
        <Link href="/extension/download-sales" className="hidden sm:block">
          <DeckCard className="p-3.5 flex items-center justify-between gap-2.5 hover:border-strong transition-colors">
            <span className="flex items-center gap-2 text-sm font-semibold text-primary">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path d="M12 3v12m0 0l-4-4m4 4l4-4M4 17v2a2 2 0 002 2h12a2 2 0 002-2v-2" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              Get the Sales Coach browser extension
            </span>
            <span className="text-[11px] text-muted">Coach the conversation you&apos;re viewing →</span>
          </DeckCard>
        </Link>

        {/* Start a session */}
        <DeckCard className="p-4">
          <h2 className="text-sm font-semibold text-primary mb-3">
            Start a coaching session
          </h2>
          <LearningHint
            as="block"
            category="Sales Coach · Session"
            title="In-person session"
            whatItIs="An in-person conversation: a door or a field visit. Phone and video calls are recorded in Remote Sales."
            why="Sales Coach is built for the doorstep: timing, body language and the next door. Remote calls have their own module so each is coached on its own terms."
            how="Start the session at the door; the coach listens and the review follows."
            principle="Coach the channel you're actually in."
          >
            <p className="mb-2.5 text-xs text-secondary">
              In-person session. Phone and video calls are recorded in{" "}
              <Link href="/dashboard/remote-sales" className="text-brand hover:underline">Remote Sales</Link>.
            </p>
          </LearningHint>
          {/* Standard: no name field here (founder 2026-07-26, image 4) — Standard
              names the pitch AFTER the call on the After-Pitch screen. Expert keeps
              the required up-front label. */}
          {!isStandard && (
            <LearningHint
              as="block"
              category="Sales Coach · Session"
              title="Client / campaign label"
              whatItIs="A short label for who or what this session is about — a client name, a campaign, or a door number."
              why="It's how you find this exact conversation later to learn from it. A pile of untitled sessions is a history you can't navigate."
              how="Give it something you'll recognize ('Door 17', 'Acme renewal'). It's required — the session won't start without it. A trailing number auto-increments when you use 'Start Next Door'."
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
          )}
          <LearningHint
            as="block"
            category="Sales Coach · Session"
            title="Start session"
            whatItIs="Begins a coaching session and opens its page, where you run live coaching or upload a recording, then review it."
            why="This is the front door of the whole loop — capture → coach → review → next door. No session, no coaching."
            how="Add a client label, then start. You'll land on the session page to begin live coaching or attach a recording."
            principle="The coaching only compounds if you actually start the door."
          >
            <DeckButton
              pending={starting}
              onClick={() => void start()}
              disabled={startMaybe || (!isStandard && !clientLabel.trim())}
              icon={<Mic className="w-4 h-4" aria-hidden />}
              className="w-full"
            >
              Start session
            </DeckButton>
          </LearningHint>
          {/* Phase 2 capture — optional WHERE/HOW/WHAT behind a toggle so it
              never blocks the primary title+start flow (L4). */}
          <LearningHint
            as="inline-block"
            category="Sales Coach · Session"
            title="Optional session details"
            whatItIs="An optional expander to capture WHERE (territory), HOW (approach), and WHAT (the offer) for this session, before the call."
            why="Not required, but they let the coach reason about context — tailoring prep to the offer, or letting you later see whether a referral approach outperforms a cold one. Kept optional so they never block starting."
            how="Expand it only when you want richer context; skip it entirely to start fast."
            principle="Context sharpens coaching — but never at the cost of just getting started."
          >
            <button
              type="button"
              onClick={() => setShowCapture((v) => !v)}
              className="mt-3 text-[11px] text-muted hover:text-secondary transition-colors"
            >
              {showCapture ? "− Hide details" : "+ Add details (where / how / what) — optional"}
            </button>
          </LearningHint>
          {showCapture && (
            <div className="mt-2 grid grid-cols-1 gap-2">
              <CaptureInput
                value={territory}
                onChange={setTerritory}
                placeholder="Where (territory / area)"
              />
              <CaptureInput
                value={approach}
                onChange={setApproach}
                placeholder="How (referral / cold / follow-up)"
              />
              <CaptureInput
                value={offer}
                onChange={setOffer}
                placeholder="What (the offer pitched)"
              />
            </div>
          )}
          {error && (
            <p role="alert" className="text-xs text-amber-300 mt-2">
              {error}
              {startMaybe && (
                <>
                  {" "}
                  <Link href="/dashboard/sales-coach/sessions" className="font-semibold underline">
                    Open your sessions
                  </Link>
                </>
              )}
            </p>
          )}
        </DeckCard>

        {/* Macro Mode — per-rep door-to-door toggle. showLinks: on DESKTOP this card carries the nav to the 3
            door surfaces (mobile shows them as home cards); without it a desktop Macro rep had no way to reach
            Door Log / Today's Metrics / Pitch Performance (regression fix 2026-08-19). */}
        <MacroModeToggle enabled={macroOn} saving={macroSaving} onToggle={toggleMacro} showLinks />

        {/* What compounded this week */}
        <SectionLabel icon={Sparkles}>What your coach helped with</SectionLabel>
        <div className="grid grid-cols-2 gap-2.5">
          <LearningHint
            as="block"
            category="Sales Coach · Activity"
            title="Sessions this week"
            whatItIs="How many coaching sessions you've run this week, with your all-time total underneath."
            why="A coaching habit compounds door by door. This is your activity pulse — not a quota, but a signal of whether the coach is actually being used. A week at zero is a coach going to waste."
            how="Aim for a steady rhythm rather than a burst. Watch for weeks that drop to zero — that's the coach going unused, not a break earned."
            principle="Skill is built between doors, not in one heroic session."
          >
            <DeckStat
              icon={GraduationCap}
              label="Sessions / week"
              // Audit F4b class-completion (2026-08-23): on a dashboard-fetch FAILURE show "—", not a false "0"
              // that reads as "zero activity". Same honesty as the mobile Pitches pill + the macro totals
              // (statsError). Completes the error-as-no-data sweep on this page (A26); a genuine 0 still shows 0.
              value={statsError ? "—" : stats?.sessionsThisWeek ?? 0}
              sub={statsError ? "—" : `${stats?.sessionsTotal ?? 0} total`}
              tone="brand"
            />
          </LearningHint>
          <LearningHint
            as="block"
            category="Sales Coach · Learning"
            title="Growth reviews"
            whatItIs="The number of post-call growth reviews the coach has generated from your conversations."
            why="The review is where learning actually happens — the honest read of what worked and the one thing to fix next. A session without a review is time logged but the lesson never pulled."
            how="Run a review after each call. If reviews lag far behind sessions, the transcripts exist but no one is extracting the growth."
            principle="A call you don't review is a call you can only repeat, not improve."
          >
            <DeckStat
              icon={Sparkles}
              label="Growth reviews"
              value={statsError ? "—" : stats?.reviewsGenerated ?? 0}
              sub="From your calls"
              tone="emerald"
            />
          </LearningHint>
          <LearningHint
            as="block"
            category="Sales Coach · Reliance"
            title="Live cues delivered"
            whatItIs="How many in-the-moment cues the coach has whispered during live calls, across all sessions."
            why="Cues help in the moment — but the goal is fewer over time. A high, flat count means reps still lean on the earpiece; a falling count means the moves are becoming their own."
            how="Watch the trend, not the raw number — pair it with the cue-reliance panel below to see whether reliance is actually dropping."
            principle="The coach succeeds when it's needed less, not more."
          >
            <DeckStat
              icon={MessageSquare}
              label="Live cues"
              value={statsError ? "—" : stats?.cuesTotal ?? 0}
              sub="All sessions"
              tone="muted"
            />
          </LearningHint>
          <LearningHint
            as="block"
            category="Sales Coach · Growth"
            title="Growth opportunities"
            whatItIs="The count of specific, practiceable growth opportunities the coach has surfaced for you to work on."
            why="Vague feedback ('get better at closing') doesn't change behavior; one concrete next step does. This is the pile of concrete fixes waiting to be practiced."
            how="Pick one and take it into your next door. Don't try to fix twelve things at once — behavior changes one focus at a time."
            principle="One fix, practiced, beats twelve noted and forgotten."
          >
            <DeckStat
              icon={Lightbulb}
              label="Growth ops"
              value={statsError ? "—" : stats?.recentGrowth.length ?? 0}
              sub="To practice"
              tone="amber"
            />
          </LearningHint>
        </div>

      </DeckShell>
      </div>
    </>
  );
}

/** A tappable feature card on the mobile PWA home (founder 2026-07-04). */
function MobileCard({
  href,
  icon: Icon,
  title,
  sub,
}: {
  href: string;
  icon: typeof Mic;
  title: string;
  sub: string;
}) {
  return (
    <Link
      href={href}
      className="rounded-2xl border border-ember-400/40 bg-surface shadow-[0_0_30px_-16px_rgba(250,204,21,0.5)] p-3.5 flex flex-col items-center justify-center text-center gap-2 aspect-[3/3.4] active:scale-[0.98] transition-transform"
    >
      <Icon className="w-9 h-9 text-brand" strokeWidth={1.5} aria-hidden />
      <span className="text-sm font-bold text-primary leading-tight">
        {title}
      </span>
      <span className="text-[10px] text-muted leading-snug">{sub}</span>
    </Link>
  );
}

function CaptureInput({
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
