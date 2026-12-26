// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { DealBoard } from "../DealBoard";
import { KEPT_DRAFT_KEY } from "../PlaybookDraft";

/**
 * Supervisor round 60: after an automatic update reload a kept playbook draft sat out of sight behind a closed Playbook
 * picker. A line by the board now says a draft is kept, and opens the picker; it goes once the draft is used or dropped.
 */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
  window.localStorage.clear();
});
const BANT = { name: "BANT", elements: [{ letter: "B", name: "Budget", question: "?" }] };
const SHOWN = {
  elements: [{ letter: "EB", name: "Economic buyer", question: "Who signs?", established: "", won: 4, lost: 1, cites: [] }],
  failures: [],
  sample: { won: 6, lost: 2, calls: 8 },
  writtenAt: "2026-12-26T10:00:00Z",
};
function stub() {
  vi.stubGlobal("fetch", vi.fn(async (u: string) => {
    const url = String(u);
    if (url === "/api/coach/remote/playbooks") return new Response(JSON.stringify({ playbook: { key: "bant", ...BANT }, byType: {}, builtIns: { bant: BANT } }));
    if (url.includes("/ai-fields/board")) return new Response(JSON.stringify({ available: true, fields: [], cells: {} }));
    return new Response(JSON.stringify({ views: [] }));
  }));
}
const deal = { id: "a", repId: "r", name: "Alpha", status: "open" as const, stageLabel: null, amount: 100, closeDate: null, nextCallDate: null, lastCallAt: null, createdAt: "2026-12-01T00:00:00Z", nextTodo: null };
const board = (canEditStages = true) => <DealBoard deals={[deal]} stages={[]} canEditStages={canEditStages} onStagesSaved={() => {}} onOpen={() => {}} repName={null} today="2026-12-26" />;
const NOTICE = /A playbook draft is kept in this tab/;

describe("the kept playbook draft notice (supervisor round 60)", () => {
  it("shows with a kept draft, opens the picker, and is gone while the picker is open", async () => {
    window.sessionStorage.setItem(KEPT_DRAFT_KEY, JSON.stringify({ draft: SHOWN, name: "Won and lost", at: Date.now() }));
    stub();
    render(board());
    // Supervisor round 61: plain text, not a live region read out again on each switch of person.
    expect((await screen.findByText(NOTICE)).getAttribute("role")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Open Playbook" }));
    expect(screen.queryByText(NOTICE)).toBeNull();
    expect(screen.getByRole("button", { name: "Playbook" }).getAttribute("aria-expanded")).toBe("true");
  });
  it("is not shown with no draft, or to someone who can't edit the playbook", async () => {
    stub();
    render(board());
    await screen.findByRole("button", { name: "Playbook" });
    expect(screen.queryByText(NOTICE)).toBeNull();
    cleanup();
    window.sessionStorage.setItem(KEPT_DRAFT_KEY, JSON.stringify({ draft: SHOWN, name: "x", at: Date.now() }));
    render(board(false));
    await screen.findByText("Alpha");
    expect(screen.queryByText(NOTICE)).toBeNull();
  });
  it("closing the picker after the draft was dropped leaves no notice", async () => {
    window.sessionStorage.setItem(KEPT_DRAFT_KEY, JSON.stringify({ draft: SHOWN, name: "x", at: Date.now() }));
    stub();
    render(board());
    fireEvent.click(await screen.findByRole("button", { name: "Open Playbook" }));
    window.sessionStorage.removeItem(KEPT_DRAFT_KEY);
    fireEvent.click(screen.getByRole("button", { name: "Playbook" }));
    expect(screen.queryByText(NOTICE)).toBeNull();
  });
});
