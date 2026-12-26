// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";

/**
 * Read recent calls with no answer (sweep 2026-12-26). The reads are paid AI runs that go on after the answer and store
 * what they find. A lost answer said "Couldn't start reading recent calls." and freed the button, and a press on another
 * server read the same calls again. Now the tracker is read again: more calls read than before → started; not yet and
 * inside the route's time from the press → held behind a read-only Check again; past it with a clean read → Read recent
 * calls again anyway; a failed read → held behind a Try again that only reads.
 */
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => true }));
vi.mock("next/link", () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));
import { ObjectionTracker } from "../ObjectionTracker";

const RUNNING = "The server did not answer, so recent calls may already be being read. Use Check again in a few minutes to see before starting again, so no call is read twice.";
const UNREAD = "The server did not answer, so recent calls may be being read, and the tracker could not be read to check. Use Try again to read it before starting again, so no call is read twice.";
const NONE = "The server did not answer, and the tracker read again shows no more calls read after the time it could take, so nothing more was read. Press Read recent calls again anyway to start it.";
const STARTED = "Recent calls are being read: the tracker shows more calls read than before. Check back in a few minutes for the rest.";
const BUSY = "This is still being worked on. Check again in a minute.";
const wire = (callsRead: number) => ({ available: true, days: 90, calls: 4, callsRead, callsUnusable: 0, types: [] });

const st = { posts: 0, reads: 0, callsRead: 0, readFails: false, post: (() => Promise.reject(new TypeError("Failed to fetch"))) as () => Promise<unknown> };
const res = (body: unknown, status = 200) => Promise.resolve({ ok: status < 300, status, json: () => Promise.resolve(body) });
beforeEach(() => {
  Object.assign(st, { posts: 0, reads: 0, callsRead: 0, readFails: false });
  st.post = () => Promise.reject(new TypeError("Failed to fetch"));
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-25T10:00:00Z"));
  vi.stubGlobal("fetch", vi.fn((_u: string, init?: { method?: string }) => {
    if (init?.method === "POST") {
      st.posts += 1;
      return st.post();
    }
    st.reads += 1;
    if (st.readFails && st.reads > 1) return res({ error: "x" }, 500);
    return res(wire(st.callsRead));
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
const press = async () => {
  render(<ObjectionTracker />);
  await screen.findByText(/have been read for objections yet|has been read for objections yet|None of the 4/);
  fireEvent.click(await waitFor(() => control("Read recent calls")));
};

describe("ObjectionTracker: Read recent calls with no answer", () => {
  it("is held with a role=status line, and a Check again that shows more calls read says it started", async () => {
    await press();
    const line = await lineOf(RUNNING, "status");
    expect(control("Read recent calls").disabled).toBe(true);
    expect(screen.queryByText(/Couldn't start reading recent calls/)).toBeNull();
    st.callsRead = 2;
    fireEvent.click(control("Check again", line));
    expect((await screen.findByText(STARTED)).getAttribute("role")).toBe("status");
    expect(control("Read recent calls").disabled).toBe(false);
    expect(st.posts).toBe(1);
  });

  it("past the route's time with a clean read and no more calls read: Read recent calls again anyway, which sends once", async () => {
    await press();
    const line = await lineOf(RUNNING, "status");
    vi.setSystemTime(Date.now() + 316_000);
    fireEvent.click(control("Check again", line));
    expect(await lineOf(NONE, "status")).toBeTruthy();
    const again = control("Read recent calls again anyway");
    expect(again.disabled).toBe(false);
    st.post = () => res({ queued: 2, remaining: 0, reading: 0 });
    fireEvent.click(again);
    expect(await screen.findByText(/Reading 2 recent calls now/)).toBeTruthy();
    expect(st.posts).toBe(2);
  });

  it("a failed read holds the button behind Try again, which only reads, and a second failure says it still did not load", async () => {
    st.readFails = true;
    await press();
    const line = await lineOf(UNREAD, "alert");
    expect(control("Read recent calls").disabled).toBe(true);
    const reads = st.reads;
    fireEvent.click(control("Try again", line));
    await within(line).findByText(/It still did not load\./);
    expect(st.reads).toBe(reads + 1);
    expect(st.posts).toBe(1);
  });

  it("a run already going for the company: its sentence, held the same way", async () => {
    st.post = () => res({ error: BUSY, building: true }, 409);
    await press();
    expect(await lineOf(BUSY, "status")).toBeTruthy();
    expect(control("Read recent calls").disabled).toBe(true);
  });
});
