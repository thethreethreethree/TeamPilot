// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import AiCostPage from "../page";
import { MAY_HAVE_GONE_THROUGH } from "@/lib/http/fetchJson";

/** Batch I (2026-12-24): a price save with no answer said "Couldn't save the price", which invites a second row. */
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const wire = { day: "2026-12-16", capped: false, companyNames: {}, report: { calls: 0, pricedUsd: 0, unpricedCalls: 0, sessions: [], companies: [], engines: [], missingPrices: [] } };

describe("AI cost price save", () => {
  it("no answer says the price may have been saved and reads the prices again", async () => {
    let priceReads = 0;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === "POST") throw new TypeError("Failed to fetch");
      if (String(url).includes("/prices")) { priceReads += 1; return new Response(JSON.stringify({ prices: [] }), { status: 200 }); }
      return new Response(JSON.stringify(wire), { status: 200 });
    }));
    render(<AiCostPage />);
    fireEvent.change(await screen.findByLabelText("Provider"), { target: { value: "openai" } });
    fireEvent.change(screen.getByLabelText("Model"), { target: { value: "m1" } });
    fireEvent.change(screen.getByLabelText("US dollars per unit"), { target: { value: "0.000001" } });
    fireEvent.change(screen.getByLabelText("Applies from"), { target: { value: "2026-12-01" } });
    await waitFor(() => expect(priceReads).toBeGreaterThan(0));
    const before = priceReads;
    fireEvent.click(screen.getByRole("button", { name: /Save price/ }));
    expect(await screen.findByText(MAY_HAVE_GONE_THROUGH)).toBeTruthy();
    await waitFor(() => expect(priceReads).toBe(before + 1));
    expect(screen.queryByText("Couldn't save the price.")).toBeNull();
    expect((screen.getByLabelText("US dollars per unit") as HTMLInputElement).value).toBe("0.000001");
  });
});
