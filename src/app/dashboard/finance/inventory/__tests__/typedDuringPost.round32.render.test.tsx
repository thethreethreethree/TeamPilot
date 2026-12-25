// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, waitFor, cleanup, fireEvent, within, act } from "@testing-library/react";

/**
 * Cross-exam round 32, D5: a posting that went in cleared its row even when a new number had been typed while it was
 * out, and a Sell cleared a cost it never sent. Only boxes still holding what was sent are cleared. Add item after no
 * answer is not held: the SKU is unique, so a second press is refused or adds it once (supervisor round 39, broken 2).
 */
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/finance/FinanceNav", () => ({ default: () => null }));
const okToasts = vi.hoisted(() => [] as unknown[][]);
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ success: (...a: unknown[]) => okToasts.push(a), error: vi.fn(), warn: vi.fn() }) }));

import InventoryPage from "../page";

const A = { id: "33333333-3333-4333-8333-333333333333", sku: "W-1", name: "Widget", qty_on_hand: 4, avg_cost: 2, is_active: true };
const st = { posts: [] as Record<string, unknown>[], post: "ok" as "drop" | "drop-landed" | "ok", gate: null as null | Promise<void>, failGets: false };

beforeEach(() => {
  st.posts = [];
  st.post = "ok";
  st.gate = null;
  st.failGets = false;
  okToasts.length = 0;
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (String(url).includes("/movements")) return new Response(JSON.stringify({ movements: [], pressAt: new Date().toISOString() }), { status: 200 });
    if (init?.method === "POST") {
      st.posts.push(JSON.parse(String(init.body)));
      if (st.gate) await st.gate;
      if (st.post === "drop" || st.post === "drop-landed") throw new TypeError("Failed to fetch");
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }
    if (st.failGets && st.posts.length > 0) return new Response(JSON.stringify({ error: "down" }), { status: 500 });
    // drop-landed: the item added shows in the reads after the press although its answer was lost.
    const landed = st.post === "drop-landed" && st.posts.length > 0 ? [{ ...A, id: "55555555-5555-4555-8555-555555555555", sku: "G-1", name: "Gadget", qty_on_hand: 0 }] : [];
    return new Response(JSON.stringify({ items: [A, ...landed], discrepancies: [], shrinkage: [], missingCogs: [], openPeriodId: "11111111-1111-4111-8111-111111111111" }), { status: 200 });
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

  // Supervisor round 39, broken 2: the SKU is unique per company, so Add item is never held; a second press adds it once or is refused.
  it("Add item with no answer and not in the list: Add item stays free and a second press sends the same item once", async () => {
    st.post = "drop";
    render(<InventoryPage />);
    await screen.findByText("Widget");
    fireEvent.change(screen.getByLabelText("SKU"), { target: { value: "G-1" } });
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Gadget" } });
    const add = screen.getByRole("button", { name: /Add item/ }) as HTMLButtonElement;
    fireEvent.click(add);
    expect((await screen.findByText(/this item is not in the list read just now/)).textContent).toBe(
      "The server did not answer, and this item is not in the list read just now, so it was probably not added: pressing Add item sends it once more, and a SKU already added is refused, never added twice.",
    );
    expect(add.disabled).toBe(false);
    expect((screen.getByLabelText("SKU") as HTMLInputElement).value).toBe("G-1");
    fireEvent.click(add);
    await waitFor(() => expect(st.posts).toHaveLength(2));
    expect(st.posts[1]).toEqual(st.posts[0]);
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Gadget 2" } });
    expect(screen.queryByText(/this item is not in the list read just now/)).toBeNull();
  });

  it("Add item with no answer that the list read again shows: the boxes clear", async () => {
    st.post = "drop-landed";
    render(<InventoryPage />);
    await screen.findByText("Widget");
    fireEvent.change(screen.getByLabelText("SKU"), { target: { value: "G-1" } });
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Gadget" } });
    fireEvent.click(screen.getByRole("button", { name: /Add item/ }));
    await waitFor(() => expect((screen.getByLabelText("SKU") as HTMLInputElement).value).toBe(""));
    expect(screen.queryByText(/may have been added|probably not added/)).toBeNull();
  });

  // Review round 41, INV5: a lost Add of a SKU already in the list was never added by this press, and must not say so.
  it("Add item with no answer for a SKU already in the list: never says added, and says the SKU was already there", async () => {
    st.post = "drop";
    render(<InventoryPage />);
    await screen.findByText("Widget");
    fireEvent.change(screen.getByLabelText("SKU"), { target: { value: "W-1" } });
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Widget" } });
    fireEvent.click(screen.getByRole("button", { name: /Add item/ }));
    expect((await screen.findByText(/was already in the list before you pressed/)).textContent).toBe(
      "The server did not answer, and an item with this SKU was already in the list before you pressed, so this press could not have added another: a SKU is used once, and pressing Add item again is refused.",
    );
    expect(okToasts).toEqual([]);
    expect((screen.getByLabelText("SKU") as HTMLInputElement).value).toBe("W-1");
    expect(screen.queryByText(/not in the list read just now/)).toBeNull();
  });

  it("Add item with no answer and the SKU now in the list under another name: not called added", async () => {
    st.post = "drop-landed";
    render(<InventoryPage />);
    await screen.findByText("Widget");
    fireEvent.change(screen.getByLabelText("SKU"), { target: { value: "G-1" } });
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Gizmo" } });
    fireEvent.click(screen.getByRole("button", { name: /Add item/ }));
    expect((await screen.findByText(/under another name/)).textContent).toBe(
      "The server did not answer, and the list read just now has an item with this SKU under another name, so it is not the one you sent: a SKU is used once, and pressing Add item again is refused.",
    );
    expect((screen.getByLabelText("SKU") as HTMLInputElement).value).toBe("G-1");
    expect(okToasts).toEqual([]);
  });

  it("Add item with no answer and the list could not be read: says so, and Add item stays free", async () => {
    st.post = "drop";
    st.failGets = true;
    render(<InventoryPage />);
    await screen.findByText("Widget");
    fireEvent.change(screen.getByLabelText("SKU"), { target: { value: "G-1" } });
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Gadget" } });
    const add = screen.getByRole("button", { name: /Add item/ }) as HTMLButtonElement;
    fireEvent.click(add);
    expect(await screen.findByText("The server did not answer, so this item may have been added, and the list could not be read again: pressing Add item sends it once more, and a SKU already added is refused, never added twice.")).toBeTruthy();
    expect(screen.queryByText(/read just now/)).toBeNull();
    expect(add.disabled).toBe(false);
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
    expect((row().getByRole("button", { name: "Sell" }) as HTMLButtonElement).disabled).toBe(false);
    // Back to the numbers sent: the row is held, with the deliberate press, since no receipt of mine is in the ledger.
    fireEvent.change(input("Quantity"), { target: { value: "5" } });
    expect(row().getByRole("button", { name: "Receive again anyway" })).toBeTruthy();
    expect((row().getByRole("button", { name: "Sell" }) as HTMLButtonElement).disabled).toBe(true);
  });
});
