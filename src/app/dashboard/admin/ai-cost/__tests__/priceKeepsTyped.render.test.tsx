// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import AiCostPage from "../page";

/** AI cost prices (sweep 2026-12-25): a price typed while the last one saved is kept; the price sent clears. */
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const wire = { day: "2026-12-16", capped: false, companyNames: {}, report: { calls: 0, pricedUsd: 0, unpricedCalls: 0, sessions: [], companies: [], engines: [], missingPrices: [] } };

function mount() {
  const st = { release: () => {} };
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      await new Promise<void>((r) => { st.release = r; });
      return new Response(JSON.stringify({ ok: true }), { status: 201 });
    }
    if (String(url).includes("/prices")) return new Response(JSON.stringify({ prices: [] }), { status: 200 });
    return new Response(JSON.stringify(wire), { status: 200 });
  }));
  render(<AiCostPage />);
  return st;
}
const rate = () => screen.getByLabelText("US dollars per unit") as HTMLInputElement;
async function fill() {
  fireEvent.change(await screen.findByLabelText("Provider"), { target: { value: "openai" } });
  fireEvent.change(screen.getByLabelText("Model"), { target: { value: "m1" } });
  fireEvent.change(rate(), { target: { value: "0.000001" } });
  fireEvent.change(screen.getByLabelText("Applies from"), { target: { value: "2026-12-01" } });
}

describe("AI cost price save keeps what was typed", () => {
  it("a price changed while the save ran stays", async () => {
    const st = mount();
    await fill();
    fireEvent.click(screen.getByRole("button", { name: /Save price/ }));
    fireEvent.change(rate(), { target: { value: "0.000002" } });
    await act(async () => { st.release(); });
    await screen.findByText("Price saved.");
    expect(rate().value).toBe("0.000002");
  });

  it("the price sent clears when the box still holds it", async () => {
    const st = mount();
    await fill();
    fireEvent.click(screen.getByRole("button", { name: /Save price/ }));
    await act(async () => { st.release(); });
    await screen.findByText("Price saved.");
    expect(rate().value).toBe("");
  });
});
