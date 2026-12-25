// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

/**
 * Round 32: the KPI quota box closed on the first Escape and threw the typed target away. Now the first Escape after
 * an edit keeps it and says so; a second one cancels; Cancel still cancels at once.
 */
import KpiAnalyticsPage from "../page";

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string) => {
      const json = (body: unknown, status = 200) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body), text: () => Promise.resolve(JSON.stringify(body)) });
      if (url.startsWith("/api/coach/kpi/me")) return json({ sessionCount: 0, minSessions: 5, metrics: {}, sessions: {}, periodDays: null, scope: "self", team: null, canPool: false });
      if (url.startsWith("/api/coach/kpi/team")) return json({ agents: [{ agentId: "r1", name: "Rae", sessionCount: 2, conversionRate: { value: null, sampleSize: 0 }, relianceReduction: { value: null, sampleSize: 0 } }], monthlyQuotaTarget: 8 });
      return json({}, 500);
    }),
  );
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

async function openQuota() {
  render(<KpiAnalyticsPage />);
  fireEvent.click(await screen.findByRole("button", { name: "Edit" }, { timeout: 8000 }));
  return screen.getByLabelText(/Monthly deals-won target per rep/) as HTMLInputElement;
}

describe("KPI quota and Escape", () => {
  it("the first Escape after an edit keeps the typed target and says so; the second cancels", async () => {
    const box = await openQuota();
    fireEvent.change(box, { target: { value: "12" } });
    fireEvent.keyDown(box, { key: "Escape" });
    expect((screen.getByLabelText(/Monthly deals-won target per rep/) as HTMLInputElement).value).toBe("12");
    expect(screen.getByText("Not saved yet: press Save to keep it, or Escape again to cancel it.").getAttribute("role")).toBe("status");
    fireEvent.keyDown(box, { key: "Escape" });
    expect(screen.queryByLabelText(/Monthly deals-won target per rep/)).toBeNull();
  });

  it("an Escape with the target unchanged closes at once, and a held-down Escape is ignored", async () => {
    let box = await openQuota();
    fireEvent.keyDown(box, { key: "Escape", repeat: true });
    expect(screen.getByLabelText(/Monthly deals-won target per rep/)).toBeTruthy();
    fireEvent.keyDown(box, { key: "Escape" });
    expect(screen.queryByLabelText(/Monthly deals-won target per rep/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    box = screen.getByLabelText(/Monthly deals-won target per rep/) as HTMLInputElement;
    fireEvent.change(box, { target: { value: "3" } });
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByLabelText(/Monthly deals-won target per rep/)).toBeNull();
  });

  // Cross-exam round 34 survivors (KPI composing, typingReleases).
  it("an Escape that ends a composition (another language's keyboard) does nothing", async () => {
    const box = await openQuota();
    fireEvent.change(box, { target: { value: "12" } });
    fireEvent.keyDown(box, { key: "Escape", isComposing: true });
    expect(screen.getByLabelText(/Monthly deals-won target per rep/)).toBeTruthy();
    expect(screen.queryByText(/Not saved yet/)).toBeNull();
  });
  it("typing after the first Escape starts over: the next Escape only warns again", async () => {
    const box = await openQuota();
    fireEvent.change(box, { target: { value: "12" } });
    fireEvent.keyDown(box, { key: "Escape" });
    fireEvent.change(box, { target: { value: "15" } });
    expect(screen.queryByText(/Not saved yet/)).toBeNull();
    fireEvent.keyDown(box, { key: "Escape" });
    expect((screen.getByLabelText(/Monthly deals-won target per rep/) as HTMLInputElement).value).toBe("15");
    expect(screen.getByText(/Not saved yet/)).toBeTruthy();
  });
});
