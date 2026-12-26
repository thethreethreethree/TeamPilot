// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { KEPT_DRAFT_KEY, OLD_KEPT_DRAFT_KEY, PlaybookDraft, readKeptDraft } from "../PlaybookDraft";

/** Supervisor round 62: discarding (or using) the draft also forgets one left under the previous key, so it never comes back. */
afterEach(() => {
  window.sessionStorage.clear();
  cleanup();
  vi.unstubAllGlobals();
});
const SHOWN = { elements: [{ letter: "EB", name: "Economic buyer", question: "Who signs?", established: "", won: 4, lost: 1, cites: [] }], failures: [], sample: { won: 6, lost: 2, calls: 8 }, writtenAt: "2026-12-26T10:00:00Z" };
function stub() {
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
    const url = String(u);
    if (url === "/api/coach/remote/playbooks/draft" && (init?.method ?? "GET") === "GET") return new Response(JSON.stringify({ sample: { won: 6, lost: 2, calls: 8 }, minWon: 5, canDraft: true }));
    return new Response(JSON.stringify({ playbook: { key: "bant", name: "BANT", elements: [] }, byType: {}, builtIns: {} }));
  }));
}

describe("an old-key playbook draft after Discard (supervisor round 62)", () => {
  it("is forgotten with the current one", async () => {
    window.sessionStorage.setItem(KEPT_DRAFT_KEY, JSON.stringify({ draft: SHOWN, name: "Current", at: Date.now() }));
    stub();
    render(<PlaybookDraft dealType="" onSaved={() => {}} />);
    await screen.findByDisplayValue("Economic buyer");
    window.sessionStorage.setItem(OLD_KEPT_DRAFT_KEY, JSON.stringify({ draft: SHOWN, name: "Old", at: Date.now() }));
    fireEvent.click(screen.getByRole("button", { name: /Discard this draft/ }));
    await waitFor(() => expect(window.sessionStorage.getItem(KEPT_DRAFT_KEY)).toBeNull());
    expect(window.sessionStorage.getItem(OLD_KEPT_DRAFT_KEY)).toBeNull();
    expect(readKeptDraft()).toBeNull();
  });
});
