// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, within, waitFor, act } from "@testing-library/react";
import { SessionCoachTools, DISSECT_STOPPED, SUMMARY_STOPPED, askStoppedLine } from "../SessionCoachTools";
import { claimStaleMs, LOST_MARGIN_MS } from "@/lib/http/lostAnswer";
import { SESSION_RUN_HOLDER_MAX_S } from "@/lib/coach/v5/sessionRunWindow";

/**
 * Review round 48. When the platform stops a paid run at its maxDuration it answers 504, and the function never reaches the
 * release of its run claim: the next press is refused as busy until that claim goes stale. The dissect and summarize
 * claims are cleared by the server's post-call window (SESSION_RUN_HOLDER_MAX_S), the ask-coach claim by the cross-call
 * Ask's (120 s). So after a 504 the paid button stays held, with a line that says the run stopped, until that claim's
 * stale window plus the margin has passed since the press: past the route's own minute, and past the route's own claim.
 */
const T0 = new Date("2026-12-26T10:00:00Z").getTime();
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(T0);
});
afterEach(() => {
  // Holds are kept in this tab's sessionStorage (review round 49): each test starts with none.
  window.sessionStorage.clear();
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
const ok = (body: unknown) => new Response(JSON.stringify(body));
const gateway = () => new Response("<html>504 Gateway Timeout</html>", { status: 504 });
const at = (ms: number) => vi.setSystemTime(T0 + ms);
/** The route's maxDuration (60 s) plus the margin, plus five seconds: a plain lost run would be freed by now. */
const PAST_ROUTE = 60_000 + LOST_MARGIN_MS + 5_000;
/** Past the route's own claim (claimStaleMs(60)) plus the margin: still inside a holder's window. */
const PAST_ROUTE_CLAIM = claimStaleMs(60) + LOST_MARGIN_MS + 5_000;
const posts = (f: ReturnType<typeof vi.fn>, part: string) =>
  f.mock.calls.filter((c) => String(c[0]).includes(part) && (c[1] as RequestInit | undefined)?.method === "POST").length;
const statusLine = async (text: string) => (await screen.findByText(text, { exact: false })).closest('[role="status"]') as HTMLElement;

describe("Dissect: a run the platform stopped", () => {
  it("stays held with the stopped line past the route's time and its own claim, and frees once the holder's claim is stale", async () => {
    const f = vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).includes("/dissect") && init?.method === "POST") return gateway();
      if (String(url).includes("/dissect")) return ok({ dissect: null });
      return ok({ available: true, chats: [] });
    });
    vi.stubGlobal("fetch", f);
    render(<SessionCoachTools sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Dissect" }));
    await screen.findByText(/Run a dissect once the conversation/);
    const run = () => {
      const all = screen.getAllByRole("button", { name: /^(Dissect|Re-run)$/ });
      return all[all.length - 1] as HTMLButtonElement;
    };
    fireEvent.click(run());
    const line = await statusLine(DISSECT_STOPPED);
    expect(screen.queryByText(/may still be running/)).toBeNull();
    expect(run().disabled).toBe(true);
    for (const t of [PAST_ROUTE, PAST_ROUTE_CLAIM, claimStaleMs(SESSION_RUN_HOLDER_MAX_S) + LOST_MARGIN_MS - 1]) {
      at(t);
      fireEvent.click(within(line).getByRole("button", { name: "Check again" }));
      await within(line).findByRole("button", { name: "Check again" });
      expect(line.textContent).toContain(`${DISSECT_STOPPED} It comes back`);
      expect(line.textContent).toContain("Nothing new yet.");
      expect(run().disabled).toBe(true);
    }
    at(claimStaleMs(SESSION_RUN_HOLDER_MAX_S) + LOST_MARGIN_MS);
    fireEvent.click(within(line).getByRole("button", { name: "Check again" }));
    expect(await screen.findByText(/no new dissect was saved/)).toBeTruthy();
    await waitFor(() => expect(run().disabled).toBe(false));
    expect(screen.queryByText(DISSECT_STOPPED, { exact: false })).toBeNull();
    expect(posts(f, "/dissect")).toBe(1);
  });
});

describe("Summarize: a run the platform stopped", () => {
  it("Re-summarize stays held with the stopped line until the holder's claim is stale", async () => {
    let posted = false;
    const f = vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).includes("/summarize") && init?.method === "POST") {
        posted = true;
        return gateway();
      }
      if (String(url).includes("/summarize")) return ok({ summary: "The first summary.", moments: [], pivot: null, intel: null });
      return ok({});
    });
    vi.stubGlobal("fetch", f);
    render(<SessionCoachTools sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Summarize" }));
    await screen.findByText(/The first summary\./);
    const again = () => screen.getByRole("button", { name: "Re-summarize" }) as HTMLButtonElement;
    fireEvent.click(again());
    const line = await statusLine(SUMMARY_STOPPED);
    expect(posted).toBe(true);
    expect(again().disabled).toBe(true);
    for (const t of [PAST_ROUTE, PAST_ROUTE_CLAIM]) {
      at(t);
      fireEvent.click(within(line).getByRole("button", { name: "Check again" }));
      await within(line).findByRole("button", { name: "Check again" });
      expect(line.textContent).toContain(`${SUMMARY_STOPPED} It comes back`);
      expect(line.textContent).toContain("Nothing new yet.");
      expect(again().disabled).toBe(true);
    }
    at(claimStaleMs(SESSION_RUN_HOLDER_MAX_S) + LOST_MARGIN_MS);
    fireEvent.click(within(line).getByRole("button", { name: "Check again" }));
    expect(await screen.findByText(/no new summary was saved/)).toBeTruthy();
    await waitFor(() => expect(again().disabled).toBe(false));
    expect(posts(f, "/summarize")).toBe(1);
  });
});

