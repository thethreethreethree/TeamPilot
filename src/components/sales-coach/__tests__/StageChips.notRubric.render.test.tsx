// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, cleanup, act, screen } from "@testing-library/react";
import { StageChips } from "../StageChips";

/**
 * Supervisor 2026-12-20: a call started without the rubric (0565) is never scored, so the chips sat on "Scoring · now"
 * forever. Its finished state is one neutral chip, it stops checking, and Macro Mode hides it like a scored call.
 */
const wire = { remote: true, state: "not_scored", failure: null, notRubric: true, chips: [] };

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function flush() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

describe("StageChips — a call coached without the rubric", () => {
  it("says it was coached, not scored, never 'now', and stops checking", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(async () => ({ ok: true, json: async () => wire }));
    vi.stubGlobal("fetch", fetchMock);
    render(<StageChips sessionId="s1" />);
    await flush();
    expect(screen.getByRole("status").textContent).toContain("Coached, not scored");
    expect(document.body.textContent).not.toContain("now");
    await act(async () => { vi.advanceTimersByTime(30_000); });
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it("Macro Mode hides it as a finished call", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => wire })));
    const { container } = render(<StageChips sessionId="s1" hideWhenReady />);
    await flush();
    expect(container.textContent).toBe("");
  });
});
