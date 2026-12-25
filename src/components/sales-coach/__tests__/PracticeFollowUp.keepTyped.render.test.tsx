// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, act } from "@testing-library/react";
import { PracticeFollowUp } from "../PracticeFollowUp";

/** A follow-up typed while the coach answered was wiped when the answer came (sweep 2026-12-25). */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("PracticeFollowUp: what was typed while it answered", () => {
  it("keeps a follow-up typed during the answer, and clears a box still holding the question asked", async () => {
    let release = () => {};
    vi.stubGlobal("fetch", vi.fn(async () => {
      await new Promise<void>((r) => { release = r; });
      return new Response(JSON.stringify({ answer: "Name the price earlier." }));
    }));
    render(<PracticeFollowUp messages={[{ role: "rep", text: "Hi" }]} focus={null} reviewSummary="" />);
    const box = () => screen.getByLabelText("Question for the coach") as HTMLInputElement;
    fireEvent.change(box(), { target: { value: "What about price?" } });
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    fireEvent.change(box(), { target: { value: "And the close?" } });
    await act(async () => { release(); });
    expect(await screen.findByText("Name the price earlier.")).toBeTruthy();
    expect(box().value).toBe("And the close?");

    fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    await act(async () => { release(); });
    await screen.findByText("You: And the close?");
    expect(box().value).toBe("");
  });
});
