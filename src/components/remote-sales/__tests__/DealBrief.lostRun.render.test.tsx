// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { AccountBrief, BRIEF_PANEL_FREED, BRIEF_PANEL_RUNNING, BRIEF_PANEL_STOPPED, BRIEF_PANEL_UNREAD, DealBrief } from "../DealBrief";

/**
 * (sweep 2026-12-26) a deal or account brief is a paid AI run that is saved once per basis. When its answer was lost the
 * panel said "Couldn't write the brief." and offered Write again, so a press while the first was still being written
 * paid twice. Now the saved brief is read back first, and Write is held until it shows or the route's time is up.
 */
const PRESS = Date.parse("2026-12-26T12:00:00Z");
const cite = { sessionId: "s1", seq: 1, atMs: 1000 };
const BRIEF = { standing: "Wants March.", happened: [{ text: "Set a March deadline.", cites: [cite] }], risks: [], next: [] };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
afterEach(() => {
  // Holds are kept in this tab's sessionStorage (review round 49): each test starts with none.
  window.sessionStorage.clear();
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

type Answer = () => Response | Promise<Response>;
function serve(opts: { posts: Answer[]; reads: Answer[] }) {
  const state = { posts: 0, reads: 0 };
  let loaded = false;
  vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
    if (init?.method === "POST") return opts.posts[Math.min(state.posts++, opts.posts.length - 1)]!();
    if (!loaded) {
      loaded = true;
      return json({ available: true, brief: null });
    }
    return opts.reads[Math.min(state.reads++, opts.reads.length - 1)]!();
  }));
  return state;
}
const dropped: Answer = async () => {
  throw new TypeError("Failed to fetch");
};
const writeButton = () => screen.getByRole("button", { name: /Write (a brief|the brief again anyway)/ }) as HTMLButtonElement;

describe("a deal brief whose answer was lost", () => {
  it("is held behind a read-only Check again while the brief may still be written", async () => {
    let now = PRESS;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    const st = serve({ posts: [dropped], reads: [() => json({ available: true, brief: null })] });
    render(<DealBrief dealId="d1" addTodo={async () => null} />);
    fireEvent.click(await screen.findByRole("button", { name: /Write a brief/ }));
    const line = await screen.findByText(BRIEF_PANEL_RUNNING);
    expect(line.closest("[role=status]")).toBeTruthy();
    expect(writeButton().disabled).toBe(true);
    now += 30_000;
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    expect(await screen.findByText(/Nothing new yet\./)).toBeTruthy();
    expect(writeButton().disabled).toBe(true);
    expect(st.posts).toBe(1);
    expect(screen.queryByText("Couldn't write the brief.")).toBeNull();
  });

  it("a brief saved since the press is shown, and nothing is offered again", async () => {
    vi.spyOn(Date, "now").mockImplementation(() => PRESS);
    serve({ posts: [() => new Response("<html>bad gateway</html>", { status: 502 })], reads: [() => json({ available: true, brief: BRIEF, createdAt: "2026-12-26T12:00:40Z", stale: false })] });
    render(<DealBrief dealId="d1" addTodo={async () => null} />);
    fireEvent.click(await screen.findByRole("button", { name: /Write a brief/ }));
    expect(await screen.findByText("Set a March deadline.")).toBeTruthy();
    expect(screen.queryByText(BRIEF_PANEL_RUNNING)).toBeNull();
    expect(screen.queryByText(BRIEF_PANEL_FREED)).toBeNull();
    expect(screen.queryByRole("button", { name: /Write/ })).toBeNull();
  });

  it("past the route's time with a clean read and no brief, Write the brief again anyway sends once more", async () => {
    let now = PRESS;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    const st = serve({ posts: [dropped, () => json({ brief: BRIEF, createdAt: "2026-12-26T12:03:00Z" })], reads: [() => json({ available: true, brief: null })] });
    render(<DealBrief dealId="d1" addTodo={async () => null} />);
    fireEvent.click(await screen.findByRole("button", { name: /Write a brief/ }));
    expect(await screen.findByText(BRIEF_PANEL_RUNNING)).toBeTruthy();
    now += 105_001;
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    expect((await screen.findByText(BRIEF_PANEL_FREED)).closest("[role=status]")).toBeTruthy();
    const again = screen.getByRole("button", { name: "Write the brief again anyway" }) as HTMLButtonElement;
    expect(again.disabled).toBe(false);
    fireEvent.click(again);
    expect(await screen.findByText("Set a March deadline.")).toBeTruthy();
    expect(st.posts).toBe(2);
  });

  it("a read that fails holds Write behind Try again, which only reads; a second failure says it still did not load", async () => {
    vi.spyOn(Date, "now").mockImplementation(() => PRESS + 200_000);
    const st = serve({ posts: [dropped], reads: [() => json({}, 500)] });
    render(<DealBrief dealId="d1" addTodo={async () => null} />);
    fireEvent.click(await screen.findByRole("button", { name: /Write a brief/ }));
    const line = (await screen.findByText(BRIEF_PANEL_UNREAD)).closest("[role=alert]") as HTMLElement;
    expect(line).toBeTruthy();
    expect(writeButton().disabled).toBe(true);
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/It still did not load\./)).toBeTruthy();
    expect(writeButton().disabled).toBe(true);
    await waitFor(() => expect(st.reads).toBe(2));
    expect(st.posts).toBe(1);
  });

  it("an account brief another press is writing says the route's sentence and holds Write", async () => {
    vi.spyOn(Date, "now").mockImplementation(() => PRESS);
    const st = serve({ posts: [() => json({ error: "This is still being worked on. Check again in a minute.", building: true }, 409)], reads: [() => json({ available: true, brief: null })] });
    render(<AccountBrief accountId="a1" />);
    fireEvent.click(await screen.findByRole("button", { name: /Write a brief/ }));
    const line = await screen.findByText("This is still being worked on. Check again in a minute.");
    expect(line.closest("[role=status]")).toBeTruthy();
    expect(writeButton().disabled).toBe(true);
    expect(st.posts).toBe(1);
  });
});

