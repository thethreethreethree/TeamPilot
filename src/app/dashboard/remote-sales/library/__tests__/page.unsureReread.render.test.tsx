// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * A library write with no answer may have landed, so the list is read again. That second read can fail too: the list
 * then stays on screen and the note says it is from before, instead of "the list is read again" over an empty panel.
 */
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
import LibraryPage from "../page";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});
const item = { id: "a", folderId: "f", folderName: "Team examples", sessionId: "s-a", callLabel: "Acme", channel: "phone", repId: "rae", repName: "Rae", addedByName: null, note: null, clip: null, audioUrl: null, canOpenCall: true, canRemove: true, approved: false, pitchId: "p-a", mine: true, addedAt: "2026-11-25T10:00:00Z" };
function stub(secondRead: "ok" | "fail") {
  const st = { reads: 0, posted: false, readsAfter: 0 };
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: { method?: string }) => {
    if (init?.method === "POST") {
      st.posted = true;
      throw new TypeError("Failed to fetch");
    }
    // Only the library list counts; panels on the page read their own things.
    if (!String(url).startsWith("/api/coach/remote/library?")) return { ok: true, json: async () => ({}) };
    st.reads++;
    if (st.posted) {
      st.readsAfter++;
      if (secondRead === "fail") throw new TypeError("Failed to fetch");
    }
    return { ok: true, json: async () => ({ available: true, isManager: false, items: [item], folders: [] }) };
  }));
  return st;
}

describe("Library: a write with no answer, then the list is read again", () => {
  it("the read works: says it may have landed and the list is read again", async () => {
    window.history.replaceState(null, "", "/x?scope=company");
    const st = stub("ok");
    render(<LibraryPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Share it with the team" }));
    expect(await screen.findByText("The server did not answer, so it may have been shared. The list is read again.")).toBeTruthy();
    expect(st.readsAfter).toBe(1);
  });
  it("the read fails: the list stays and the note says it is from before", async () => {
    window.history.replaceState(null, "", "/x?scope=company");
    const st = stub("fail");
    render(<LibraryPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Take out of the library" }));
    expect(await screen.findByText(/it may have been removed, and the list could not be read again, so what is below is from before/)).toBeTruthy();
    expect(st.readsAfter).toBe(1);
    expect(screen.getByText(/Acme/)).toBeTruthy();
    expect(screen.queryByText(/The list is read again\./)).toBeNull();
    await waitFor(() => expect(screen.queryByRole("button", { name: /Try again/ })).toBeNull());
  });
});