describe("Ask coach: a question whose run the platform stopped", () => {
  it("the question stays held with the stopped line until the cross-call Ask's claim is stale", async () => {
    const Q = "Why did they stall on price?";
    const f = vi.fn(async (url: string) => {
      if (String(url).includes("/ask-coach")) return gateway();
      if (String(url).includes("/api/coach/remote/ask")) return ok({ available: true, chats: [] });
      return ok({});
    });
    vi.stubGlobal("fetch", f);
    render(<SessionCoachTools sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Ask coach" }));
    await waitFor(() => expect(f.mock.calls.some((c) => String(c[0]).includes("/api/coach/remote/ask"))).toBe(true));
    await act(async () => {});
    const box = screen.getByRole("textbox") as HTMLTextAreaElement;
    const ask = () => screen.getByRole("button", { name: "Ask" }) as HTMLButtonElement;
    fireEvent.change(box, { target: { value: Q } });
    fireEvent.click(ask());
    const line = await statusLine(askStoppedLine(Q));
    expect(ask().disabled).toBe(true);
    for (const t of [PAST_ROUTE, PAST_ROUTE_CLAIM, claimStaleMs(120) + LOST_MARGIN_MS - 1]) {
      at(t);
      fireEvent.click(within(line).getByRole("button", { name: "Check again" }));
      await within(line).findByRole("button", { name: "Check again" });
      expect(line.textContent).toContain(`${askStoppedLine(Q)} It comes back`);
      expect(line.textContent).toContain("Nothing new yet.");
      expect(ask().disabled).toBe(true);
    }
    at(claimStaleMs(120) + LOST_MARGIN_MS);
    fireEvent.click(within(line).getByRole("button", { name: "Check again" }));
    expect(await screen.findByText(/nothing was saved\. Your question is still in the box/)).toBeTruthy();
    await waitFor(() => expect(ask().disabled).toBe(false));
    expect(posts(f, "/ask-coach")).toBe(1);
  });
});

// Review round 49: a stopped run is kept in this tab per call, so a reload inside its window keeps the button off, says
// when it comes back, and pays for nothing more. The summary is never written again on opening while it is held.
describe("A stopped run is still held after a reload (review round 49)", () => {
  it("Dissect (held for the server's 300 s post-call run)", async () => {
    const f = vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).includes("/dissect") && init?.method === "POST") return gateway();
      if (String(url).includes("/dissect")) return ok({ dissect: null });
      return ok({ available: true, chats: [] });
    });
    vi.stubGlobal("fetch", f);
    const open = async () => {
      render(<SessionCoachTools sessionId="s1" />);
      fireEvent.click(screen.getByRole("button", { name: "Dissect" }));
    };
    const run = () => {
      const all = screen.getAllByRole("button", { name: /^(Dissect|Re-run)$/ });
      return all[all.length - 1] as HTMLButtonElement;
    };
    await open();
    await screen.findByText(/Run a dissect once the conversation/);
    fireEvent.click(run());
    await statusLine(DISSECT_STOPPED);
    cleanup();
    at(PAST_ROUTE_CLAIM);
    await open();
    const line = await statusLine(DISSECT_STOPPED);
    expect(line.textContent).toContain("It comes back");
    expect(run().disabled).toBe(true);
    expect(posts(f, "/dissect")).toBe(1);
  });

  it("Summarize: held again, and not summarized on opening", async () => {
    const f = vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).includes("/summarize") && init?.method === "POST") return gateway();
      if (String(url).includes("/summarize")) return ok({ summary: "The first summary.", moments: [], pivot: null, intel: null });
      return ok({});
    });
    vi.stubGlobal("fetch", f);
    const open = async () => {
      render(<SessionCoachTools sessionId="s1" />);
      fireEvent.click(screen.getByRole("button", { name: "Summarize" }));
      await screen.findByText(/The first summary\./);
    };
    await open();
    fireEvent.click(screen.getByRole("button", { name: "Re-summarize" }));
    await statusLine(SUMMARY_STOPPED);
    cleanup();
    at(PAST_ROUTE);
    await open();
    const line = await statusLine(SUMMARY_STOPPED);
    expect(line.textContent).toContain("It comes back");
    expect((screen.getByRole("button", { name: "Re-summarize" }) as HTMLButtonElement).disabled).toBe(true);
    expect(posts(f, "/summarize")).toBe(1);
  });

  it("Ask coach: asking the kept question again reads the saved chats and does not pay", async () => {
    const Q = "Why did they stall on price?";
    const f = vi.fn(async (url: string) => {
      if (String(url).includes("/ask-coach")) return gateway();
      if (String(url).includes("/api/coach/remote/ask")) return ok({ available: true, chats: [] });
      return ok({});
    });
    vi.stubGlobal("fetch", f);
    const askOnce = async () => {
      render(<SessionCoachTools sessionId="s1" />);
      fireEvent.click(screen.getByRole("button", { name: "Ask coach" }));
      await waitFor(() => expect(f.mock.calls.some((c) => String(c[0]).includes("/api/coach/remote/ask"))).toBe(true));
      await act(async () => {});
      fireEvent.change(screen.getByRole("textbox"), { target: { value: Q } });
      fireEvent.click(screen.getByRole("button", { name: "Ask" }));
      return statusLine(askStoppedLine(Q));
    };
    await askOnce();
    cleanup();
    at(PAST_ROUTE);
    const line = await askOnce();
    expect(line.textContent).toContain("It comes back");
    expect((screen.getByRole("button", { name: "Ask" }) as HTMLButtonElement).disabled).toBe(true);
    expect(posts(f, "/ask-coach")).toBe(1);
  });
});
