// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import { DealBoard } from "../DealBoard";

/**
 * cx58 proof: the draft panel keeps its edits only while the "Draft from our won deals" <details> closes. The board's
 * own Playbook button unmounts the whole picker (DealBoard: {editPlaybook && canEditStages && <PlaybookPicker …/>}), so
 * pressing it to tuck the picker away throws away a paid draft and every edit typed into it, with no warning. The draft
 * isn't stored, so it can only be paid for again.
 */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
});
const DRAFT = {
  draft: { elements: [{ letter: "EB", name: "Economic buyer", question: "Who signs?", established: "e", won: 4, lost: 1, cites: [{ sessionId: "s1", seq: 3, atMs: null }] }], failures: [] },
  sample: { won: 6, lost: 2, calls: 8 },
  writtenAt: "2026-12-26T10:00:00Z",
};
function stub() {
  const posts: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
    const url = String(u);
    const method = init?.method ?? "GET";
    if (url === "/api/coach/remote/playbooks/draft" && method === "POST") {
      posts.push(url);
      return new Response(JSON.stringify(DRAFT));
    }
    if (url === "/api/coach/remote/playbooks/draft") return new Response(JSON.stringify({ sample: { won: 6, lost: 2, calls: 8 }, minWon: 5, canDraft: true }));
    if (url === "/api/coach/remote/playbooks") return new Response(JSON.stringify({ playbook: { key: "bant", name: "BANT", elements: [{ letter: "B", name: "Budget", question: "?" }] }, byType: {}, builtIns: {} }));
    if (url.includes("/ai-fields/board")) return new Response(JSON.stringify({ available: true, fields: [], cells: {} }));
    return new Response(JSON.stringify({ views: [] }));
  }));
  return posts;
}
const deal = { id: "a", repId: "r", name: "Alpha", status: "open" as const, stageLabel: null, amount: 100, closeDate: null, nextCallDate: null, lastCallAt: null, createdAt: "2026-12-01T00:00:00Z", nextTodo: null };
function openDraftPanel() {
  const summary = screen.getByText("Draft from our won deals", { selector: "summary" });
  const details = summary.closest("details") as HTMLDetailsElement;
  act(() => {
    details.open = true;
    details.dispatchEvent(new Event("toggle"));
  });
}

describe("the paid draft and its edits survive tucking the playbook picker away (cx58)", () => {
  it("PROOF: Playbook pressed twice keeps the drafted, edited playbook", async () => {
    const posts = stub();
    render(<DealBoard deals={[deal]} stages={[]} canEditStages onStagesSaved={() => {}} onOpen={() => {}} repName={null} today="2026-12-26" />);
    fireEvent.click(screen.getByRole("button", { name: /Playbook/ }));
    await screen.findByText(/Now: BANT/);
    openDraftPanel();
    await screen.findByText(/A draft reads 6 won and 2 lost deals/);
    fireEvent.click(screen.getByRole("button", { name: "Draft from our won deals" }));
    const name = await screen.findByLabelText("Drafted element 1 name");
    fireEvent.change(name, { target: { value: "Who signs it" } });
    expect(posts).toHaveLength(1);
    // Tuck the picker away and bring it back, as the board's own button invites.
    fireEvent.click(screen.getByRole("button", { name: /Playbook/ }));
    fireEvent.click(screen.getByRole("button", { name: /Playbook/ }));
    await screen.findByText(/Now: BANT/);
    expect(screen.queryByDisplayValue("Who signs it")).not.toBeNull();
  });
});
