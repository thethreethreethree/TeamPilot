"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useConfirmDialog } from "@/components/ui/usePromptDialog";
import { RefreshCw } from "lucide-react";
import { hasUnsentTyping, trackTyping } from "@/lib/ui/unsentTyping";
import { RECORDING_QUIET_END } from "@/lib/recordingHold";

/**
 * VersionWatcher — the structural cure for the recurring "I keep seeing the old version" reports.
 *
 * A running client (especially an installed iOS PWA, which resumes its last bundle instead of re-fetching)
 * can be arbitrarily older than what's deployed. Content-hashed chunks + a max-age=0 HTML don't help if the
 * app never actually reloads the document. This watcher detects staleness and FORCES the update:
 *
 *   - NEXT_PUBLIC_BUILD_COMMIT is baked into THIS bundle at build time (next.config).
 *   - We fetch /api/health (build.commit = the currently-deployed commit) on mount + whenever the app
 *     regains focus (the exact moment a resumed PWA is most likely stale).
 *   - If the two commits are both present AND differ → the running app is old → AUTO-RELOAD it.
 *
 * FORCED update (founder 2026-08-13: clients were stuck on old mobile builds, breaking the capture fix). The
 * earlier version only PROMPTED and left it to the user, so stale clients persisted. Now it reloads itself.
 *
 * Two guards make the force SAFE:
 *   1. NEVER auto-reload while a live recording is in progress (`document.body[data-recording]`, set by
 *      LiveCoachingPanel + CARE useVoiceMode) — interrupting a call would destroy the recording, the exact
 *      failure the capture fix exists to prevent. During a call the banner stays as a manual option; the moment
 *      recording ends ('elostate:recording-ended') — or on the next focus check — the held update is applied.
 *   1b. NEVER auto-reload while the page holds something typed and not sent (founder 2026-12-24: a reload, like
 *      a sign-in that ended, threw away a half-written reply). The same record SessionWatch reads (unsentTyping).
 *      The banner says the update waits; once the box is sent or emptied, the next idle, revisit or checkpoint
 *      applies it.
 *   2. RELOAD AT MOST ONCE PER DEPLOYED COMMIT (sessionStorage). If we reload and come back STILL stale against
 *      the SAME live commit, the reload didn't take — a persistent commit/env drift (e.g. two Vercel projects
 *      serving different commits) — so we STOP auto-reloading and show the manual banner instead of looping
 *      forever. If sessionStorage is unavailable (private mode), we can't guard the loop → degrade to the manual
 *      banner rather than risk it.
 *
 * False-positive safe: does NOTHING unless BOTH commits are present and non-empty (so local dev / off-Vercel
 * builds, where the baked value is "", never reload).
 */

const BAKED = (process.env.NEXT_PUBLIC_BUILD_COMMIT ?? "").trim();
const RELOAD_KEY = "elostate-vw-reloaded-for";

const isRecordingActive = () =>
  typeof document !== "undefined" && document.body.dataset.recording === "1";

/**
 * The safety-critical decision, extracted PURE so it can be unit-tested (the component itself can't be, node-env).
 * Return true → force a reload now. Every guard that returns false is a real safety property:
 *   - need both commits (false-positive safety on local/off-Vercel builds)
 *   - already current → nothing to do
 *   - a call is recording → never interrupt it
 *   - something typed and not sent is on the page → never throw it away
 *   - already reloaded for THIS live commit and still stale → a persistent drift; stop, don't loop
 */
export function shouldForceReload(args: {
  baked: string;
  live: string;
  alreadyTriedThisCommit: boolean;
  recordingActive: boolean;
  /** Something typed on the page and not yet sent (unsentTyping): a reload would throw it away. */
  unsentTyping: boolean;
}): boolean {
  if (!args.baked || !args.live) return false;
  if (args.live === args.baked) return false;
  if (args.recordingActive) return false;
  if (args.unsentTyping) return false;
  if (args.alreadyTriedThisCommit) return false;
  return true;
}

