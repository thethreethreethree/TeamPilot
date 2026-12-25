// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * Round 36: asking a rep to share a call with no answer said the rep may already have the request, and left "Ask again"
 * as it was, so one more press sent the rep a second request. Nothing on the page shows a request, so the button on
 * that call now says "Ask again anyway" until a press gets an answer.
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
      return new Response(JSON.stringify(a < 300 ? { ok: true } : {}), { status: a });
    }
    return new Response(JSON.stringify({ available: true, isManager: true, items: [item], folders: [] }));
  }));
  return posts;
}

describe("Library: asking again with no answer", () => {
  it.each([["a dropped connection", "drop" as const], ["a gateway page", 504]])("%s: the button says Ask again anyway, with a line saying it may have gone", async (_l, first) => {
    window.history.replaceState(null, "", "/x?scope=company");
    const posts = serve([first, 200]);
    render(<LibraryPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Ask again" }));
    expect(await screen.findByText("The server did not answer, so the rep may already have the request. Check with them first: asking again sends it twice.")).toBeTruthy();
    const again = await screen.findByRole("button", { name: "Ask again anyway" });
    fireEvent.click(again);
    await waitFor(() => expect(posts.length).toBe(2));
    expect(await screen.findByText("Asked. The rep sees the request in their notifications.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Ask again" })).toBeTruthy();
  });
});

// Cross-exam round 37, D5: the "anyway" label was one page-wide value, so an answered press on another call cleared it.
describe("Library: Ask again anyway is kept per call", () => {
  it("an answered ask on another call leaves the first call's Ask again anyway", async () => {
    window.history.replaceState(null, "", "/x?scope=company");
    const other = { ...item, id: "b", sessionId: "s-b", callLabel: "Beta", pitchId: "p-b" };
    let n = 0;
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: { method?: string }) => {
      if (init?.method === "POST") {
        n += 1;
        if (n === 1) throw new TypeError("Failed to fetch");
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      return new Response(JSON.stringify({ available: true, isManager: true, items: [item, other], folders: [] }));
    }));
    render(<LibraryPage />);
    const asks = await screen.findAllByRole("button", { name: "Ask again" });
    expect(asks.length).toBe(2);
    fireEvent.click(asks[0]!);
    await screen.findByRole("button", { name: "Ask again anyway" });
    fireEvent.click(screen.getByRole("button", { name: "Ask again" }));
    expect(await screen.findByText("Asked. The rep sees the request in their notifications.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Ask again anyway" })).toBeTruthy();
  });
});
