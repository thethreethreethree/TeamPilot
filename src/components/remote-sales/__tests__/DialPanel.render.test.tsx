// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, act } from "@testing-library/react";

/**
 * Dial from EloState (D13), the Call panel: hidden unless the dialer is on; Call starts the call, signs the browser in,
 * rings it once ready, answers that ring, and when the call ends opens the call's page. A call that never connected is
 * ended rather than left active.
 */
const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
const rtc = vi.hoisted(() => ({
  handlers: {} as Record<string, (e: unknown) => void>,
  opts: null as unknown,
  connected: 0,
  disconnected: 0,
}));
vi.mock("@telnyx/webrtc", () => ({
  TelnyxRTC: class {
    remoteElement: unknown = null;
    constructor(o: unknown) {
      rtc.opts = o;
    }
    on(ev: string, cb: (e: unknown) => void) {
      rtc.handlers[ev] = cb;
      return this;
    }
    async connect() {
      rtc.connected++;
    }
    async disconnect() {
      rtc.disconnected++;
    }
  },
}));
import { DialPanel, resetDialerStatus } from "../DialPanel";

type Sent = { url: string; method: string; body: unknown };
let sent: Sent[] = [];
function stubFetch(enabled: boolean, ring: Response = new Response("{}")) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (u: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      sent.push({ url: String(u), method, body: init?.body ? JSON.parse(String(init.body)) : null });
      if (method === "GET") return new Response(JSON.stringify({ enabled }));
      if (String(u).endsWith("/ring")) return ring;
      if (String(u) === "/api/telephony/telnyx/call") return new Response(JSON.stringify({ sessionId: "s1", loginToken: "JWT", ticket: "T" }));
      return new Response("{}");
    }),
  );
}
beforeEach(() => {
  resetDialerStatus();
  sent = [];
  rtc.handlers = {};
  rtc.connected = 0;
  rtc.disconnected = 0;
  push.mockReset();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function startCall() {
  render(<DialPanel />);
  fireEvent.change(await screen.findByLabelText("Customer's number"), { target: { value: "+1 555 000 2222" } });
  fireEvent.click(screen.getByRole("button", { name: "Call" }));
  await waitFor(() => expect(rtc.connected).toBe(1));
}

describe("DialPanel", () => {
  it("shows nothing when the dialer is off for this company", async () => {
    stubFetch(false);
    const { container } = render(<DialPanel />);
    await waitFor(() => expect(sent.length).toBe(1));
    expect(container.textContent).toBe("");
  });

  it("a failed on or off check is said, with a way to check again, never shown as off", async () => {
    let fail = true;
    vi.stubGlobal("fetch", vi.fn(async () => (fail ? new Response("{}", { status: 500 }) : new Response(JSON.stringify({ enabled: true })))));
    render(<DialPanel />);
    expect((await screen.findByRole("alert")).textContent).toMatch(/Couldn.t check whether calling from EloState is on/);
    fail = false;
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    expect(await screen.findByLabelText("Customer's number")).toBeTruthy();
  });

  it("calls, rings once ready, answers its own ring, and opens the call's page when it ends", async () => {
    stubFetch(true);
    await startCall();
    expect(sent[1]).toMatchObject({ url: "/api/telephony/telnyx/call", method: "POST", body: { to: "+1 555 000 2222" } });
    expect(rtc.opts).toEqual({ login_token: "JWT" });
    act(() => rtc.handlers["telnyx.ready"]!({}));
    await waitFor(() => expect(sent.some((s) => s.url === "/api/telephony/telnyx/call/ring")).toBe(true));
    expect(sent.find((s) => s.url.endsWith("/ring"))!.body).toEqual({ ticket: "T" });
    const answer = vi.fn();
    const call = { id: "leg1", state: "ringing", answer, hangup: vi.fn() };
    act(() => rtc.handlers["telnyx.notification"]!({ type: "callUpdate", call }));
    expect(answer).toHaveBeenCalledWith({ audio: true, video: false });
    act(() => rtc.handlers["telnyx.notification"]!({ type: "callUpdate", call: { ...call, state: "active" } }));
    expect(await screen.findByText(/Connected\. Calling/)).toBeTruthy();
    act(() => rtc.handlers["telnyx.notification"]!({ type: "callUpdate", call: { ...call, state: "hangup" } }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/dashboard/remote-sales/calls/s1?dialed=1"));
    // It connected, so the webhook ends it when the recording lands; the panel does not.
    expect(sent.some((s) => s.method === "PATCH")).toBe(false);
    expect(rtc.disconnected).toBeGreaterThanOrEqual(1);
  });

  it("keeps a live call going through a passing connection error, and fails one that never connected", async () => {
    stubFetch(true);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await startCall();
    act(() => rtc.handlers["telnyx.ready"]!({}));
    const hangup = vi.fn();
    const call = { id: "leg1", state: "ringing", answer: vi.fn(), hangup };
    act(() => rtc.handlers["telnyx.notification"]!({ type: "callUpdate", call }));
    act(() => rtc.handlers["telnyx.notification"]!({ type: "callUpdate", call: { ...call, state: "active" } }));
    expect(await screen.findByText(/Connected\. Calling/)).toBeTruthy();
    act(() => rtc.handlers["telnyx.error"]!({}));
    expect(screen.getByText(/Connected\. Calling/)).toBeTruthy();
    expect(screen.queryByText(/Couldn't connect the call/)).toBeNull();
    expect(hangup).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it("says a connection error before the call connects", async () => {
    stubFetch(true);
    await startCall();
    act(() => rtc.handlers["telnyx.error"]!({}));
    expect(await screen.findByText(/Couldn't connect the call/)).toBeTruthy();
  });

  it("a ring the server refuses is said, and the unconnected call is ended, not left active", async () => {
    stubFetch(true, new Response(JSON.stringify({ error: "This call expired. Press Call again." }), { status: 400 }));
    await startCall();
    act(() => rtc.handlers["telnyx.ready"]!({}));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/expired/));
    expect(sent.find((s) => s.method === "PATCH")).toEqual({ url: "/api/coach/sales-session/s1", method: "PATCH", body: { status: "ended" } });
    expect(push).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Call" })).toBeTruthy();
  });

  it("hanging up before it connects ends the call and still opens its page", async () => {
    stubFetch(true);
    await startCall();
    fireEvent.click(await screen.findByRole("button", { name: "Hang up" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/dashboard/remote-sales/calls/s1"));
    expect(sent.filter((s) => s.method === "PATCH").length).toBe(1);
  });

  it("a second ready after a reconnect never rings again, and another leg's hang-up leaves the call alone", async () => {
    stubFetch(true);
    await startCall();
    act(() => rtc.handlers["telnyx.ready"]!({}));
    act(() => rtc.handlers["telnyx.ready"]!({}));
    await waitFor(() => expect(sent.filter((s) => s.url.endsWith("/ring")).length).toBe(1));
    const call = { id: "leg1", state: "ringing", answer: vi.fn(), hangup: vi.fn() };
    act(() => rtc.handlers["telnyx.notification"]!({ type: "callUpdate", call }));
    act(() => rtc.handlers["telnyx.notification"]!({ type: "callUpdate", call: { ...call, state: "active" } }));
    act(() => rtc.handlers["telnyx.notification"]!({ type: "callUpdate", call: { id: "leg2", state: "hangup", answer: vi.fn(), hangup: vi.fn() } }));
    expect(screen.getByText(/Connected\. Calling/)).toBeTruthy();
    expect(push).not.toHaveBeenCalled();
    await new Promise((r) => setTimeout(r, 20));
    expect(sent.filter((s) => s.url.endsWith("/ring")).length).toBe(1);
  });

  it("leaving the page while the call is starting ends that call and never signs in or navigates", async () => {
    let release: (r: Response) => void = () => undefined;
    vi.stubGlobal(
      "fetch",
      vi.fn((u: string, init?: RequestInit) => {
        const method = init?.method ?? "GET";
        sent.push({ url: String(u), method, body: init?.body ? JSON.parse(String(init.body)) : null });
        if (method === "GET") return Promise.resolve(new Response(JSON.stringify({ enabled: true })));
        if (String(u) === "/api/telephony/telnyx/call") return new Promise<Response>((r) => (release = r));
        return Promise.resolve(new Response("{}"));
      }),
    );
    const { unmount } = render(<DialPanel />);
    fireEvent.change(await screen.findByLabelText("Customer's number"), { target: { value: "+15550002222" } });
    fireEvent.click(screen.getByRole("button", { name: "Call" }));
    unmount();
    await act(async () => release(new Response(JSON.stringify({ sessionId: "s9", loginToken: "JWT", ticket: "T" }))));
    await waitFor(() => expect(sent.find((s) => s.method === "PATCH")).toEqual({ url: "/api/coach/sales-session/s9", method: "PATCH", body: { status: "ended" } }));
    expect(rtc.connected).toBe(0);
    expect(push).not.toHaveBeenCalled();
  });

  it("on an Engage step: asks once for many steps, adds the call to the deal, and stays to log it with a link", async () => {
    stubFetch(true);
    const ended = vi.fn();
    render(
      <>
        <DialPanel embedded={{ to: "+15550002222", label: "Pat", dealId: "d1" }} onEnded={ended} />
        <DialPanel embedded={{ to: "+15550003333", label: "Sam", dealId: "d2" }} />
      </>,
    );
    const buttons = await screen.findAllByRole("button", { name: "Call from EloState" });
    expect(buttons.length).toBe(2);
    expect(sent.filter((s) => s.method === "GET").length).toBe(1);
    fireEvent.click(buttons[0]!);
    await waitFor(() => expect(rtc.connected).toBe(1));
    expect(sent.find((s) => s.url === "/api/telephony/telnyx/call" && s.method === "POST")!.body).toEqual({ to: "+15550002222", clientLabel: "Pat" });
    expect(sent.find((s) => s.url === "/api/coach/remote/prospects/d1")).toEqual({ url: "/api/coach/remote/prospects/d1", method: "POST", body: { action: "link", sessionId: "s1" } });
    act(() => rtc.handlers["telnyx.ready"]!({}));
    const call = { id: "leg1", state: "ringing", answer: vi.fn(), hangup: vi.fn() };
    act(() => rtc.handlers["telnyx.notification"]!({ type: "callUpdate", call }));
    act(() => rtc.handlers["telnyx.notification"]!({ type: "callUpdate", call: { ...call, state: "active" } }));
    act(() => rtc.handlers["telnyx.notification"]!({ type: "callUpdate", call: { ...call, state: "hangup" } }));
    const link = await screen.findByRole("link", { name: "Call recorded: open it" });
    expect(link.getAttribute("href")).toBe("/dashboard/remote-sales/calls/s1?dialed=1");
    expect(push).not.toHaveBeenCalled();
    expect(ended).toHaveBeenCalledWith({ sessionId: "s1", connected: true });
  });

  it("on an Engage step: a call the deal refuses is said, and the call still goes on", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (u: string, init?: RequestInit) => {
        const method = init?.method ?? "GET";
        sent.push({ url: String(u), method, body: init?.body ? JSON.parse(String(init.body)) : null });
        if (method === "GET") return new Response(JSON.stringify({ enabled: true }));
        if (String(u).includes("/prospects/")) return new Response(JSON.stringify({ error: "Only a call this prospect's rep took can be linked to it." }), { status: 403 });
        if (String(u) === "/api/telephony/telnyx/call") return new Response(JSON.stringify({ sessionId: "s1", loginToken: "JWT", ticket: "T" }));
        return new Response("{}");
      }),
    );
    render(<DialPanel embedded={{ to: "+15550002222", label: "Pat", dealId: "d1" }} />);
    fireEvent.click(await screen.findByRole("button", { name: "Call from EloState" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/Only a call this prospect's rep took can be linked to it\. Link it from the deal\./);
    expect(rtc.connected).toBe(1);
  });
});
