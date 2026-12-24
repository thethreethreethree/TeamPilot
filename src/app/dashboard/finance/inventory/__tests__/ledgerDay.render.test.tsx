// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, waitFor, cleanup, fireEvent } from "@testing-library/react";

/**
 * With no open period, the inventory page names the company's day it looked for (2026-12-24). For a user away from the
 * company zone "today" is not the date on their own clock, so "no open period for today" pointed at the wrong period.
 */
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/finance/FinanceNav", () => ({ default: () => null }));
const toastError = vi.hoisted(() => vi.fn());
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ success: vi.fn(), error: toastError, warn: vi.fn() }) }));

import InventoryPage from "../page";

const item = { id: "33333333-3333-4333-8333-333333333333", sku: "W-1", name: "Widget", qty_on_hand: 0, avg_cost: 0, is_active: true };
const st = { today: "2031-01-01" as unknown, posts: 0 };

beforeEach(() => {
  toastError.mockClear();
  st.posts = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        st.posts += 1;
        return { ok: true, status: 200, json: async () => ({ ok: true }) };
      }
      return { ok: true, status: 200, json: async () => ({ items: [item], discrepancies: [], shrinkage: [], missingCogs: [], openPeriodId: null, today: st.today }) };
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function sell() {
  fireEvent.change(screen.getByLabelText("Quantity"), { target: { value: "1" } });
  fireEvent.click(screen.getByRole("button", { name: "Sell" }));
}

describe("no open period", () => {
  it("names the company's day it looked for, and posts nothing", async () => {
    st.today = "2031-01-01";
    render(<InventoryPage />);
    await screen.findByText("Widget");
    await sell();
    await waitFor(() => expect(toastError).toHaveBeenCalled());
    const [title, body] = toastError.mock.calls[0]!;
    expect(title).toBe("No open period holds 2031-01-01");
    expect(body).toMatch(/company's day, which is 2031-01-01/);
    expect(st.posts).toBe(0);
  });

  it("an answer with no day keeps the general wording", async () => {
    st.today = undefined;
    render(<InventoryPage />);
    await screen.findByText("Widget");
    await sell();
    await waitFor(() => expect(toastError).toHaveBeenCalled());
    expect(toastError.mock.calls[0]![0]).toBe("No open period for today");
    expect(st.posts).toBe(0);
  });
});
