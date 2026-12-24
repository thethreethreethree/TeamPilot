// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import AiCostPage from "../page";

/** 2026-12-24 sweep: the entered-prices line said to reload the page; it now has Try again, which reads them again. */
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const wire = { day: "2026-12-16", capped: false, companyNames: {}, report: { calls: 0, pricedUsd: 0, unpricedCalls: 0, sessions: [], companies: [], engines: [], missingPrices: [] } };

describe("AI cost entered prices", () => {
  it("Try again reads the prices and lists them", async () => {
    let down = true;
    vi.stubGlobal("fetch", vi.fn(async (url: string) =>
      String(url).includes("/prices")
        ? new Response(JSON.stringify({ prices: [{ provider: "openai", model: "m1", unit: "input_token", usd_per_unit: 0.000001, effective_from: "2026-12-01" }] }), { status: down ? 500 : 200 })
        : new Response(JSON.stringify(wire), { status: 200 })));
    render(<AiCostPage />);
    const line = (await screen.findByText(/Couldn't load the prices already entered/)).closest('[role="alert"]') as HTMLElement;
    expect(line.textContent).not.toMatch(/Reload/);
    down = false;
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/openai · m1/)).toBeTruthy();
    expect(screen.queryByText(/Couldn't load the prices/)).toBeNull();
  });
});
