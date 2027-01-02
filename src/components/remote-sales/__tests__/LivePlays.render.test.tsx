// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, waitFor, fireEvent } from "@testing-library/react";
import { LivePlays } from "../LivePlays";

/** The live play guide (gap C-AI-48, 2027-01-02): ticks as the rep says each message; a smart message stays a reminder. */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const plays = {
  available: true,
  plays: [
    {
      id: "p1",
      name: "Spring bundle",
      why: "New pricing this month",
      messages: [
        { id: "t1", name: "Bundle", kind: "keyword", phrases: ["spring bundle"], side: "rep" },
        { id: "t2", name: "Next step", kind: "smart", phrases: [], side: "any" },
      ],
    },
  ],
};
const answer = (body: unknown, status = 200) => vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body), { status })));

describe("LivePlays", () => {
  it("shows the play and ticks a message once the rep says it", async () => {
    answer(plays);
    const { rerender } = render(<LivePlays turns={[]} />);
    await screen.findByText(/Play: Spring bundle/);
    // Only the keyword message can tick live (supervisor round 74): the smart one is counted after the call.
    expect(screen.getByText(/0 of 1 said · 1 counted after the call/)).toBeTruthy();
    expect(screen.getByText("New pricing this month")).toBeTruthy();
    rerender(<LivePlays turns={[{ speaker: "agent", text: "Let me tell you about the Spring Bundle." }]} />);
    expect(screen.getByText(/1 of 1 said/)).toBeTruthy();
    expect(screen.getAllByText("said").length).toBe(1);
  });
  it("says a smart message is counted after the call", async () => {
    answer(plays);
    render(<LivePlays turns={[]} />);
    await screen.findByText(/Play: Spring bundle/);
    expect(screen.getByText("(counted after the call)")).toBeTruthy();
  });
  it("shows nothing when no play is on", async () => {
    answer({ available: true, plays: [] });
    const { container } = render(<LivePlays turns={[]} />);
    await waitFor(() => expect(vi.mocked(fetch)).toHaveBeenCalled());
    expect(container.textContent).toBe("");
  });
  it("a failed read says so, and Try again reads once more", async () => {
    answer({ error: "boom" }, 500);
    render(<LivePlays turns={[]} />);
    await screen.findByText(/couldn.t be loaded/);
    answer(plays);
    fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
    await screen.findByText(/Play: Spring bundle/);
  });
});
