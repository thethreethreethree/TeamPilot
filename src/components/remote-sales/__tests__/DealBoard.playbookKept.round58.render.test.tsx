// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { DealBoard } from "../DealBoard";

// Review round 58: the playbook panel stays mounted once opened, hidden while closed, and a save makes the next open read fresh.
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
});
const MEDDICC = { name: "MEDDICC", elements: [{ letter: "M", name: "Metrics", question: "?" }] };
function stub() {
  let saved = false;
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
    const url = String(u);
    const method = init?.method ?? "GET";
    if (url === "/api/coach/remote/playbooks" && method === "POST") {
      saved = true;
      return new Response(JSON.stringify({ ok: true }));
    }
    if (url === "/api/coach/remote/playbooks") {
      const playbook = saved ? { key: "meddicc", ...MEDDICC } : { key: "bant", name: "BANT", elements: [{ letter: "B", name: "Budget", question: "?" }] };
      return new Response(JSON.stringify({ playbook, byType: {}, builtIns: { meddicc: MEDDICC } }));
    }
    if (url === "/api/coach/remote/playbooks/draft") return new Response(JSON.stringify({ sample: { won: 1, lost: 0, calls: 1 }, minWon: 5, canDraft: true }));
    if (url.includes("/ai-fields/board")) return new Response(JSON.stringify({ available: true, fields: [], cells: {} }));
    return new Response(JSON.stringify({ views: [] }));
  }));
}
const deal = { id: "a", repId: "r", name: "Alpha", status: "open" as const, stageLabel: null, amount: 100, closeDate: null, nextCallDate: null, lastCallAt: null, createdAt: "2026-12-01T00:00:00Z", nextTodo: null };
const board = () => render(<DealBoard deals={[deal]} stages={[]} canEditStages onStagesSaved={() => {}} onOpen={() => {}} repName={null} today="2026-12-26" />);
const playbookButton = () => screen.getByRole("button", { name: /Playbook/ });

describe("the board's playbook panel (round 58)", () => {
  it("is hidden, not shown, after Playbook is pressed to close it", async () => {
    stub();
    board();
    fireEvent.click(playbookButton());
    const now = await screen.findByText(/Now: BANT/);
    expect(now.closest("[hidden]")).toBeNull();
    expect(playbookButton().getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(playbookButton());
    expect(screen.getByText(/Now: BANT/).closest("[hidden]")).not.toBeNull();
    expect(playbookButton().getAttribute("aria-expanded")).toBe("false");
  });
  it("reads the playbook fresh on the next open after a save", async () => {
    stub();
    board();
    fireEvent.click(playbookButton());
    await screen.findByText(/Now: BANT/);
    fireEvent.click(screen.getByRole("button", { name: "Use MEDDICC" }));
    await vi.waitFor(() => expect(screen.queryByText(/Now: BANT/)).toBeNull());
    fireEvent.click(playbookButton());
    expect(await screen.findByText(/Now: MEDDICC/)).not.toBeNull();
  });
});