/**
 * Loop-guard READ: has this exact deployed commit already been auto-reloaded for? sessionStorage survives a
 * reload, so after we reload for commit X we record X; if we come back STILL stale for X (the reload didn't take —
 * persistent commit/env drift like the multi-Vercel-project skew) this returns true and we stop instead of looping.
 * Storage absent OR access/read throws (private mode) → treat as ALREADY tried, i.e. DON'T auto-reload (safe: the
 * manual banner still shows). Pure + injectable so the loop-prevention is unit-testable (the decision in
 * shouldForceReload was already tested; this is the execution that feeds it).
 */
export function hasTriedCommit(
  storage: Pick<Storage, "getItem"> | null | undefined,
  key: string,
  live: string,
): boolean {
  if (!storage) return true;
  try {
    return storage.getItem(key) === live;
  } catch {
    return true;
  }
}

/** Loop-guard WRITE: record that we auto-reloaded for this commit. Best-effort — no storage / a throw is a no-op. */
export function markTriedCommit(
  storage: Pick<Storage, "setItem"> | null | undefined,
  key: string,
  live: string,
): void {
  if (!storage) return;
  try {
    storage.setItem(key, live);
  } catch {
    /* best-effort; the caller's other guards already gated the reload */
  }
}

/**
 * Background/focus health checks are throttled to once per HEALTH_CHECK_THROTTLE_MS, but a genuine reopen/revisit
 * (document hidden→visible) BYPASSES the throttle so the secondary auto-update fires on the reopen ITSELF — the
 * founder's stated goal — instead of being deferred to a later visibility change. Pure so the bypass (the
 * reliability-critical half) is unit-testable.
 */
/** The update banner's height while it shows (supervisor round 59). */
export const UPDATE_BANNER_VAR = "--update-banner-h";

export const HEALTH_CHECK_THROTTLE_MS = 30_000;
export function shouldRunCheck(nowMs: number, lastCheckAtMs: number, bypassThrottle: boolean): boolean {
  return bypassThrottle || nowMs - lastCheckAtMs >= HEALTH_CHECK_THROTTLE_MS;
}

// Idle auto-update threshold (founder 2026-08-13, mobile-first team): a stale agent who keeps the app foregrounded
// and never taps the banner or backgrounds the app would stay on the old build. After this long with NO
// interaction (while stale + not recording), we apply the held update. 90s is a strong "not actively using it"
// signal — any tap/scroll/keypress resets it, so active work is never interrupted.
export const IDLE_AUTO_UPDATE_MS = 90_000;

// Foreground detection poll (audit 2026-08-13). `check()` otherwise runs ONLY on mount + revisit
// (visibilitychange→visible), so a mobile agent who keeps the app FOREGROUNDED and never backgrounds it would
// never RE-DETECT a new deploy → `stale` never flips → neither the banner nor the idle auto-update ever fires for
// them (the exact foregrounded case the idle-update targets). Poll /api/health this often so a foregrounded client
// discovers staleness → banner shows + the idle-update arms. Detect-ONLY (never auto-reloads an active session);
// /api/health is a cheap env read, and background tabs throttle setInterval so this is effectively foreground-only.
export const FOREGROUND_POLL_MS = 120_000;

/** sessionStorage that never throws on access (the property getter itself throws in some privacy modes). */
function safeSessionStorage(): Storage | undefined {
  try {
    return typeof sessionStorage !== "undefined" ? sessionStorage : undefined;
  } catch {
    return undefined;
  }
}

