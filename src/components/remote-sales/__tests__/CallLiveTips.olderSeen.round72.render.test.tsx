// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, waitFor, fireEvent } from "@testing-library/react";
import { CallLiveTips, type LiveTip } from "../CallLiveTips";

/**
 * Supervisor round 72: a rep's tab open across the update kept the tips it had dismissed as the highest id seen
 * (elostate:live-tip-seen:<call>). The new page keeps a set under a new key, so those tips popped up again. The old mark
 * is read once: tips at or below it stay dismissed, newer ones show.
 */
beforeEach(() => sessionStorage.clear());
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const tip = (id: number): LiveTip => ({ id, at: "2027-01-02T10:00:00Z", text: `Tip ${id}`, key: null, you: false, name: "Mara Manager" });

describe("supervisor round 72: tips dismissed before the update", () => {
  it("stay dismissed; a newer tip shows", async () => {
    sessionStorage.setItem("elostate:live-tip-seen:s1", "11");
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ tips: [tip(10), tip(11), tip(12)] }))));
    render(<CallLiveTips sessionId="s1" live isRep />);
    await waitFor(() => expect(screen.getByRole("status", { name: "New tip" }).textContent).toMatch(/Tip 12/));
    expect(screen.getByRole("status", { name: "New tip" }).textContent).not.toMatch(/Tip 1[01]/);
  });
  it("with every tip at or below the old mark, no card shows", async () => {
    sessionStorage.setItem("elostate:live-tip-seen:s1", "11");
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ tips: [tip(10), tip(11)] }))));
    render(<CallLiveTips sessionId="s1" live isRep />);
    await waitFor(() => expect(screen.getAllByText("Tip 11").length).toBeGreaterThan(0));
    expect(screen.queryByRole("status", { name: "New tip" })).toBeNull();
  });
  it("keeps only the newest 200 dismissed ids (cross-exam round 72)", async () => {
    sessionStorage.setItem("elostate:live-tip-dismissed:s1", JSON.stringify(Array.from({ length: 250 }, (_, i) => i + 1)));
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ tips: [tip(300)] }))));
    render(<CallLiveTips sessionId="s1" live isRep />);
    await waitFor(() => expect(screen.getByRole("status", { name: "New tip" }).textContent).toMatch(/Tip 300/));
    fireEvent.click(screen.getByRole("button", { name: "Got it" }));
    const kept = JSON.parse(sessionStorage.getItem("elostate:live-tip-dismissed:s1") ?? "[]") as number[];
    expect(kept).toHaveLength(200);
    expect(kept[kept.length - 1]).toBe(300);
    expect(kept[0]).toBe(52);
  });
});
