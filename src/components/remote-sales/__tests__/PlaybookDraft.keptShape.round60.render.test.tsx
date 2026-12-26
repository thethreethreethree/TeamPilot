// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { KEPT_DRAFT_KEY, PlaybookDraft, isShown, readKeptDraft } from "../PlaybookDraft";
import { hasUnsentTyping, trackTyping } from "@/lib/ui/unsentTyping";

/**
 * Cross-exam round 60: a kept draft of another shape is dropped, not restored into a picker that then breaks; the key
 * carries a version; and an edited draft that is kept does not hold the automatic update through its typed boxes.
 */
let stop: (() => void) | null = null;
afterEach(() => {
  stop?.();
  stop = null;
  window.sessionStorage.clear();
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
const SHOWN = {
  elements: [{ letter: "EB", name: "Economic buyer", question: "Who signs?", established: "", won: 4, lost: 1, cites: [{ sessionId: "s1", seq: 3, atMs: null }] }],
  failures: [{ text: "No date.", lost: 1, cites: [] }],
  sample: { won: 6, lost: 2, calls: 8 },
  writtenAt: "2026-12-26T10:00:00Z",
};
const keep = (draft: unknown) => window.sessionStorage.setItem(KEPT_DRAFT_KEY, JSON.stringify({ draft, name: "x", at: Date.now() }));

describe("kept draft shape (round 60)", () => {
  it("the key carries a version", () => {
    expect(KEPT_DRAFT_KEY).toBe("rss.playbook.draft.v1");
  });
  it("a whole draft is restored", () => {
    keep(SHOWN);
    expect(readKeptDraft()?.draft.elements[0]?.name).toBe("Economic buyer");
  });
  it("each missing or wrong field drops it", () => {
    const bad: unknown[] = [
      { ...SHOWN, sample: undefined },
      { ...SHOWN, failures: undefined },
      { ...SHOWN, writtenAt: 5 },
      { ...SHOWN, elements: [] },
      { ...SHOWN, elements: [{ ...SHOWN.elements[0], question: undefined }] },
      { ...SHOWN, elements: [{ ...SHOWN.elements[0], won: "4" }] },
      { ...SHOWN, elements: [{ ...SHOWN.elements[0], established: null }] },
      { ...SHOWN, elements: [{ ...SHOWN.elements[0], cites: [{ sessionId: "s1", seq: "3", atMs: null }] }] },
      { ...SHOWN, elements: [{ ...SHOWN.elements[0], cites: [{ sessionId: "s1", seq: 3, atMs: "x" }] }] },
      { ...SHOWN, failures: [{ text: "x", lost: 1 }] },
      { ...SHOWN, sample: { won: 6, lost: 2 } },
      null,
    ];
    for (const d of bad) {
      expect(isShown(d), JSON.stringify(d)).toBe(false);
      keep(d);
      expect(readKeptDraft()).toBeNull();
    }
  });
  it("an old-shape draft does not break the picker: it opens on the free read", async () => {
    keep({ elements: [{ letter: "B", name: "Budget", question: "?" }] });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ sample: { won: 6, lost: 2, calls: 8 }, minWon: 5, canDraft: true }))));
    render(<PlaybookDraft dealType="" onSaved={() => {}} />);
    expect(await screen.findByText(/A draft reads 6 won and 2 lost deals/)).toBeTruthy();
  });
  it("an edited draft that is kept does not hold the update; its line says it is kept", async () => {
    stop = trackTyping();
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) =>
      String(u) === "/api/coach/remote/playbooks/draft" && init?.method === "POST"
        ? new Response(JSON.stringify({ draft: { elements: SHOWN.elements, failures: [] }, sample: SHOWN.sample, writtenAt: SHOWN.writtenAt }))
        : new Response(JSON.stringify({ sample: { won: 6, lost: 2, calls: 8 }, minWon: 5, canDraft: true }))));
    render(<PlaybookDraft dealType="" onSaved={() => {}} />);
    await screen.findByText(/A draft reads 6 won and 2 lost deals/);
    fireEvent.click(screen.getByRole("button", { name: "Draft from our won deals" }));
    const box = (await screen.findByDisplayValue("Economic buyer")) as HTMLInputElement;
    expect(screen.getByText(/not set yet: kept in this browser tab for a day, until you use it or discard it/)).toBeTruthy();
    fireEvent.focusIn(box);
    fireEvent.input(box, { target: { value: "Who signs" } });
    await waitFor(() => expect(readKeptDraft()?.draft.elements[0]?.name).toBe("Who signs"));
    expect(hasUnsentTyping()).toBe(false);
  });
  it("an edited draft that storage refused holds the update", async () => {
    stop = trackTyping();
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("quota"); });
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) =>
      String(u) === "/api/coach/remote/playbooks/draft" && init?.method === "POST"
        ? new Response(JSON.stringify({ draft: { elements: SHOWN.elements, failures: [] }, sample: SHOWN.sample, writtenAt: SHOWN.writtenAt }))
        : new Response(JSON.stringify({ sample: { won: 6, lost: 2, calls: 8 }, minWon: 5, canDraft: true }))));
    render(<PlaybookDraft dealType="" onSaved={() => {}} />);
    await screen.findByText(/A draft reads 6 won and 2 lost deals/);
    fireEvent.click(screen.getByRole("button", { name: "Draft from our won deals" }));
    await screen.findByDisplayValue("Economic buyer");
    await waitFor(() => expect(hasUnsentTyping()).toBe(true));
  });
});
