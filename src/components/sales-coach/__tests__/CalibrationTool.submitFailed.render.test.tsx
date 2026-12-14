// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/** Calibration (review 2026-12-15): a refused submit used to leave the form as it was with no word. */
const toastError = vi.fn();
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ error: toastError, success: vi.fn(), info: vi.fn() }) }));
import { CalibrationTool } from "../CalibrationTool";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  toastError.mockReset();
});

describe("Calibration submit", () => {
  it("a refused submit says the scores weren't saved", async () => {
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) =>
      init?.method === "POST"
        ? new Response(JSON.stringify({ error: "That call was already calibrated." }), { status: 409 })
        : new Response(JSON.stringify({ report: { rows: [], pairs: 0 }, scored: 0, pool: 3, next: { sessionId: "s1", transcript: "Rep: hi" } })),
    ));
    render(<CalibrationTool />);
    const buttons = await screen.findAllByRole("button");
    const submit = buttons.find((b) => /submit|score|save/i.test(b.textContent ?? ""));
    expect(submit).toBeTruthy();
    fireEvent.click(submit!);
    await waitFor(() => expect(toastError).toHaveBeenCalledWith("Your scores weren't saved", "That call was already calibrated."));
  });
});
