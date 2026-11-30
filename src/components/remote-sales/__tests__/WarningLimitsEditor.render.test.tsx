// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { WarningLimitsEditor } from "../WarningLimitsEditor";
import { DEFAULT_RISK_LIMITS } from "@/lib/coach/remote/dealRisk";

/** Warning limits (0407): shows the company's limits with the standard beside each; out of range can't be saved; a failed load says so. */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
describe("WarningLimitsEditor", () => {
  it("shows the limits and the standard; an out-of-range value disables Save", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ limits: { ...DEFAULT_RISK_LIMITS, quietDays: 10 } }))));
    render(<WarningLimitsEditor onSaved={() => {}} />);
    const quiet = (await screen.findByLabelText(/Gone quiet: no call in \(days\)/)) as HTMLInputElement;
    expect(quiet.value).toBe("10");
    expect(screen.getAllByText(/standard 21/).length).toBeGreaterThan(0);
    fireEvent.change(quiet, { target: { value: "0" } });
    expect((screen.getByRole("button", { name: "Save limits" }) as HTMLButtonElement).disabled).toBe(true);
    // A cleared box isn't 0 — even for the one limit whose range starts at 0.
    fireEvent.change(quiet, { target: { value: "10" } });
    fireEvent.change(screen.getByLabelText(/once the deal has been open \(days\)/), { target: { value: "" } });
    expect((screen.getByRole("button", { name: "Save limits" }) as HTMLButtonElement).disabled).toBe(true);
  });
  it("a failed load says so", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 500 })));
    render(<WarningLimitsEditor onSaved={() => {}} />);
    expect(await screen.findByText(/Couldn.t load the warning limits/)).toBeTruthy();
  });
});
