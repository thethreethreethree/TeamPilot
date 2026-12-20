// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { PracticeFollowUp } from "../PracticeFollowUp";

/** The follow-up chat sends at most the route's 10 earlier turns, so the 12th question is answered (review 2026-12-20). */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("PracticeFollowUp", () => {
  it("the 12th question sends only the last 10 turns and is answered", async () => {
    const bodies: Array<{ history: unknown[] }> = [];
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init: { body: string }) => {
      const b = JSON.parse(init.body) as { history: unknown[] };
      bodies.push(b);
      return new Response(JSON.stringify(b.history.length > 10 ? { error: "history: too big" } : { answer: `Answer ${bodies.length}` }), { status: b.history.length > 10 ? 400 : 200 });
    }));
    render(<PracticeFollowUp messages={[{ role: "rep", text: "Hi" }]} focus={null} reviewSummary="" />);
    const box = screen.getByLabelText("Question for the coach");
    for (let n = 1; n <= 12; n++) {
      fireEvent.change(box, { target: { value: `Question ${n}?` } });
      fireEvent.click(screen.getByRole("button", { name: "Ask" }));
      await screen.findByText(`Answer ${n}`);
    }
    expect(bodies.at(-1)!.history).toHaveLength(10);
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  });
});
