// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { DealBrief, NOT_ON_DEAL, STEP_NOT_ON_DEAL } from "../DealBrief";

/**
 * cx57 proof: d4f8e8ab3 says a to-do "made but not put on its deal ... is never offered again on the deal brief". The
 * brief holds that step only in BriefPanel's own state (notOnDeal, a useState Set): nothing is written to the server or
 * the browser, and the steps read still says "open" (the step was never recorded as added, and the task is not on the
 * deal). So closing the deal and opening it again (a new mount) offers "Add as to-do" on the same step, and a second
 * press makes a second task the deal can't show. Today's suggested to-dos keep their hold in localStorage; the brief
 * doesn't. FAILS today.
 */
const BRIEF = {
  standing: "Waiting on the CFO.",
  happened: [],
  risks: [],
  next: [{ text: "Send the pricing sheet.", cites: [{ sessionId: "s1", seq: 9, atMs: null }] }],
};
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }));
function stubServer() {
  vi.stubGlobal("fetch", vi.fn((url: string) => {
    if (url.includes("/brief/steps")) return json({ steps: {} }); // nothing recorded: the step is open on the server
    if (url.includes("/brief")) return json({ available: true, brief: BRIEF, briefId: 7, steps: {}, callDates: { s1: new Date().toISOString() }, createdAt: "2026-12-20T10:00:00Z", stale: false });
    return json({});
  }));
}

describe("cx57: a brief step whose to-do was made but not put on the deal", () => {
  it("is still held after the deal is closed and opened again", async () => {
    stubServer();
    const addTodo = vi.fn(async () => NOT_ON_DEAL);
    const first = render(<DealBrief dealId="p1" addTodo={addTodo} />);
    fireEvent.click(await screen.findByRole("button", { name: /Add as to-do/ }));
    await waitFor(() => expect(screen.getByText(STEP_NOT_ON_DEAL)).toBeTruthy()); // held on this mount (round 56)
    first.unmount(); // the deal panel is closed

    render(<DealBrief dealId="p1" addTodo={addTodo} />); // ...and opened again
    await screen.findByText("Send the pricing sheet.");
    // The step must not invite a second task.
    expect(screen.queryByRole("button", { name: /Add as to-do/ })).toBeNull();
  });
});
