// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, cleanup, act, screen } from "@testing-library/react";
import { StageChips } from "../StageChips";

/**
 * Supervisor 2026-12-20: a call started without the rubric (0565) is never scored, so the chips sat on "Scoring · now"
 * forever. Its finished state is one neutral chip, it stops checking, and Macro Mode hides it like a scored call.
 */
const wire = { remote: true, state: "not_scored", failure: null, notRubric: true, coached: true, chips: [] };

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
  it("before its coaching is stored it says it is being prepared, keeps checking, and turns to Coached when it lands (supervisor 2026-12-20)", async () => {
    vi.useFakeTimers();
    let coached = false;
    const fetchMock = vi.fn(async () => ({ ok: true, json: async () => ({ ...wire, coached }) }));
    vi.stubGlobal("fetch", fetchMock);
    const onChange = vi.fn();
    render(<StageChips sessionId="s1" onChange={onChange} />);
    await flush();
    const text = screen.getByRole("status").textContent ?? "";
    expect(text).toContain("Coaching on what was said is being prepared");
    expect(text).not.toContain("Coached");
    expect(document.body.textContent).not.toContain("now");
    coached = true;
    await act(async () => { vi.advanceTimersByTime(20_000); });
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("status").textContent).toContain("Coached, not scored");
    expect(onChange).toHaveBeenCalledTimes(1);
    // Coached is final: no more checking.
    await act(async () => { vi.advanceTimersByTime(60_000); });
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
  it("stops checking after ten minutes if the coaching never lands", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(async () => ({ ok: true, json: async () => ({ ...wire, coached: false }) }));
    vi.stubGlobal("fetch", fetchMock);
    render(<StageChips sessionId="s1" />);
    await flush();
    for (let i = 0; i < 40; i += 1) {
      await act(async () => { vi.advanceTimersByTime(20_000); });
      await flush();
    }
    expect(fetchMock).toHaveBeenCalledTimes(31);
  });
  it("Macro Mode hides it as a finished call", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => wire })));
    const { container } = render(<StageChips sessionId="s1" hideWhenReady />);
    await flush();
    expect(container.textContent).toBe("");
  });
});
