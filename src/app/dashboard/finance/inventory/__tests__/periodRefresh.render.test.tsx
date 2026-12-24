// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, waitFor, cleanup, fireEvent } from "@testing-library/react";

/**
 * The inventory page reads the open period (the one holding today) when it loads. A tab left open past midnight must
 * not keep offering yesterday's period (supervisor 2026-12-24): coming back to the tab reads it again, and so does a
 * refused posting.
 */
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/finance/FinanceNav", () => ({ default: () => null }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn(), warn: vi.fn() }) }));

import InventoryPage from "../page";

const P1 = "11111111-1111-4111-8111-111111111111";
const P2 = "22222222-2222-4222-8222-222222222222";
const item = { id: "33333333-3333-4333-8333-333333333333", sku: "W-1", name: "Widget", qty_on_hand: 0, avg_cost: 0, is_active: true };
const st = { period: P1, posts: [] as Array<Record<string, unknown>>, gets: 0, refuse: false, down: false };

beforeEach(() => {
  st.period = P1;
  st.posts = [];
  st.gets = 0;
  st.refuse = false;
  st.down = false;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        st.posts.push(JSON.parse(String(init.body)));
        return st.refuse
          ? { ok: false, status: 400, json: async () => ({ error: "That date is outside the period." }) }
          : { ok: true, status: 200, json: async () => ({ ok: true }) };
      }
      st.gets += 1;
      if (st.down) throw new TypeError("Failed to fetch");
      return { ok: true, status: 200, json: async () => ({ items: [item], discrepancies: [], shrinkage: [], missingCogs: [], openPeriodId: st.period }) };
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const setVisibility = (v: "visible" | "hidden") => Object.defineProperty(document, "visibilityState", { configurable: true, get: () => v });

async function sell() {
  fireEvent.change(screen.getByLabelText("Quantity"), { target: { value: "1" } });
  fireEvent.click(screen.getByRole("button", { name: "Sell" }));
}

describe("the inventory period", () => {
  it("is read again when the tab comes back, and the next posting uses the new period", async () => {
    render(<InventoryPage />);
    await screen.findByText("Widget");
    st.period = P2;
    setVisibility("hidden");
    document.dispatchEvent(new Event("visibilitychange"));
    expect(st.gets).toBe(1);
    setVisibility("visible");
    document.dispatchEvent(new Event("visibilitychange"));
    await waitFor(() => expect(st.gets).toBe(2));
    await sell();
    await waitFor(() => expect(st.posts).toHaveLength(1));
    expect(st.posts[0]).toMatchObject({ action: "sell", periodId: P2 });
  });

  it("is read again after a refused posting", async () => {
    render(<InventoryPage />);
    await screen.findByText("Widget");
    st.refuse = true;
    st.period = P2;
    await sell();
    await waitFor(() => expect(st.gets).toBe(2));
    st.refuse = false;
    await sell();
    await waitFor(() => expect(st.posts).toHaveLength(2));
    expect(st.posts.map((p) => p.periodId)).toEqual([P1, P2]);
  });

  it("a failed refresh keeps the page and what was typed, and says so", async () => {
    render(<InventoryPage />);
    await screen.findByText("Widget");
    fireEvent.change(screen.getByLabelText("Quantity"), { target: { value: "7" } });
    st.down = true;
    setVisibility("visible");
    document.dispatchEvent(new Event("visibilitychange"));
    expect((await screen.findByRole("alert")).textContent).toMatch(/the last refresh did not finish\. What is shown is from the last load and may be out of date/);
    expect(screen.getByText("Widget")).toBeTruthy();
    expect((screen.getByLabelText("Quantity") as HTMLInputElement).value).toBe("7");
  });
});
