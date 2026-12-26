// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { DealBrief, NOT_ON_DEAL, STEP_NOT_ON_DEAL } from "../DealBrief";

/** cx57 (kills R07; PASSES on the code as written): holding one step whose to-do wasn't put on the deal holds only that step. */
const BRIEF = {
  standing: "Waiting on the CFO.",
  happened: [],
  risks: [],
  next: [
    { text: "Send the pricing sheet.", cites: [{ sessionId: "s1", seq: 9, atMs: null }] },
    { text: "Book the security review.", cites: [{ sessionId: "s1", seq: 12, atMs: null }] },
  ],
};
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const json = (body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));

describe("cx57: brief step hold is per step", () => {
  it("the other step still offers Add", async () => {
    vi.stubGlobal("fetch", vi.fn((url: string) => {
      if (url.includes("/brief/steps")) return json({ steps: {} });
      if (url.includes("/brief")) return json({ available: true, brief: BRIEF, briefId: 7, steps: {}, callDates: { s1: new Date().toISOString() }, createdAt: "2026-12-20T10:00:00Z", stale: false });
      return json({});
    }));
    const addTodo = vi.fn(async (_t: string) => NOT_ON_DEAL);
    render(<DealBrief dealId="p1" addTodo={addTodo} />);
    const adds = await screen.findAllByRole("button", { name: /Add as to-do/ });
    expect(adds).toHaveLength(2);
    fireEvent.click(adds[1]!);
    await waitFor(() => expect(screen.getByText(STEP_NOT_ON_DEAL)).toBeTruthy());
    const left = screen.getAllByRole("button", { name: /Add as to-do/ });
    expect(left).toHaveLength(1);
    fireEvent.click(left[0]!); // the one left is the first step's
    await waitFor(() => expect(addTodo).toHaveBeenCalledTimes(2));
    expect(addTodo.mock.calls[1]![0]).toBe("Send the pricing sheet.");
  });
});
