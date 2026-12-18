"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Phone, PhoneOff } from "lucide-react";
import { DeckButton } from "@/components/sales-coach/ui/deck";
import { errorText } from "@/lib/http/errorText";
import { fetchJson, sendJson } from "@/lib/http/fetchJson";

/**
 * Dial from EloState (D13, founder picker 2026-12-18; docs/dialer/TELNYX-DIALER-PLAN.md, build step 3).
 *
 * The rep types the customer's number and presses Call. The server opens the phone call record and a one-call Telnyx
 * login; this panel signs the browser in, asks the server to ring it, answers that ring itself, and Telnyx then connects
 * the customer. Both sides are recorded on their own channel, and the recording lands on the call by itself, so when the
 * call ends the rep goes straight to the call's page to read it, as after any other call.
 *
 * Shows nothing unless the dialer is switched on for the rep's company (GET /api/telephony/telnyx/call), so a company
 * without it sees no button that would fail.
 */
type Phase = "idle" | "starting" | "connecting" | "live" | "ending";
type Rtc = {
  on: (event: string, cb: (e: unknown) => void) => unknown;
  connect: () => Promise<void>;
  disconnect: () => Promise<void>;
  remoteElement: unknown;
};
type RtcCall = { state: string; direction?: string; answer: (p?: Record<string, unknown>) => unknown; hangup: () => unknown };

/** How long the browser waits for its own ring after signing in before it gives up and says so. */
const RING_WAIT_MS = 40_000;

