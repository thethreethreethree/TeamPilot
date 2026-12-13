// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

/**
 * "How does John answer 'I'm not interested'" (Online Sales revision 2026-12-13): narrow the library by rep and by
 * words in the clip, note, folder or call. The Leaderboard links a teammate's clips with ?scope=company&rep=<id>.
 */
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
import LibraryPage from "../page";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});
const item = (id: string, repId: string, repName: string, title: string) => ({ id, folderId: "f", folderName: "Objections", sessionId: `s-${id}`, callLabel: `Call ${id}`, channel: "phone", repId, repName, addedByName: null, note: null, clip: { startMs: 0, endMs: 30_000, title }, audioUrl: null, canOpenCall: false, canRemove: false, approved: true, pitchId: null, addedAt: "2026-11-25T10:00:00Z" });
const ITEMS = [item("a", "john", "John", "Not interested at the door"), item("b", "john", "John", "Price pushback"), item("c", "rae", "Rae", "Not interested, busy")];
const stub = () => vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({ available: true, isManager: false, items: ITEMS, folders: [] }) })));

describe("Library — find by rep and words", () => {
  it("narrows to one rep and a phrase, and says how many match", async () => {
    window.history.replaceState(null, "", "/x?scope=company");
    stub();
    render(<LibraryPage />);
    await screen.findByText("Not interested at the door");
    fireEvent.change(screen.getByRole("combobox", { name: "Whose calls" }), { target: { value: "john" } });
    fireEvent.change(screen.getByRole("searchbox", { name: "Find in the library" }), { target: { value: "not interested" } });
    expect(screen.getByText("Not interested at the door")).toBeTruthy();
    expect(screen.queryByText("Price pushback")).toBeNull();
    expect(screen.queryByText("Not interested, busy")).toBeNull();
    expect(screen.getByText("1 of 3")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(screen.getByText("Not interested, busy")).toBeTruthy();
  });
  it("opens on a rep from the Leaderboard link", async () => {
    window.history.replaceState(null, "", "/x?scope=company&rep=rae");
    stub();
    render(<LibraryPage />);
    await screen.findByText("Not interested, busy");
    expect(screen.queryByText("Not interested at the door")).toBeNull();
  });
  it("says nothing matches rather than showing an empty page", async () => {
    window.history.replaceState(null, "", "/x?scope=company");
    stub();
    render(<LibraryPage />);
    await screen.findByText("Not interested at the door");
    fireEvent.change(screen.getByRole("searchbox", { name: "Find in the library" }), { target: { value: "zzz" } });
    expect(screen.getByText(/Nothing matches/)).toBeTruthy();
  });
});
