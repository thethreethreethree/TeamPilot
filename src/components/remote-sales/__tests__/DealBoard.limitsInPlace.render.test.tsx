// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { DEFAULT_RISK_LIMITS } from "@/lib/coach/remote/dealRisk";

/**
 * Saving the warning limits used to reload the whole board (founder 2026-12-24: "revise all similar faulty
 * structure"), which threw away the filters, a half-typed view name and any other editor's unsaved edits. Now the
 * board reads the new limits in place, and a save with no answer says it may or may not have landed.
 */
const reload = vi.fn();
const realLocation = window.location;
beforeEach(() => {
  Object.defineProperty(window, "location", { value: { ...realLocation, reload }, configurable: true });
  reload.mockClear();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  Object.defineProperty(window, "location", { value: realLocation, configurable: true });
});
const ok = (body: unknown) => new Response(JSON.stringify(body));
// Alpha's last call was 15 days before today: quiet under a 10-day limit, not under the standard 21.
const alpha = { id: "a", repId: "r", name: "Alpha", status: "open" as const, stageLabel: null, amount: 100, closeDate: null, nextCallDate: "2027-01-10", lastCallAt: "2026-12-09T12:00:00Z", createdAt: "2026-11-01T00:00:00Z", nextTodo: null };
const props = { deals: [alpha], stages: [], canEditStages: true, onStagesSaved: () => {}, onOpen: () => {}, repName: null, today: "2026-12-24" };

describe("DealBoard: saving the warning limits keeps the board", () => {
  it("reads the new limits in place; a typed view name stays and nothing reloads", async () => {
    let quietDays = DEFAULT_RISK_LIMITS.quietDays;
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
      const url = String(u);
      if (url.includes("deal-warning-limits/outcomes")) return ok({ deals: 0, won: 0, rows: [] });
      if (url.includes("deal-warning-limits")) {
        if (init?.method === "POST") {
          quietDays = (JSON.parse(String(init.body)) as { quietDays: number }).quietDays;
          return ok({ ok: true });
        }
        return ok({ limits: { ...DEFAULT_RISK_LIMITS, quietDays } });
      }
      return ok({});
    }));
    const { DealBoard } = await import("../DealBoard");
    render(<DealBoard {...props} />);
    await screen.findByText("Alpha");
    const name = screen.getByLabelText("View name") as HTMLInputElement;
    fireEvent.change(name, { target: { value: "Quiet ones" } });
    const quietAt = (n: number) => document.querySelector(`[title*="No call or reply in ${n}+ days"]`);
    expect(quietAt(10)).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /Warning limits/ }));
    const quiet = (await screen.findByLabelText(/Gone quiet: no call in \(days\)/)) as HTMLInputElement;
    await vi.waitFor(() => expect(quiet.value).toBe(String(DEFAULT_RISK_LIMITS.quietDays)));
    fireEvent.change(quiet, { target: { value: "10" } });
    fireEvent.click(screen.getByRole("button", { name: "Save limits" }));

    await vi.waitFor(() => expect(screen.queryByRole("region", { name: "Warning limits" })).toBeNull());
    // The board judges Alpha at the new limit without a reload…
    await vi.waitFor(() => expect(quietAt(10)).not.toBeNull());
    expect(reload).not.toHaveBeenCalled();
    // …and what was typed elsewhere on it is still there.
    expect((screen.getByLabelText("View name") as HTMLInputElement).value).toBe("Quiet ones");
  });

  it("a save with no answer says it may or may not have saved, and keeps the editor open", async () => {
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
      if (String(u).includes("deal-warning-limits") && init?.method === "POST") throw new TypeError("Failed to fetch");
      if (String(u).includes("deal-warning-limits")) return ok({ limits: DEFAULT_RISK_LIMITS });
      return ok({});
    }));
    const { WarningLimitsEditor } = await import("../WarningLimitsEditor");
    const onSaved = vi.fn();
    render(<WarningLimitsEditor onSaved={onSaved} />);
    const quiet = (await screen.findByLabelText(/Gone quiet: no call in \(days\)/)) as HTMLInputElement;
    await vi.waitFor(() => expect(quiet.value).toBe(String(DEFAULT_RISK_LIMITS.quietDays)));
    fireEvent.change(quiet, { target: { value: "10" } });
    fireEvent.click(screen.getByRole("button", { name: "Save limits" }));
    expect(await screen.findByText(/may or may not have saved\. Saving again is safe/)).toBeTruthy();
    expect(screen.queryByText(/Nothing changed/)).toBeNull();
    expect(onSaved).not.toHaveBeenCalled();
    expect(quiet.value).toBe("10");
  });
});