export function VersionWatcher() {
  const [confirm, confirmDialog] = useConfirmDialog();
  const [stale, setStale] = useState(false);
  const [reloading, setReloading] = useState(false);
  // An automatic update waiting because something typed is on the page: the banner says so.
  const [heldForTyping, setHeldForTyping] = useState(false);
  const checkingRef = useRef(false);
  // The banner's height, kept in --update-banner-h while it shows, so the page's end, the sidebar and the floating
  // buttons make room for it rather than sit under it; it can stay up a long time while an answer holds it (supervisor
  // round 59).
  const bannerRef = useRef<HTMLDivElement | null>(null);
  const lastCheckRef = useRef(0);
  const reloadTimerRef = useRef<number | null>(null);
  const liveCommitRef = useRef<string>("");
  // Health answered 503 (the database isn't answering): the update is offered with the banner but never applied by itself,
  // since a reload then lands on the sign-in page, which can't sign anyone in until the database is back (review round 56).
  const dataDownRef = useRef(false);
  // The same fact as state, so the idle countdown below starts again once the database is back: a parked tab whose idle
  // timer fired during the outage would otherwise wait for a tap (cross-exam round 57).
  const [dataDown, setDataDown] = useState(false);
  const unmountedRef = useRef(false); // guards the 1.5s reload beat + async check() setState against a torn-down mount

  const scheduleReload = useCallback(() => {
    if (reloadTimerRef.current !== null) return; // already scheduled
    if (dataDownRef.current) return; // the database is down: the banner (manual) stays, no automatic reload
    const live = liveCommitRef.current;
    // Loop guard: reload at most once per deployed commit. sessionStorage survives the reload; after a SUCCESSFUL
    // update the fresh bundle's BAKED === live → not stale → we never get here again. If we DO get here again for
    // the same live commit, the reload didn't take (persistent commit/env drift) → stop, don't loop. Storage
    // unavailable (private mode) → treat as already-tried so we DON'T auto-reload (safe: manual banner remains).
    const storage = safeSessionStorage();
    const alreadyTried = hasTriedCommit(storage, RELOAD_KEY, live);
    const typing = hasUnsentTyping();
    if (!shouldForceReload({ baked: BAKED, live, alreadyTriedThisCommit: alreadyTried, recordingActive: isRecordingActive(), unsentTyping: typing })) {
      setHeldForTyping(typing && !!live && live !== BAKED);
      return; // held for a recording or for typing, already tried, or nothing to do — the banner (manual) stays
    }
    setHeldForTyping(false);
    setReloading(true);
    // A short beat so the "Updating…" banner is visible and any in-flight tap settles.
    reloadTimerRef.current = window.setTimeout(() => {
      if (unmountedRef.current) {
        reloadTimerRef.current = null; // component torn down during the beat — never reload a dead mount
        return;
      }
      if (dataDownRef.current) {
        reloadTimerRef.current = null; // the database went down during the beat — the banner stays, no reload
        setReloading(false);
        return;
      }
      if (isRecordingActive()) {
        reloadTimerRef.current = null; // started recording during the beat — abort, wait for recording-ended
        setReloading(false);
        return;
      }
      if (hasUnsentTyping()) {
        reloadTimerRef.current = null; // started typing during the beat — abort; the next idle/revisit tries again
        setReloading(false);
        setHeldForTyping(true);
        return;
      }
      // Spend the once-per-commit budget ONLY on an ACTUAL reload (audit finding, HIGH). If we wrote it before the
      // beat and the beat then aborted for a recording, the budget would be gone and EVERY later trigger
      // (recording-ended, next idle, revisit) would see alreadyTried=true → the auto-update would be dead for this
      // commit, stranding the stale client on the manual banner. Writing it here — right before the reload — keeps
      // the loop guard intact (it still persists across the reload) while an aborted attempt costs nothing.
      markTriedCommit(storage, RELOAD_KEY, live);
      window.location.reload();
    }, 1500);
  }, []);

  // `autoReload` distinguishes the two update paths (founder 2026-08-13):
  //   PRIMARY   — on the initial view / active session: only DETECT staleness → show the Reload banner. Never
  //               yank a session the user is in the middle of.
  //   SECONDARY — on a REOPEN/REVISIT (the app was hidden, then made visible again — the exact iOS-PWA-resume
  //               moment): if they didn't hit Reload, apply the update automatically.
  const check = useCallback(
    async (autoReload: boolean, bypassThrottle = false) => {
      // No baked commit (local/off-Vercel) → nothing to compare against; stay silent.
      if (!BAKED) return;
      if (checkingRef.current) return;
      // Throttle background/focus churn to at most once per 30s — but a GENUINE reopen/revisit bypasses it, so the
      // secondary auto-update reliably fires on reopen even if the last check was <30s ago (otherwise a quick
      // background→return would be throttled and the update would silently not apply — the founder's exact goal).
      const now = Date.now();
      if (!shouldRunCheck(now, lastCheckRef.current, bypassThrottle)) return;
      lastCheckRef.current = now;
      checkingRef.current = true;
      try {
        const res = await fetch("/api/health", { cache: "no-store" });
        // A 503 still carries the build: during a database outage the fix's deploy must still be offered to open tabs, and
        // the outage notice already reads this body (review round 55).
        if (!res.ok && res.status !== 503) return;
        const d = await res.json();
        if (unmountedRef.current) return; // torn down during the fetch — don't setState on a dead mount
        dataDownRef.current = res.status === 503;
        setDataDown(res.status === 503);
        const live = String(d?.build?.commit ?? "").trim();
        if (live && live !== BAKED) {
          liveCommitRef.current = live;
          setStale(true); // banner (primary) — always
          if (autoReload) scheduleReload(); // secondary — only on a reopen/revisit
        }
      } catch {
        /* network hiccup — try again on the next revisit */
      } finally {
        checkingRef.current = false;
      }
    },
    [scheduleReload],
  );

  // Record what is typed on the page, so no automatic reload throws it away (unsentTyping).
  useEffect(() => trackTyping(), []);

  useEffect(() => {
    // Initial view → detect + banner only (no auto-reload of the current session).
    void check(false);
    // Foreground poll so a never-backgrounded client still DETECTS a new deploy (sets stale → banner + arms the
    // idle-update). Detect-only (autoReload=false) — the idle path does the actual reload when the tab goes idle,
    // so an ACTIVE foregrounded session is never yanked. Cheap env-read endpoint; background tabs throttle this.
    const pollId = window.setInterval(() => void check(false), FOREGROUND_POLL_MS);
    const wasHidden = { current: false };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        wasHidden.current = true;
        return;
      }
      // Became visible. A true REOPEN/REVISIT is visible-after-hidden — apply the secondary auto-update there,
      // bypassing the throttle so a quick return still checks fresh + updates.
      const revisited = wasHidden.current;
      wasHidden.current = false;
      void check(revisited, revisited);
    };
    // A recording that was holding a revisit-triggered update has ended → apply it now.
    const onRecordingEnded = () => scheduleReload();
    // A SAFE update checkpoint reached by a foregrounded surface (e.g. DoorLog returning to idle BETWEEN doors —
    // nothing recording). An actively-knocking mobile rep never idles 90s and never backgrounds the app, so a
    // deploy could sit unreceived for hours (founder 2026-08-22: the recording fixes weren't reaching the field).
    // On this signal, CHECK fresh (bypass the throttle) and auto-reload IF stale — the recording-guard +
    // once-per-commit loop-guard inside still apply, so a pitch is never interrupted.
    const onSafeToUpdate = () => void check(true, true);
    // visibilitychange fires on `document`; attach there (not `window`) — it's the load-bearing iOS-PWA-resume
    // revisit path and matches the rest of the codebase's usage (audit consistency finding).
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("elostate:recording-ended", onRecordingEnded);
    window.addEventListener("elostate:safe-to-update", onSafeToUpdate);
    return () => {
      unmountedRef.current = true;
      window.clearInterval(pollId);
      if (reloadTimerRef.current !== null) window.clearTimeout(reloadTimerRef.current); // don't reload after teardown (audit leak finding)
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("elostate:recording-ended", onRecordingEnded);
      window.removeEventListener("elostate:safe-to-update", onSafeToUpdate);
    };
  }, [check, scheduleReload]);

  // Idle auto-update (founder 2026-08-13, mobile-first team). The banner + revisit-auto-reload miss the agent who
  // keeps the app FOREGROUNDED and never taps — they'd stay stale indefinitely. So once stale, if the page sees NO
  // interaction for IDLE_AUTO_UPDATE_MS, apply the held update via the SAME guarded scheduleReload (recording-guard
  // + once-per-commit loop-guard still apply). Any tap/scroll/keypress re-arms the timer, so active work (typing,
  // reading-while-scrolling, running a tool) is NEVER interrupted — only a genuinely-parked stale tab reloads.
  useEffect(() => {
    if (!stale || dataDown) return; // during an outage nothing reloads by itself; the countdown starts when it ends
    let idleTimer: number | null = null;
    const arm = () => {
      if (idleTimer !== null) window.clearTimeout(idleTimer);
      idleTimer = window.setTimeout(() => {
        // Re-check recording at fire time; scheduleReload re-checks every other guard (stale/loop/already-reloaded).
        // Held by a recording or a listen: counted again rather than dropped (cross-exam round 67: a tab nobody touched
        // was then never updated after a hold given back quietly).
        if (!isRecordingActive()) scheduleReload();
        else arm();
      }, IDLE_AUTO_UPDATE_MS);
    };
    const events: (keyof WindowEventMap)[] = ["pointerdown", "keydown", "touchstart", "scroll", "wheel"];
    events.forEach((e) => window.addEventListener(e, arm, { passive: true }));
    // A hold given back quietly (an automatic stop, a Stop followed by a save) starts the countdown afresh.
    window.addEventListener(RECORDING_QUIET_END, arm);
    arm(); // start the idle countdown as soon as the banner goes up
    return () => {
      if (idleTimer !== null) window.clearTimeout(idleTimer);
      events.forEach((e) => window.removeEventListener(e, arm));
      window.removeEventListener(RECORDING_QUIET_END, arm);
    };
  }, [stale, dataDown, scheduleReload]);

  useEffect(() => {
    const el = bannerRef.current;
    if (!stale || !el) return;
    const root = document.documentElement;
    // Its bottom margin (the phone's safe area) is part of the room it takes (cross-exam round 60).
    const set = () => root.style.setProperty(UPDATE_BANNER_VAR, `${el.offsetHeight + (parseFloat(getComputedStyle(el).marginBottom) || 0)}px`);
    set();
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(set);
    ro?.observe(el);
    return () => {
      ro?.disconnect();
      root.style.removeProperty(UPDATE_BANNER_VAR);
    };
  }, [stale]);

  if (!stale) return null;

  return (
    <>
    {confirmDialog}
    <div
      ref={bannerRef}
      role="status"
      className="fixed inset-x-0 bottom-0 z-[80] flex items-center gap-3 justify-center px-4 py-2.5 bg-ember-400 text-[#09090B] text-xs font-semibold shadow-[0_-4px_20px_-6px_rgba(0,0,0,0.4)] mb-[env(safe-area-inset-bottom)]"
    >
      <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${reloading ? "animate-spin" : ""}`} aria-hidden />
      <span>
        {reloading
          ? "Updating to the latest version…"
          : heldForTyping
            ? "A new version of the app is ready. Something on this page may not be sent or saved yet, so it waits for that. Press Reload when you are ready."
            : "A new version of the app is available."}
      </span>
      {/* PRIMARY path — tap to update now. Also the ONLY path while a call is recording (the secondary auto-reload
          is held then) or if the once-per-commit loop guard stopped the auto-reload. */}
      <button
        type="button"
        onClick={async () => {
          // The AUTOMATIC paths are recording-guarded; this MANUAL tap was not (audit finding). A reflexive tap
          // mid-call would reload the page and DESTROY the in-progress recording — the exact capture-loss failure
          // the guards exist to prevent. Confirm during a live call so it can't happen accidentally; the mic keeps
          // recording while they decide, and the auto-update still applies the moment the call ends.
          if (
            isRecordingActive() &&
            !(await confirm({
              title: "A call is recording",
              description: "Updating now ends the call and loses the recording.",
              confirmLabel: "Update anyway",
            }))
          ) {
            return;
          }
          // The same for something typed and not sent: a reload throws it away.
          if (
            !isRecordingActive() &&
            hasUnsentTyping() &&
            !(await confirm({
              title: "Something here may not be sent or saved",
              description: "Updating now reloads the page, and anything here that is not sent or saved yet is lost: words you typed, or an AI answer that would have to be run again. Send, save or copy it first.",
              confirmLabel: "Update anyway",
            }))
          ) {
            return;
          }
          window.location.reload();
        }}
        // Comfortable mobile tap target (founder 2026-08-13: agents are mobile-first, and this banner is the
        // PRIMARY update path). min-h ~44px = the iOS/Android recommended touch size; touch-manipulation kills the
        // 300ms tap delay; active: gives tap feedback since there's no hover on touch.
        className="rounded-md bg-[#09090B] text-ember-300 px-4 py-2 min-h-[40px] text-[13px] font-bold shrink-0 hover:bg-black active:bg-black/80 transition-colors touch-manipulation"
      >
        Reload
      </button>
    </div>
    </>
  );
}
