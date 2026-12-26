// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { KEPT_DRAFT_KEY, PlaybookDraft, readKeptDraft } from "../PlaybookDraft";
import { DealBoard } from "../DealBoard";

/**
 * Cross-exam round 59: the paid draft and its edits are kept in this tab's session storage until saved or discarded, so
 * a remount (closing the picker, switching whose pipeline, leaving the board) never throws it away; every open of the
 * picker reads the playbook fresh; with a deal type chosen it says the draft reads deals of every type.
 */
afterEach(() => {
  window.sessionStorage.clear();
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
const DRAFT = {
  draft: { elements: [{ letter: "EB", name: "Economic buyer", question: "Who signs?", established: "Reps asked who signs.", won: 4, lost: 1, cites: [{ sessionId: "s1", seq: 3, atMs: 61000 }] }], failures: [] },
  sample: { won: 6, lost: 2, calls: 8 },
  writtenAt: "2026-12-26T10:00:00Z",
};
function stub(playbook = "BANT") {
  const posts: string[] = [];
  let saved = false;
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
    const url = String(u);
    const method = init?.method ?? "GET";
    if (url === "/api/coach/remote/playbooks/draft" && method === "GET") return new Response(JSON.stringify({ sample: { won: 6, lost: 2, calls: 8 }, minWon: 5, canDraft: true }));
    if (url === "/api/coach/remote/playbooks/draft") {
      posts.push(url);
      return new Response(JSON.stringify(DRAFT));
    }
    if (url === "/api/coach/remote/playbooks" && method === "POST") {
      saved = true;
      return new Response(JSON.stringify({ ok: true }));
    }
    if (url === "/api/coach/remote/playbooks") {
      const name = saved ? "From our won deals" : playbook;
      return new Response(JSON.stringify({ playbook: { key: saved ? "custom" : "bant", name, elements: [{ letter: "B", name: "Budget", question: "?" }] }, byType: {}, builtIns: {} }));
    }
    if (url.includes("/ai-fields/board")) return new Response(JSON.stringify({ available: true, fields: [], cells: {} }));
    return new Response(JSON.stringify({ views: [] }));
  }));
  return posts;
}
const draftButton = () => screen.getByRole("button", { name: "Draft from our won deals" });
async function drafted() {
  const posts = stub();
  const r = render(<PlaybookDraft dealType="" onSaved={() => {}} />);
  await screen.findByText(/A draft reads 6 won and 2 lost deals/);
  fireEvent.click(draftButton());
  await screen.findByDisplayValue("Economic buyer");
  return { posts, ...r };
}

describe("the kept playbook draft (round 59)", () => {
  it("comes back, with its edits, after the panel is unmounted and mounted again, without a second paid run", async () => {
    const { posts, unmount } = await drafted();
    fireEvent.change(screen.getByDisplayValue("Economic buyer"), { target: { value: "Who signs" } });
    await waitFor(() => expect(readKeptDraft()?.draft.elements[0]?.name).toBe("Who signs"));
    fireEvent.change(screen.getByLabelText("Drafted playbook name"), { target: { value: "Our way" } });
    await waitFor(() => expect(readKeptDraft()?.name).toBe("Our way"));
    unmount();
    render(<PlaybookDraft dealType="" onSaved={() => {}} />);
    expect(await screen.findByDisplayValue("Who signs")).toBeTruthy();
    expect(screen.getByDisplayValue("Our way")).toBeTruthy();
    expect(posts).toHaveLength(1);
  });
  it("Discard this draft forgets it", async () => {
    const { unmount } = await drafted();
    fireEvent.click(screen.getByRole("button", { name: /Discard this draft/ }));
    await waitFor(() => expect(window.sessionStorage.getItem(KEPT_DRAFT_KEY)).toBeNull());
    unmount();
    render(<PlaybookDraft dealType="" onSaved={() => {}} />);
    await screen.findByText(/A draft reads 6 won and 2 lost deals/);
    expect(screen.queryByDisplayValue("Economic buyer")).toBeNull();
  });
  it("a save forgets it before the picker closes", async () => {
    const onSaved = vi.fn(() => expect(window.sessionStorage.getItem(KEPT_DRAFT_KEY)).toBeNull());
    stub();
    render(<PlaybookDraft dealType="" onSaved={onSaved} />);
    await screen.findByText(/A draft reads 6 won and 2 lost deals/);
    fireEvent.click(draftButton());
    await screen.findByDisplayValue("Economic buyer");
    expect(window.sessionStorage.getItem(KEPT_DRAFT_KEY)).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Use as our playbook" }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
  });
  it("a kept draft older than a day is not brought back", () => {
    const shown = { ...DRAFT.draft, sample: DRAFT.sample, writtenAt: DRAFT.writtenAt };
    window.sessionStorage.setItem(KEPT_DRAFT_KEY, JSON.stringify({ draft: shown, name: "x", at: Date.now() - 25 * 60 * 60 * 1000 }));
    expect(readKeptDraft()).toBeNull();
    window.sessionStorage.setItem(KEPT_DRAFT_KEY, JSON.stringify({ draft: shown, name: "x", at: Date.now() - 23 * 60 * 60 * 1000 }));
    expect(readKeptDraft()?.name).toBe("x");
    window.sessionStorage.setItem(KEPT_DRAFT_KEY, "{not json");
    expect(readKeptDraft()).toBeNull();
  });
  it("with a deal type chosen, says the draft reads deals of every type", async () => {
    stub();
    render(<PlaybookDraft dealType="renewal" onSaved={() => {}} />);
    expect(await screen.findByText(/The draft reads won and lost deals of every type, not only Renewal deals; it is saved as the playbook for Renewal deals\./)).toBeTruthy();
  });
});

describe("the board's playbook picker with a kept draft (round 59)", () => {
  const deal = { id: "a", repId: "r", name: "Alpha", status: "open" as const, stageLabel: null, amount: 100, closeDate: null, nextCallDate: null, lastCallAt: null, createdAt: "2026-12-01T00:00:00Z", nextTodo: null };
  it("reopens with the draft open and in sight, and the playbook read fresh", async () => {
    const posts = stub();
    const r = render(<DealBoard deals={[deal]} stages={[]} canEditStages onStagesSaved={() => {}} onOpen={() => {}} repName={null} today="2026-12-26" />);
    const pb = () => screen.getByRole("button", { name: /Playbook/ });
    fireEvent.click(pb());
    await screen.findByText(/Now: BANT/);
    const details = screen.getByText("Draft from our won deals", { selector: "summary" }).closest("details")!;
    expect(details.open).toBe(false);
    details.open = true;
    fireEvent(details, new Event("toggle"));
    await screen.findByText(/A draft reads 6 won and 2 lost deals/);
    fireEvent.click(draftButton());
    await screen.findByDisplayValue("Economic buyer");
    fireEvent.click(pb());
    expect(screen.queryByDisplayValue("Economic buyer")).toBeNull();
    r.unmount();
    render(<DealBoard deals={[deal]} stages={[]} canEditStages onStagesSaved={() => {}} onOpen={() => {}} repName={null} today="2026-12-26" />);
    fireEvent.click(screen.getByRole("button", { name: /Playbook/ }));
    expect(await screen.findByDisplayValue("Economic buyer")).toBeTruthy();
    expect(screen.getByText("Draft from our won deals", { selector: "summary" }).closest("details")!.open).toBe(true);
    expect(posts).toHaveLength(1);
  });
});
