// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, waitFor, cleanup, fireEvent, within } from "@testing-library/react";

/**
 * Cross-exam round 31: only one row could be held after no answer, so a second unsure row freed the first and one press
 * posted it again. Each row is now held on its own. A posting that went in clears its row's numbers, so the same stock is
 * not one press from being received twice.
 */
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/finance/FinanceNav", () => ({ default: () => null }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn(), warn: vi.fn() }) }));

import InventoryPage from "../page";

const A = { id: "33333333-3333-4333-8333-333333333333", sku: "W-1", name: "Widget", qty_on_hand: 4, avg_cost: 2, is_active: true };
const B = { id: "44444444-4444-4444-8444-444444444444", sku: "G-1", name: "Gadget", qty_on_hand: 9, avg_cost: 3, is_active: true };
const st = { posts: [] as Record<string, unknown>[], post: "drop" as "drop" | "ok" };

beforeEach(() => {
  st.posts = [];
  st.post = "drop";
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      // No movement of mine since the press (review round 41: the ledger, not the stock on hand, says what went in).
      if (String(url).includes("/movements")) return new Response(JSON.stringify({ movements: [], pressAt: new Date().toISOString() }), { status: 200 });
      if (init?.method === "POST") {
        st.posts.push(JSON.parse(String(init.body)));
        if (st.post === "drop") throw new TypeError("Failed to fetch");
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      return new Response(
        JSON.stringify({ items: [A, B], discrepancies: [], shrinkage: [], missingCogs: [], openPeriodId: "11111111-1111-4111-8111-111111111111" }),
        { status: 200 },
      );
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const row = (name: string) => within(screen.getByText(name).closest("tr") as HTMLElement);
const btn = (name: string, label: string) => row(name).getByRole("button", { name: label }) as HTMLButtonElement;
const input = (name: string, label: string) => row(name).getByLabelText(label) as HTMLInputElement;

async function sellNoAnswer(name: string) {
  const n = st.posts.length;
  fireEvent.change(input(name, "Quantity"), { target: { value: "1" } });
  fireEvent.click(btn(name, "Sell"));
  await waitFor(() => expect(st.posts.length).toBe(n + 1));
  // No movement of mine since the press, so the row offers the deliberate press (supervisor round 39, broken 2).
  await waitFor(() => expect(btn(name, "Sell again anyway").disabled).toBe(false));
}

describe("inventory rows after a posting", () => {
  it("a second unsure row keeps the first held", async () => {
    render(<InventoryPage />);
    await screen.findByText("Gadget");
    await sellNoAnswer("Widget");
    await sellNoAnswer("Gadget");
    expect(btn("Widget", "Sell again anyway").disabled).toBe(false);
    expect(btn("Widget", "Receive").disabled).toBe(true);
    expect(row("Widget").getByRole("status").textContent).toMatch(/since you pressed, so it was probably not posted/);
    fireEvent.change(input("Gadget", "Quantity"), { target: { value: "2" } });
    expect(btn("Gadget", "Sell").disabled).toBe(false);
    expect(btn("Widget", "Sell again anyway").disabled).toBe(false);
    expect(btn("Widget", "Receive").disabled).toBe(true);
  });

  it("a Receive with no answer holds Sell and offers Receive again anyway, and changing the cost frees them", async () => {
    render(<InventoryPage />);
    await screen.findByText("Widget");
    fireEvent.change(input("Widget", "Quantity"), { target: { value: "5" } });
    fireEvent.change(input("Widget", "Unit cost"), { target: { value: "2.50" } });
    fireEvent.click(btn("Widget", "Receive"));
    await waitFor(() => expect(btn("Widget", "Receive again anyway").disabled).toBe(false));
    expect(btn("Widget", "Sell").disabled).toBe(true);
    fireEvent.change(input("Widget", "Unit cost"), { target: { value: "2.40" } });
    expect(btn("Widget", "Receive").disabled).toBe(false);
    expect(btn("Widget", "Sell").disabled).toBe(false);
  });

  it("a Receive that went in clears that row's quantity and cost", async () => {
    st.post = "ok";
    render(<InventoryPage />);
    await screen.findByText("Widget");
    fireEvent.change(input("Widget", "Quantity"), { target: { value: "5" } });
    fireEvent.change(input("Widget", "Unit cost"), { target: { value: "2.50" } });
    fireEvent.change(input("Gadget", "Quantity"), { target: { value: "7" } });
    fireEvent.click(btn("Widget", "Receive"));
    await waitFor(() => expect(input("Widget", "Quantity").value).toBe(""));
    expect(input("Widget", "Unit cost").value).toBe("");
    expect(input("Gadget", "Quantity").value).toBe("7");
    expect(btn("Widget", "Receive").disabled).toBe(false);
  });

  it("adding an item with no answer keeps the SKU and name", async () => {
    render(<InventoryPage />);
    await screen.findByText("Widget");
    fireEvent.change(screen.getByPlaceholderText("WIDGET-01"), { target: { value: "NEW-1" } });
    fireEvent.change(screen.getByPlaceholderText("Blue widget"), { target: { value: "New thing" } });
    fireEvent.click(screen.getByRole("button", { name: /^Add/ }));
    await waitFor(() => expect(st.posts).toHaveLength(1));
    await new Promise((r) => setTimeout(r, 30));
    expect((screen.getByPlaceholderText("WIDGET-01") as HTMLInputElement).value).toBe("NEW-1");
    expect((screen.getByPlaceholderText("Blue widget") as HTMLInputElement).value).toBe("New thing");
  });
});