// Review round 48: a 504 says the platform stopped the run before it let go of its claim, so the button stays held,
// saying it stopped, until the claim has gone stale (maxDuration + 60 s + 15 s from the press), not just the route's time.
describe("a deal brief that the platform stopped (504)", () => {
  it("says it stopped and stays held past the route's time, until the server has let go of the run", async () => {
    let now = PRESS;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    const st = serve({ posts: [() => new Response("", { status: 504 }), () => json({ brief: BRIEF, createdAt: "2026-12-26T12:03:00Z" })], reads: [() => json({ available: true, brief: null })] });
    render(<DealBrief dealId="d1" addTodo={async () => null} />);
    fireEvent.click(await screen.findByRole("button", { name: /Write a brief/ }));
    expect((await screen.findByText(BRIEF_PANEL_STOPPED, { exact: false })).closest("[role=status]")).toBeTruthy();
    expect(writeButton().disabled).toBe(true);
    // A reload inside the hold (review round 49): still held, saying when it comes back, and judged from the real press.
    expect(document.body.textContent).toContain(`${BRIEF_PANEL_STOPPED} It comes back`);
    cleanup();
    render(<DealBrief dealId="d1" addTodo={async () => null} />);
    expect((await screen.findByText(BRIEF_PANEL_STOPPED, { exact: false })).closest("[role=status]")).toBeTruthy();
    expect(writeButton().disabled).toBe(true);
    now = PRESS + (90 + 15 + 5) * 1000;
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    expect(await screen.findByText(/Nothing new yet\./)).toBeTruthy();
    expect(document.body.textContent).toContain(BRIEF_PANEL_STOPPED);
    expect(screen.queryByText(BRIEF_PANEL_FREED)).toBeNull();
    expect(writeButton().disabled).toBe(true);
    now = PRESS + (90 + 60 + 15) * 1000 + 1;
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    expect((await screen.findByText(BRIEF_PANEL_FREED)).closest("[role=status]")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Write the brief again anyway" }));
    expect(await screen.findByText("Set a March deadline.")).toBeTruthy();
    expect(st.posts).toBe(2);
  });
});
