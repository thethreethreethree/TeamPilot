"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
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
type RtcCall = { id: string; state: string; direction?: string; answer: (p?: Record<string, unknown>) => unknown; hangup: () => unknown };

/** How long the browser waits for its own ring after signing in before it gives up and says so. */
const RING_WAIT_MS = 40_000;

async function postJson(url: string, body: unknown): Promise<Record<string, unknown>> {
  const res = await sendJson(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const j = res.j as Record<string, unknown>;
  if (!res.ok) throw new Error(typeof j.error === "string" ? j.error : `HTTP ${res.status}`);
  return j;
}

/**
 * Whether the dialer is on, asked once per page load: an Engage list shows a Call button on every call step, and each
 * must not ask the server again. A failed answer is not kept, so Check again really asks again.
 */
let statusOnce: Promise<boolean> | null = null;
function dialerStatus(): Promise<boolean> {
  statusOnce ??= fetchJson<{ enabled?: boolean }>("/api/telephony/telnyx/call").then(
    (j) => j.enabled === true,
    (e) => {
      statusOnce = null;
      throw e;
    },
  );
  return statusOnce;
}
/** Tests only: forget the page's answer. */
export function resetDialerStatus() {
  statusOnce = null;
}

type Props = {
  /**
   * Embedded in a workflow (an Engage call step, a contact page): the number and label come from the contact, the button
   * is small, a call that starts is added to the deal when one is given, and when it ends the rep stays where they are to log it, with a link to the
   * call. Without it, the Calls page form, which opens the call's page when it ends.
   */
  embedded?: { to: string; label: string; dealId?: string | null };
  /** Embedded only: told when a call ends, so the step can offer logging it. */
  onEnded?: (r: { sessionId: string; connected: boolean }) => void;
};

export function DialPanel({ embedded, onEnded }: Props = {}) {
  const router = useRouter();
  // "failed" is said, never shown as off: a rep whose company has the dialer must not lose the button to a blip.
  const [enabled, setEnabled] = useState<boolean | "failed">(false);
  const [checks, setChecks] = useState(0);
  const [to, setTo] = useState(embedded?.to ?? "");
  const [label, setLabel] = useState(embedded?.label ?? "");
  /** Embedded: the call just finished, to link to; and a note if it couldn't be added to the deal. */
  const [ended, setEnded] = useState<{ sessionId: string; connected: boolean } | null>(null);
  const [linkNote, setLinkNote] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const rtcRef = useRef<Rtc | null>(null);
  const callRef = useRef<RtcCall | null>(null);
  const sessionRef = useRef<string | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const connectedRef = useRef(false);
  /**
   * Which press of Call is current. Every handler and every step after an await checks it, so events from a client that
   * was torn down, or a press that was abandoned (the page left mid-start), can never act on the current call.
   * Leaving the page bumps it too.
   */
  const genRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    let live = true;
    dialerStatus()
      .then((on) => live && setEnabled(on))
      .catch(() => live && setEnabled("failed"));
    return () => {
      live = false;
    };
  }, [checks]);

  /**
   * A call that never connected has no recording coming, so nothing else would end it: it ends here instead of sitting
   * "active". A call that did connect is ended by the webhook when its recording is saved. If this fails, the stale-call
   * job ends it later; the rep is already told why the call stopped.
   */
  const endUnconnected = (id: string | null, connected: boolean) => {
    if (!id || connected) return;
    void sendJson(`/api/coach/sales-session/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ status: "ended" }),
    }).then((r) => {
      if (!r.ok) console.error(`[DialPanel] couldn't end unconnected call ${id}: ${r.status}`);
    });
  };

  /** Stops the current press: no timer, no client, no call, and its events are ignored from here on. */
  const stop = () => {
    genRef.current++;
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
    const rtc = rtcRef.current;
    const c = callRef.current;
    rtcRef.current = null;
    callRef.current = null;
    void Promise.resolve(c?.hangup()).catch(() => undefined);
    void rtc?.disconnect().catch(() => undefined);
    const id = sessionRef.current;
    const connected = connectedRef.current;
    return { id, connected };
  };

  // Leaving the page mid-call hangs up and signs out, rather than leaving a live line behind; a press still starting
  // sees the bumped generation after its next await and ends itself.
  useEffect(() => {
    // Set here too, not only in the ref's initial value: React's strict mode mounts, unmounts and mounts again in
    // development, and a ref left false after that first cleanup ended every press it started (review 2026-12-20).
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      const { id, connected } = stop();
      endUnconnected(id, connected);
    };
  }, []);

  /** The call is over: open its page, where the recording and the review arrive. */
  const finish = () => {
    const { id, connected } = stop();
    endUnconnected(id, connected);
    if (!mountedRef.current) return;
    setPhase("idle");
    if (embedded) {
      // The rep is mid-workflow (logging the step): stay, and link to the call instead of leaving.
      if (id) {
        setEnded({ sessionId: id, connected });
        onEnded?.({ sessionId: id, connected });
      }
      return;
    }
    // A call that connected has its recording on the way; the page waits for it rather than offering an upload.
    if (id) router.push(`/dashboard/remote-sales/calls/${id}${connected ? "?dialed=1" : ""}`);
  };

  const fail = (message: string) => {
    const { id, connected } = stop();
    endUnconnected(id, connected);
    if (!mountedRef.current) return;
    setPhase("idle");
    setError(message);
  };

  const call = async () => {
    const gen = ++genRef.current;
    const current = () => genRef.current === gen && mountedRef.current;
    setError(null);
    setEnded(null);
    setLinkNote(null);
    connectedRef.current = false;
    sessionRef.current = null;
    setPhase("starting");
    try {
      const started = await postJson("/api/telephony/telnyx/call", { to, clientLabel: label.trim() || undefined });
      const id = String(started.sessionId);
      // Abandoned while the call was being made (the page was left): end the call that was just opened, and stop.
      if (!current()) return endUnconnected(id, false);
      sessionRef.current = id;
      // Embedded: the call joins the deal now, so it shows there and the deal's call agents run once it is transcribed.
      // The link route's own rules decide (only the deal's rep); a refusal is said, and the call goes on.
      if (embedded?.dealId) {
        void sendJson(`/api/coach/remote/prospects/${embedded.dealId}`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action: "link", sessionId: id }),
        }).then((r) => {
          if (!r.ok && genRef.current === gen && mountedRef.current) {
            setLinkNote(`${typeof r.j?.error === "string" ? r.j.error : "Couldn't add the call to the deal."} Link it from the deal.`);
          }
        });
      }
      const ticket = String(started.ticket);
      const { TelnyxRTC } = await import("@telnyx/webrtc");
      if (!current()) return endUnconnected(id, false);
      const rtc = new TelnyxRTC({ login_token: String(started.loginToken) }) as unknown as Rtc;
      rtcRef.current = rtc;
      if (audioRef.current) rtc.remoteElement = audioRef.current;
      setPhase("connecting");
      let rang = false;
      rtc.on("telnyx.ready", () => {
        // Ready fires again after a reconnect: ring once per press, never a second leg.
        if (genRef.current !== gen || rang) return;
        rang = true;
        void postJson("/api/telephony/telnyx/call/ring", { ticket }).catch((e) => {
          if (genRef.current === gen) fail(errorText(e, "The call couldn't ring."));
        });
        timerRef.current = setTimeout(() => {
          if (genRef.current === gen && !callRef.current) fail("The call didn't reach this browser. Press Call again.");
        }, RING_WAIT_MS);
      });
      rtc.on("telnyx.error", () => {
        if (genRef.current !== gen) return;
        // A live call is ended by its own hangup event, never by a passing socket error, which would cut the customer
        // off mid-sentence (review 2026-12-20).
        if (connectedRef.current) {
          console.warn("[DialPanel] connection error during a live call; the call goes on until it hangs up");
          return;
        }
        fail("Couldn't connect the call. Check your connection and press Call again.");
      });
      rtc.on("telnyx.notification", (n) => {
        if (genRef.current !== gen) return;
        const note = n as { type?: string; call?: RtcCall };
        const c = note.call;
        if (note.type !== "callUpdate" || !c) return;
        if (c.state === "ringing" && !callRef.current) {
          // The ring is this rep's own browser, asked for a moment ago: answer it, and Telnyx connects the customer.
          callRef.current = c;
          if (timerRef.current) clearTimeout(timerRef.current);
          timerRef.current = null;
          try {
            void Promise.resolve(c.answer({ audio: true, video: false })).catch(() => {
              if (genRef.current === gen) fail("Allow the microphone, then press Call again.");
            });
          } catch {
            fail("Allow the microphone, then press Call again.");
          }
          return;
        }
        // Only the call this press answered moves the panel; any other leg is ignored.
        if (!callRef.current || c.id !== callRef.current.id) return;
        if (c.state === "active") {
          connectedRef.current = true;
          setPhase("live");
        } else if (c.state === "hangup" || c.state === "destroy") {
          finish();
        }
      });
      await rtc.connect();
    } catch (e) {
      if (genRef.current === gen) fail(errorText(e, "Couldn't start the call. Try again."));
    }
  };

  const hangUp = () => {
    setPhase("ending");
    finish();
  };

  if (enabled === "failed") {
    return (
      <p role="alert" className={`${embedded ? "w-full" : "mb-4"} text-[11px] text-amber-300`}>
        Couldn&apos;t check whether calling from EloState is on.{" "}
        <button type="button" className="underline" onClick={() => setChecks((n) => n + 1)}>
          Check again
        </button>
      </p>
    );
  }
  if (!enabled) return null;
  const busy = phase !== "idle";
  const status = (
    <p role="status" className="text-xs text-primary">
      {phase === "starting" && "Starting the call…"}
      {phase === "connecting" && "Connecting… your browser rings first, then the customer's phone."}
      {/* "active" is the rep's own leg; the customer is dialed after it, and the browser is not told when they pick up. */}
      {phase === "live" && `Connected. Calling ${label.trim() || to} now; you'll hear them when they answer.`}
      {phase === "ending" && "Hanging up…"}
    </p>
  );

  if (embedded) {
    return (
      <span className="inline-flex w-full flex-wrap items-center gap-2">
        <audio ref={audioRef} autoPlay aria-hidden className="hidden" />
        {phase === "idle" ? (
          <button type="button" onClick={() => void call()} className="inline-flex items-center gap-1 rounded-lg bg-brand px-2 py-1 font-semibold text-black">
            <Phone className="h-3.5 w-3.5" aria-hidden /> Call from EloState
          </button>
        ) : (
          <>
            {status}
            {phase !== "ending" && phase !== "starting" && (
              <button type="button" onClick={hangUp} className="inline-flex items-center gap-1 rounded-lg border border-default px-2 py-1 text-primary">
                <PhoneOff className="h-3.5 w-3.5" aria-hidden /> Hang up
              </button>
            )}
          </>
        )}
        {ended && phase === "idle" && (
          <Link href={`/dashboard/remote-sales/calls/${ended.sessionId}${ended.connected ? "?dialed=1" : ""}`} className="text-[11px] text-brand underline underline-offset-2">
            {ended.connected ? "Call recorded: open it" : "Open the call"}
          </Link>
        )}
        {linkNote && <span role="alert" className="w-full text-[11px] text-amber-700 dark:text-amber-300">{linkNote}</span>}
        {error && <span role="alert" className="w-full text-[11px] text-amber-700 dark:text-amber-300">{error}</span>}
      </span>
    );
  }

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
          {status}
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
