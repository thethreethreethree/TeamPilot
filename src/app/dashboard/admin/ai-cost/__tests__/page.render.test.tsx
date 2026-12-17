// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import AiCostPage from "../page";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const wire = {
  day: "2026-12-16",
  capped: false,
  companyNames: {},
  report: { calls: 0, pricedUsd: 0, unpricedCalls: 0, sessions: [], companies: [], engines: [], missingPrices: [] },
};

function stub(pricesStatus: number) {
  vi.stubGlobal("fetch", vi.fn(async (url: string) =>
    String(url).includes("/prices")
      ? new Response(JSON.stringify({ prices: [{ provider: "openai", model: "m1", unit: "input_token", usd_per_unit: 0.000001, effective_from: "2026-12-01" }] }), { status: pricesStatus })
      : new Response(JSON.stringify(wire), { status: 200 })));
}

describe("AI cost price list", () => {
  it("says the entered prices failed to load instead of hiding the list", async () => {
    stub(500);
    render(<AiCostPage />);
    expect(await screen.findByText(/Couldn't load the prices already entered/)).toBeTruthy();
  });

  it("loaded prices show with no warning", async () => {
    stub(200);
    render(<AiCostPage />);
    expect(await screen.findByText(/openai · m1/)).toBeTruthy();
    expect(screen.queryByText(/Couldn't load the prices/)).toBeNull();
  });
});