async function postJson(url: string, body: unknown): Promise<Record<string, unknown>> {
  const res = await sendJson(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const j = res.j as Record<string, unknown>;
  if (!res.ok) throw new Error(typeof j.error === "string" ? j.error : `HTTP ${res.status}`);
  return j;
}

export function DialPanel() {
  const router = useRouter();
  // "failed" is said, never shown as off: a rep whose company has the dialer must not lose the button to a blip.
  const [enabled, setEnabled] = useState<boolean | "failed">(false);
  const [checks, setChecks] = useState(0);
  const [to, setTo] = useState("");
  const [label, setLabel] = useState("");
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const rtcRef = useRef<Rtc | null>(null);
  const callRef = useRef<RtcCall | null>(null);
  const sessionRef = useRef<string | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const doneRef = useRef(false);
  const connectedRef = useRef(false);

  useEffect(() => {
    let live = true;
    fetchJson<{ enabled?: boolean }>("/api/telephony/telnyx/call")
      .then((j) => live && setEnabled(j.enabled === true))
      .catch(() => live && setEnabled("failed"));
    return () => {
      live = false;
    };
  }, [checks]);

  // Leaving the page mid-call hangs up and signs out, rather than leaving a live line behind.
  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      void Promise.resolve(callRef.current?.hangup()).catch(() => undefined);
      void rtcRef.current?.disconnect().catch(() => undefined);
    },
    [],
  );

  /**
   * A call that never connected has no recording coming, so nothing else would end it: it ends here instead of sitting
   * "active". A call that did connect is ended by the webhook when its recording is saved.
   */
  const endUnconnected = () => {
    const id = sessionRef.current;
    if (!id || connectedRef.current) return;
    void sendJson(`/api/coach/sales-session/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ status: "ended" }),
    });
  };

  const teardown = () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
    const rtc = rtcRef.current;
    rtcRef.current = null;
    callRef.current = null;
    void rtc?.disconnect().catch(() => undefined);
  };

  /** The call is over: open its page, where the recording and the review arrive. Once only. */
  const finish = () => {
    if (doneRef.current) return;
    doneRef.current = true;
    teardown();
    endUnconnected();
    const id = sessionRef.current;
    setPhase("idle");
    // A call that connected has its recording on the way; the page waits for it rather than offering an upload.
    if (id) router.push(`/dashboard/remote-sales/calls/${id}${connectedRef.current ? "?dialed=1" : ""}`);
  };

  const fail = (message: string) => {
    if (doneRef.current) return;
    doneRef.current = true;
    teardown();
    endUnconnected();
    setPhase("idle");
    setError(message);
  };

  const call = async () => {
    setError(null);
    doneRef.current = false;
    connectedRef.current = false;
    sessionRef.current = null;
    setPhase("starting");
    try {
      const started = await postJson("/api/telephony/telnyx/call", { to, clientLabel: label.trim() || undefined });
      sessionRef.current = String(started.sessionId);
      const ticket = String(started.ticket);
      const { TelnyxRTC } = await import("@telnyx/webrtc");
      const rtc = new TelnyxRTC({ login_token: String(started.loginToken) }) as unknown as Rtc;
      rtcRef.current = rtc;
      if (audioRef.current) rtc.remoteElement = audioRef.current;
      setPhase("connecting");
      rtc.on("telnyx.ready", () => {
        void postJson("/api/telephony/telnyx/call/ring", { ticket }).catch((e) => fail(errorText(e, "The call couldn't ring.")));
        timerRef.current = setTimeout(() => fail("The call didn't reach this browser. Press Call again."), RING_WAIT_MS);
      });
      rtc.on("telnyx.error", () => fail("Couldn't connect the call. Check your connection and press Call again."));
      rtc.on("telnyx.notification", (n) => {
        const note = n as { type?: string; call?: RtcCall };
        const c = note.call;
        if (note.type !== "callUpdate" || !c) return;
        if (c.state === "ringing" && !callRef.current) {
          // The ring is this rep's own browser, asked for a moment ago: answer it, and Telnyx connects the customer.
          callRef.current = c;
          if (timerRef.current) clearTimeout(timerRef.current);
          timerRef.current = null;
          try {
            void Promise.resolve(c.answer({ audio: true, video: false })).catch(() => fail("Allow the microphone, then press Call again."));
          } catch {
            fail("Allow the microphone, then press Call again.");
          }
        } else if (c.state === "active") {
          connectedRef.current = true;
          setPhase("live");
        } else if (c.state === "hangup" || c.state === "destroy") {
          finish();
        }
      });
      await rtc.connect();
    } catch (e) {
      fail(errorText(e, "Couldn't start the call. Try again."));
    }
  };

  const hangUp = () => {
    setPhase("ending");
    const c = callRef.current;
    if (!c) return finish();
    void Promise.resolve(c.hangup()).catch(() => undefined).finally(finish);
  };

  if (enabled === "failed") {
    return (
      <p role="alert" className="mb-4 text-[11px] text-amber-300">
        Couldn&apos;t check whether calling from EloState is on.{" "}
        <button type="button" className="underline" onClick={() => setChecks((n) => n + 1)}>
          Check again
        </button>
      </p>
    );
  }
  if (!enabled) return null;
  const busy = phase !== "idle";

  return (
    <section aria-label="Call from EloState" className="mb-4 rounded-xl border border-default bg-surface p-3">
      <h3 className="mb-1 text-sm font-semibold text-primary">Call from EloState</h3>
      <p className="mb-2.5 text-xs text-secondary">
        Calls the customer from here. Each side is recorded on its own channel, and the call is transcribed and scored when
        it ends.
      </p>
      <audio ref={audioRef} autoPlay aria-hidden className="hidden" />
      {phase === "idle" && (
        <>
          <input
            aria-label="Customer's number"
            type="tel"
            inputMode="tel"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            placeholder="Number with country code, like +1 555 123 4567"
            className="mb-2 w-full rounded-xl border border-default bg-surface px-3 py-2.5 text-xs text-primary placeholder:text-muted focus:border-ember-400/50 focus:outline-none"
          />
          <input
            aria-label="Client / campaign"
            type="text"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="Client / campaign (optional)"
            className="mb-2.5 w-full rounded-xl border border-default bg-surface px-3 py-2.5 text-xs text-primary placeholder:text-muted focus:border-ember-400/50 focus:outline-none"
          />
          <DeckButton onClick={() => void call()} disabled={!to.trim()} icon={<Phone className="h-4 w-4" aria-hidden />} className="w-full">
            Call
          </DeckButton>
        </>
      )}
      {busy && (
        <div className="space-y-2">
          <p role="status" className="text-xs text-primary">
            {phase === "starting" && "Starting the call…"}
            {phase === "connecting" && "Connecting… your browser rings first, then the customer's phone."}
            {phase === "live" && `On the call with ${label.trim() || to}.`}
            {phase === "ending" && "Hanging up…"}
          </p>
          {phase !== "ending" && phase !== "starting" && (
            <DeckButton onClick={hangUp} icon={<PhoneOff className="h-4 w-4" aria-hidden />} className="w-full">
              Hang up
            </DeckButton>
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="mt-2 text-[11px] text-amber-300">
          {error}
        </p>
      )}
    </section>
  );
}
