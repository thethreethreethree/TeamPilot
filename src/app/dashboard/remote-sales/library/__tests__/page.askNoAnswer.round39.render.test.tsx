// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * Cross-exam round 39, survivor 5: with two calls held after no answer, an answered ask on call B must free only call B;
 * call A keeps "Ask again anyway".
 */
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
import LibraryPage from "../page";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});
const item = { id: "a", folderId: "f", folderName: "Team examples", sessionId: "s-a", callLabel: "Acme", channel: "phone", repId: "rae", repName: "Rae", addedByName: null, note: null, clip: null, audioUrl: null, canOpenCall: true, canRemove: false, approved: false, pitchId: "p-a", mine: false, addedAt: "2026-11-25T10:00:00Z" };
const other = { ...item, id: "b", sessionId: "s-b", callLabel: "Beta", pitchId: "p-b" };

describe("Library: an answered ask on call B keeps call A's Ask again anyway (cross-exam round 39, survivor 5)", () => {
  it("both held, then B answered: A still says anyway, B is plain", async () => {
    window.history.replaceState(null, "", "/x?scope=company");
    const sent: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: { method?: string; body?: string }) => {
      if (init?.method === "POST") {
        sent.push(JSON.stringify(JSON.parse(init.body!)));
        if (sent.length <= 2) throw new TypeError("Failed to fetch");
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
    await waitFor(() => expect(screen.getAllByRole("button", { name: "Ask again anyway" })).toHaveLength(2));
    fireEvent.click(screen.getAllByRole("button", { name: "Ask again anyway" })[1]!);
    expect(await screen.findByText("Asked. The rep sees the request in their notifications.")).toBeTruthy();
    expect(sent[2]).toMatch(/p-b/);
    const anyway = screen.getAllByRole("button", { name: "Ask again anyway" });
    expect(anyway).toHaveLength(1);
    expect(screen.getAllByRole("button", { name: /^Ask again/ })[0]!.textContent).toBe("Ask again anyway");
  });
});
