// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, waitFor, cleanup, fireEvent, within, act } from "@testing-library/react";

/**
 * Cross-exam round 32, D5: a posting that went in cleared its row even when a new number had been typed while it was
 * out, and a Sell cleared a cost it never sent. Only boxes still holding what was sent are cleared. Add item after no
 * answer now waits until the SKU or name changes, as the rows do.
 */
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/finance/FinanceNav", () => ({ default: () => null }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn(), warn: vi.fn() }) }));

import InventoryPage from "../page";

const A = { id: "33333333-3333-4333-8333-333333333333", sku: "W-1", name: "Widget", qty_on_hand: 4, avg_cost: 2, is_active: true };
const st = { posts: [] as Record<string, unknown>[], post: "ok" as "drop" | "ok", gate: null as null | Promise<void> };

beforeEach(() => {
  st.posts = [];
  st.post = "ok";
  st.gate = null;
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      st.posts.push(JSON.parse(String(init.body)));
      if (st.gate) await st.gate;
      if (st.post === "drop") throw new TypeError("Failed to fetch");
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }
    return new Response(JSON.stringify({ items: [A], discrepancies: [], shrinkage: [], missingCogs: [], openPeriodId: "11111111-1111-4111-8111-111111111111" }), { status: 200 });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const row = () => within(screen.getByText("Widget").closest("tr") as HTMLElement);
const input = (label: string) => row().getByLabelText(label) as HTMLInputElement;

describe("inventory: what a finished posting clears", () => {
  it("a quantity typed while a Receive was out is kept; the cost that was sent is cleared", async () => {
    render(<InventoryPage />);
    await screen.findByText("Widget");
    let release: () => void = () => {};
    st.gate = new Promise<void>((r) => { release = r; });
    fireEvent.change(input("Quantity"), { target: { value: "5" } });
    fireEvent.change(input("Unit cost"), { target: { value: "2.50" } });
    fireEvent.click(row().getByRole("button", { name: "Receive" }));
    await waitFor(() => expect(st.posts).toHaveLength(1));
    fireEvent.change(input("Quantity"), { target: { value: "12" } });
    await act(async () => { release(); });
    await waitFor(() => expect(input("Unit cost").value).toBe(""));
    expect(input("Quantity").value).toBe("12");
  });

  it("a Sell that went in clears the quantity and leaves the cost box alone", async () => {
    render(<InventoryPage />);
    await screen.findByText("Widget");
    fireEvent.change(input("Quantity"), { target: { value: "1" } });
    fireEvent.change(input("Unit cost"), { target: { value: "2.50" } });
    fireEvent.click(row().getByRole("button", { name: "Sell" }));
    await waitFor(() => expect(input("Quantity").value).toBe(""));
    expect(input("Unit cost").value).toBe("2.50");
  });

  it("Add item with no answer waits until the SKU or name changes", async () => {
    st.post = "drop";
    render(<InventoryPage />);
    await screen.findByText("Widget");
    fireEvent.change(screen.getByLabelText("SKU"), { target: { value: "G-1" } });
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Gadget" } });
    const add = screen.getByRole("button", { name: /Add item/ }) as HTMLButtonElement;
    fireEvent.click(add);
    expect(await screen.findByText(/this item may have been added/)).toBeTruthy();
    expect(add.disabled).toBe(true);
    expect((screen.getByLabelText("SKU") as HTMLInputElement).value).toBe("G-1");
    fireEvent.click(add);
    expect(st.posts).toHaveLength(1);
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Gadget 2" } });
    expect(add.disabled).toBe(false);
    expect(screen.queryByText(/this item may have been added/)).toBeNull();
  });

  // Cross-exam round 34 survivors: the cost, SKU and name compares were pinned by no test.
  it("a cost typed while a Receive was out is kept; the quantity that was sent is cleared", async () => {
    render(<InventoryPage />);
    await screen.findByText("Widget");
    let release: () => void = () => {};
    st.gate = new Promise<void>((r) => { release = r; });
    fireEvent.change(input("Quantity"), { target: { value: "5" } });
    fireEvent.change(input("Unit cost"), { target: { value: "2.50" } });
    fireEvent.click(row().getByRole("button", { name: "Receive" }));
    await waitFor(() => expect(st.posts).toHaveLength(1));
    fireEvent.change(input("Unit cost"), { target: { value: "3.10" } });
    await act(async () => { release(); });
    await waitFor(() => expect(input("Quantity").value).toBe(""));
    expect(input("Unit cost").value).toBe("3.10");
  });

  it.each([["SKU", "G-2"], ["Name", "Gadget Pro"]])("a %s typed while Add item was out is kept", async (label, typed) => {
    render(<InventoryPage />);
    await screen.findByText("Widget");
    let release: () => void = () => {};
    st.gate = new Promise<void>((r) => { release = r; });
    fireEvent.change(screen.getByLabelText("SKU"), { target: { value: "G-1" } });
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Gadget" } });
    fireEvent.click(screen.getByRole("button", { name: /Add item/ }));
    await waitFor(() => expect(st.posts).toHaveLength(1));
    fireEvent.change(screen.getByLabelText(label), { target: { value: typed } });
    await act(async () => { release(); });
    const other = label === "SKU" ? "Name" : "SKU";
    await waitFor(() => expect((screen.getByLabelText(other) as HTMLInputElement).value).toBe(""));
    expect((screen.getByLabelText(label) as HTMLInputElement).value).toBe(typed);
  });

  // Supervisor round 33, broken 7: a Receive with no answer held the quantity typed while it was out, never sent.
  it("a Receive with no answer holds only the numbers sent, not a quantity typed while it was out", async () => {
    st.post = "drop";
    render(<InventoryPage />);
    await screen.findByText("Widget");
    let release: () => void = () => {};
    st.gate = new Promise<void>((r) => { release = r; });
    fireEvent.change(input("Quantity"), { target: { value: "5" } });
    fireEvent.change(input("Unit cost"), { target: { value: "2.50" } });
    fireEvent.click(row().getByRole("button", { name: "Receive" }));
    await waitFor(() => expect(st.posts).toHaveLength(1));
    fireEvent.change(input("Quantity"), { target: { value: "12" } });
    await act(async () => { release(); });
    await new Promise((r) => setTimeout(r, 20));
    const receive = row().getByRole("button", { name: "Receive" }) as HTMLButtonElement;
    expect(receive.disabled).toBe(false);
    fireEvent.change(input("Quantity"), { target: { value: "5" } });
    expect(receive.disabled).toBe(true);
  });
});
