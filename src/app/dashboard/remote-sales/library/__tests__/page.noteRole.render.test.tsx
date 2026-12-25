// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * Sweep 2026-12-25: the library note was a status whatever it said, so a refusal or a lost answer was not announced as
 * an error. A note saying a change worked is a status; every other note is an alert.
 */
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
import LibraryPage from "../page";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});
const item = { id: "a", folderId: "f", folderName: "Team examples", sessionId: "s-a", callLabel: "Acme", channel: "phone", repId: "rae", repName: "Rae", addedByName: null, note: null, clip: null, audioUrl: null, canOpenCall: true, canRemove: false, approved: false, pitchId: "p-a", mine: false, addedAt: "2026-11-25T10:00:00Z" };

function serve(answers: Array<"drop" | number>) {
  const posts: unknown[] = [];
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: { method?: string; body?: string }) => {
    if (init?.method === "POST") {
      const a = answers[Math.min(posts.length, answers.length - 1)]!;
      posts.push(JSON.parse(init.body!));
      if (a === "drop") throw new TypeError("Failed to fetch");
      return new Response(JSON.stringify(a < 300 ? { ok: true } : { error: "Only a manager can ask for this call." }), { status: a });
    }
    return new Response(JSON.stringify({ available: true, isManager: true, items: [item], folders: [] }));
  }));
  return posts;
}

describe("Library: the note's role", () => {
  it("a lost answer is an alert, and the ask that then works is a status", async () => {
    window.history.replaceState(null, "", "/x?scope=company");
    const posts = serve(["drop", 200]);
    render(<LibraryPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Ask again" }));
    const lost = await screen.findByText(/^The server did not answer, so the rep may already have the request\./);
    expect(lost.getAttribute("role")).toBe("alert");
    fireEvent.click(await screen.findByRole("button", { name: "Ask again anyway" }));
    await waitFor(() => expect(posts.length).toBe(2));
    const done = await screen.findByText("Asked. The rep sees the request in their notifications.");
    expect(done.getAttribute("role")).toBe("status");
  });

  it("a refusal is an alert", async () => {
    window.history.replaceState(null, "", "/x?scope=company");
    serve([403]);
    render(<LibraryPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Ask again" }));
    const refused = await screen.findByText("Only a manager can ask for this call.");
    expect(refused.getAttribute("role")).toBe("alert");
  });
});
