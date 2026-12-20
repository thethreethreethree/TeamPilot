// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, waitFor } from "@testing-library/react";
import { FeedbackRequest } from "../FeedbackRequest";
import { FeedbackMark } from "../FeedbackMark";

/**
 * Review 2026-12-21: a failed read made both panels vanish, taking the rep's "Ask for feedback" and the manager's
 * "Mark coached in person" with them and saying nothing. A 5xx or a network failure is said; a 401/403 stays silent.
 */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const answer = (status: number) => vi.stubGlobal("fetch", vi.fn(async () => ({ ok: status < 400, status, json: async () => ({}) })));

describe("feedback panels when their read fails", () => {
  it("a 500 is said on both panels", async () => {
    answer(500);
    render(<><FeedbackRequest sessionId="s1" /><FeedbackMark sessionId="s1" /></>);
    await waitFor(() => expect(screen.getAllByRole("alert")).toHaveLength(2));
    expect(screen.getByText(/Couldn.t load feedback requests/)).toBeTruthy();
    expect(screen.getByText(/Couldn.t load in-person feedback/)).toBeTruthy();
  });
  it("a network failure is said too", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    render(<FeedbackRequest sessionId="s1" />);
    expect(await screen.findByRole("alert")).toBeTruthy();
  });
  it("a refusal (403) stays silent", async () => {
    answer(403);
    const { container } = render(<><FeedbackRequest sessionId="s1" /><FeedbackMark sessionId="s1" /></>);
    await new Promise((r) => setTimeout(r, 20));
    expect(container.textContent).toBe("");
  });
});
