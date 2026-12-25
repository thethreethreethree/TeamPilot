// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";

/**
 * Review round 42: the library note after a write with no answer whose read failed. D5: a Try again whose read fails
 * again says it still did not load. LP3: the next remove's refusal carries no Try again left from the last note.
 */
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
import LibraryPage from "../page";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});
const item = { id: "a", folderId: "f", folderName: "Team examples", sessionId: "s-a", callLabel: "Acme", channel: "phone", repId: "rae", repName: "Rae", addedByName: null, note: null, clip: null, audioUrl: null, canOpenCall: true, canRemove: true, approved: false, pitchId: "p-a", mine: true, addedAt: "2026-11-25T10:00:00Z" };
function stub(posts: Array<() => Promise<unknown>>) {
  const st = { reads: 0, posts: 0 };
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: { method?: string }) => {
    if (init?.method === "POST") return posts[Math.min(st.posts++, posts.length - 1)]!();
    if (!String(url).startsWith("/api/coach/remote/library?")) return { ok: true, json: async () => ({}) };
    st.reads++;
    if (st.posts > 0) throw new TypeError("Failed to fetch");
    return { ok: true, json: async () => ({ available: true, isManager: false, items: [item], folders: [] }) };
  }));
  return st;
}
const FAILED = /it may have been removed, and the list could not be read again, so what is below is from before\. Press Try again to read it\./;

describe("Library: the note's Try again (review round 42)", () => {
  it("D5: a Try again whose read fails again says it still did not load", async () => {
    window.history.replaceState(null, "", "/x?scope=company");
    const st = stub([() => Promise.reject(new TypeError("Failed to fetch"))]);
    render(<LibraryPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Take out of the library" }));
    const line = await screen.findByText(FAILED);
    expect(line.textContent).not.toContain("It still did not load.");
    const before = st.reads;
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(st.reads).toBe(before + 1));
    await waitFor(() => expect(screen.getByText(FAILED).textContent).toContain("It still did not load."));
    expect(within(screen.getByText(FAILED)).getByRole("button", { name: "Try again" })).toBeTruthy();
  });

  it("LP3: the next remove's refusal carries no Try again from the last note", async () => {
    window.history.replaceState(null, "", "/x?scope=company");
    stub([
      () => Promise.reject(new TypeError("Failed to fetch")),
      async () => new Response(JSON.stringify({ error: "Only the person who added it can take it out." }), { status: 403 }),
    ]);
    render(<LibraryPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Take out of the library" }));
    await screen.findByText(FAILED);
    fireEvent.click(screen.getByRole("button", { name: "Take out of the library" }));
    const refused = await screen.findByText("Only the person who added it can take it out.");
    expect(within(refused).queryByRole("button", { name: "Try again" })).toBeNull();
  });
});
