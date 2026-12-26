// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";

/**
 * Trimming a section with no answer (sweep 2026-12-26). Each trim makes a new transcript version and pays for the whole
 * post-call generation again. A lost answer said "Couldn't reach the server. Nothing was changed." — untrue when the trim
 * had landed — and a second press trimmed again and paid twice. Now the trims are read back: the section there → done;
 * not yet and inside the route's time from the press → Trim it held behind a read-only Check again; past it with a clean
 * read → Trim it again anyway; a failed read → held behind a Try again that only reads.
 */
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => true }));
vi.mock("@/lib/hooks/useCallMediaSession", () => ({ useCallMediaSession: () => {} }));
vi.mock("next/link", () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));
import { RemoteCallPanel } from "../RemoteCallPanel";

const WIRE = {
  remote: true, measurable: true, estimated: false, untimed: 0,
  stats: { talkRatioTime: 0.5, longestRepMonologueMs: 30_000, longestCustomerStoryMs: 20_000, interactivity: 5, patienceMs: 800, repQuestionsPerHour: 20 },
  lanes: { rep: [[0, 10_000]], customer: [[10_000, 20_000]], unknown: [] }, averages: null,
  audioUrl: "https://example.test/a.mp3", audioPreparing: false, audioUnchecked: false,
};
const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }));
const RUNNING = "The server has not answered yet, so the section may already be trimmed. Use Check again in a minute to read the trims before trimming it again, so it is not done twice.";
const UNREAD = "The server did not answer, so the section may have been trimmed, and the trims could not be read. Use Try again to read them before trimming it again, so it is not done twice.";
const NONE = "The server did not answer, and the trims read again do not show this section after the time it could take, so it was probably not trimmed. Press Trim it again anyway to trim it.";
const BUSY = "This is still being worked on. Check again in a minute.";
const TRIMMED = { id: "t1", startMs: 0, endMs: 5000, at: "2026-12-25T10:00:10Z" };

const st = { posts: [] as unknown[], reads: 0, trims: [] as unknown[], readFails: false, post: (() => Promise.reject(new TypeError("Failed to fetch"))) as () => Promise<Response> };
beforeEach(() => {
  Object.assign(st, { posts: [], reads: 0, trims: [], readFails: false });
  st.post = () => Promise.reject(new TypeError("Failed to fetch"));
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-25T10:00:00Z"));
  vi.stubGlobal("fetch", vi.fn((url: string, init?: { method?: string; body?: string }) => {
    const method = init?.method ?? "GET";
    if (url.endsWith("/stats")) return json(WIRE);
    if (url.includes("/trim") && !url.includes("/trimmed-audio") && method === "POST") {
      st.posts.push(JSON.parse(String(init?.body)));
      return st.post();
    }
    if (url.includes("/trim") && !url.includes("/trimmed-audio")) {
      st.reads += 1;
      if (st.readFails && st.reads > 1) return json({ error: "Couldn't load this call's trims." }, 500);
      return json({ trims: st.trims });
    }
    return json({});
  }));
});
afterEach(() => {
  // Holds are kept in this tab's sessionStorage (review round 49): each test starts with none.
  window.sessionStorage.clear();
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
const control = (text: string, root: HTMLElement = document.body) => {
  const el = within(root).getAllByText(text).map((n) => n.closest("button")).find(Boolean);
  if (!el) throw new Error(`No button reads "${text}"`);
  return el as HTMLButtonElement;
};
const lineOf = async (text: string, role: "status" | "alert") => (await screen.findByText(text)).closest(`[role="${role}"]`) as HTMLElement;

async function markAndTrim() {
  const { container } = render(<RemoteCallPanel sessionId="s1" />);
  await waitFor(() => expect(container.querySelector("audio")).not.toBeNull());
  const audio = container.querySelector("audio")!;
  fireEvent.click(await screen.findByText(/Start a clip at 0:00/));
  Object.defineProperty(audio, "currentTime", { value: 5, configurable: true, writable: true });
  fireEvent.timeUpdate(audio);
  fireEvent.click(await screen.findByText(/End clip at 0:05/));
  fireEvent.click(screen.getByText(/Trim this section/));
  fireEvent.click(control("Trim it"));
}

describe("RemoteCallPanel: a trim with no answer", () => {
  it("never says nothing was changed; it is held with a role=status line, and a Check again that finds the section shows it trimmed", async () => {
    await markAndTrim();
    const line = await lineOf(RUNNING, "status");
    expect(screen.queryByText(/Nothing was changed/)).toBeNull();
    expect(control("Trim it").disabled).toBe(true);
    st.trims = [TRIMMED];
    fireEvent.click(control("Check again", line));
    expect(await screen.findByText(/Trimmed 0:00–0:05/)).toBeTruthy();
    expect(screen.getByText("Trimmed. The AI's reads of this call are being redone without it.").getAttribute("role")).toBe("status");
    expect(screen.queryByText(RUNNING)).toBeNull();
    expect(st.posts).toHaveLength(1);
  });

  it("past the route's time with a clean read and no such section: Trim it again anyway, which sends the same trim once", async () => {
    await markAndTrim();
    const line = await lineOf(RUNNING, "status");
    vi.setSystemTime(Date.now() + 316_000);
    fireEvent.click(control("Check again", line));
    expect(await lineOf(NONE, "status")).toBeTruthy();
    const again = control("Trim it again anyway");
    expect(again.disabled).toBe(false);
    st.post = () => json({ ok: true, reprocessing: true, trims: [TRIMMED] });
    fireEvent.click(again);
    expect(await screen.findByText(/Trimmed 0:00–0:05/)).toBeTruthy();
    expect(st.posts).toHaveLength(2);
    expect(st.posts[1]).toEqual(st.posts[0]);
  });

  it("a failed read holds Trim it behind Try again, which only reads, and a second failure says it still did not load", async () => {
    st.readFails = true;
    await markAndTrim();
    const line = await lineOf(UNREAD, "alert");
    expect(control("Trim it").disabled).toBe(true);
    const reads = st.reads;
    fireEvent.click(control("Try again", line));
    await within(line).findByText(/It still did not load\./);
    expect(st.reads).toBe(reads + 1);
    expect(st.posts).toHaveLength(1);
    expect(control("Trim it").disabled).toBe(true);
  });

  it("the same trim already being made by another press: its sentence, held the same way", async () => {
    st.post = () => json({ error: BUSY, building: true }, 409);
    await markAndTrim();
    expect(await lineOf(BUSY, "status")).toBeTruthy();
    expect(control("Trim it").disabled).toBe(true);
  });

  it("a section the server says was already trimmed is said so, and nothing more is sent", async () => {
    st.post = () => json({ ok: true, already: true, reprocessing: false, trims: [TRIMMED] });
    await markAndTrim();
    expect((await screen.findByText("That section was already trimmed, so nothing more was done.")).getAttribute("role")).toBe("status");
    expect(st.posts).toHaveLength(1);
  });
});
