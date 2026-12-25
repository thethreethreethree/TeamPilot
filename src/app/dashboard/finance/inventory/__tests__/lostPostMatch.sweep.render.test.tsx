// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, waitFor, cleanup, fireEvent, act, within } from "@testing-library/react";

/**
 * Sweep 2026-12-25. After a stock posting got no answer, the page judges it by my own movement in the ledger:
 * - numbers compare as numeric(19,4) stored them (a unit cost sent as 2.00005 is kept as 2.0001), so a receipt that
 *   went in is not read as "not posted" and offered a second time (cross-exam round 43, D3);
 * - a read long after the press still places the press where it was (the page sends how long ago it was), so a posting
 *   that went in is not read as "dated before the press" (cross-exam round 43, mutant 68);
 * - an adjustment with no answer is read straight away, and counts only when the kind, the change and the reason agree
 *   and it is dated since the press.
 */
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/finance/FinanceNav", () => ({ default: () => null }));
const toasts = vi.hoisted(() => ({ error: [] as unknown[][], success: [] as unknown[][] }));
vi.mock("@/components/ui/toast", () => ({
  useToast: () => ({ success: (...a: unknown[]) => toasts.success.push(a), error: (...a: unknown[]) => toasts.error.push(a), warn: vi.fn() }),
}));

import InventoryPage from "../page";

const item = { id: "33333333-3333-4333-8333-333333333333", sku: "W-1", name: "Widget", qty_on_hand: 4, avg_cost: 2, is_active: true };
type Mov = { id: string; kind: string; qty: number; unit_cost: number; occurred_at: string; reason?: string };
const st = { posts: 0, failMovements: false, mine: [] as Mov[], movementReads: 0 };

beforeEach(() => {
  st.posts = 0;
  st.failMovements = false;
  st.mine = [];
  st.movementReads = 0;
  toasts.error.length = 0;
  toasts.success.length = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).includes("/movements")) {
        st.movementReads += 1;
        if (st.failMovements) return new Response(JSON.stringify({ error: "down" }), { status: 500 });
        // As the route does: the press is placed on the server's clock by how long ago the page says it was.
        const age = Number(new URL(String(url), "http://x").searchParams.get("ageMs"));
        return new Response(JSON.stringify({ movements: st.mine, pressAt: new Date(Date.now() - age).toISOString() }), { status: 200 });
      }
      if (init?.method === "POST") {
        st.posts += 1;
        throw new TypeError("Failed to fetch");
      }
      return new Response(
        JSON.stringify({ items: [item], discrepancies: [], shrinkage: [], missingCogs: [], openPeriodId: "11111111-1111-4111-8111-111111111111" }),
        { status: 200 },
      );
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const soon = () => new Date(Date.now() + 1000).toISOString();

describe("a lost receipt or sale, judged as the ledger stored it", () => {
  it("my receipt sent at 2.00005 is in the ledger as 2.0001: it says received, never Receive again anyway", async () => {
    st.mine = [{ id: "m1", kind: "receipt", qty: 5, unit_cost: 2.0001, occurred_at: soon() }];
    render(<InventoryPage />);
    await screen.findByText("Widget");
    fireEvent.change(screen.getByLabelText("Quantity"), { target: { value: "5" } });
    fireEvent.change(screen.getByLabelText("Unit cost"), { target: { value: "2.00005" } });
    fireEvent.click(screen.getByRole("button", { name: "Receive" }));
    await waitFor(() => expect(toasts.success[0]?.[0]).toBe("Stock received"));
    expect(screen.queryByRole("button", { name: "Receive again anyway" })).toBeNull();
    expect((screen.getByLabelText("Quantity") as HTMLInputElement).value).toBe("");
  });

  it("my sale of 1.00005 is in the ledger as -1.0001: it says posted", async () => {
    st.mine = [{ id: "m1", kind: "sale", qty: -1.0001, unit_cost: 2, occurred_at: soon() }];
    render(<InventoryPage />);
    await screen.findByText("Widget");
    fireEvent.change(screen.getByLabelText("Quantity"), { target: { value: "1.00005" } });
    fireEvent.click(screen.getByRole("button", { name: "Sell" }));
    await waitFor(() => expect(toasts.success[0]?.[0]).toBe("Sale posted"));
  });

  it("a receipt stored at 2.0000 is not one sent at 2.00005", async () => {
    st.mine = [{ id: "m1", kind: "receipt", qty: 5, unit_cost: 2, occurred_at: soon() }];
    render(<InventoryPage />);
    await screen.findByText("Widget");
    fireEvent.change(screen.getByLabelText("Quantity"), { target: { value: "5" } });
    fireEvent.change(screen.getByLabelText("Unit cost"), { target: { value: "2.00005" } });
    fireEvent.click(screen.getByRole("button", { name: "Receive" }));
    expect(await screen.findByRole("button", { name: "Receive again anyway" })).toBeTruthy();
    expect(toasts.success.length).toBe(0);
  });

  it("Try again a minute after the press: my sale made at the press still counts as this one", async () => {
    st.failMovements = true;
    const pressed = Date.now();
    render(<InventoryPage />);
    await screen.findByText("Widget");
    fireEvent.change(screen.getByLabelText("Quantity"), { target: { value: "1" } });
    fireEvent.click(screen.getByRole("button", { name: "Sell" }));
    const line = await screen.findByText(/the stock movements could not be read again/);
    st.failMovements = false;
    st.mine = [{ id: "m1", kind: "sale", qty: -1, unit_cost: 2, occurred_at: new Date(pressed + 500).toISOString() }];
    vi.spyOn(Date, "now").mockReturnValue(pressed + 60_000);
    await act(async () => { fireEvent.click(within(line.closest("[role]") as HTMLElement).getByRole("button", { name: "Try again" })); });
    await waitFor(() => expect(toasts.success[0]?.[0]).toBe("Sale posted"));
    expect(screen.queryByText(/dated just before you pressed/)).toBeNull();
    expect((screen.getByLabelText("Quantity") as HTMLInputElement).value).toBe("");
  });
});

async function adjust(change: string, reason: string) {
  await screen.findByText("Widget");
  fireEvent.click(screen.getByRole("button", { name: /^Adjust/ }));
  fireEvent.change(await screen.findByLabelText("Change"), { target: { value: change } });
  fireEvent.change(screen.getByLabelText("Why?"), { target: { value: reason } });
  fireEvent.click(screen.getByRole("button", { name: "Post adjustment" }));
}

describe("a lost adjustment", () => {
  it("my write-off with this change and reason is in the ledger: the dialog closes and it says posted", async () => {
    st.mine = [{ id: "m1", kind: "write_off", qty: -2, unit_cost: 2, occurred_at: soon(), reason: "Damaged in the van" }];
    render(<InventoryPage />);
    await adjust("-2", "Damaged in the van");
    await waitFor(() => expect(toasts.success[0]?.[0]).toBe("Adjustment posted"));
    await waitFor(() => expect(screen.queryByLabelText("Change")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: /^Adjust/ }));
    expect(((await screen.findByLabelText("Change")) as HTMLInputElement).value).toBe("");
    expect(st.posts).toBe(1);
  });

  it.each([
    ["another reason", { id: "m1", kind: "write_off", qty: -2, unit_cost: 2, occurred_at: "", reason: "Stolen" }],
    ["another change", { id: "m1", kind: "write_off", qty: -3, unit_cost: 2, occurred_at: "", reason: "Damaged in the van" }],
    ["stock found, not lost", { id: "m1", kind: "adjustment", qty: -2, unit_cost: 2, occurred_at: "", reason: "Damaged in the van" }],
    ["dated well before the press", { id: "m1", kind: "write_off", qty: -2, unit_cost: 2, occurred_at: "old", reason: "Damaged in the van" }],
  ] as const)("only a movement with %s: not called posted, and the same values offer Post adjustment again anyway", async (_w, m) => {
    st.mine = [{ ...m, occurred_at: m.occurred_at === "old" ? new Date(Date.now() - 5 * 60_000).toISOString() : soon() }];
    render(<InventoryPage />);
    await adjust("-2", "Damaged in the van");
    await waitFor(() => expect(screen.queryByLabelText("Change")).toBeNull());
    expect(toasts.success.length).toBe(0);
    fireEvent.click(screen.getByRole("button", { name: /^Adjust/ }));
    expect(((await screen.findByLabelText("Change")) as HTMLInputElement).value).toBe("-2");
    const again = screen.getByRole("button", { name: "Post adjustment again anyway" }) as HTMLButtonElement;
    expect(again.disabled).toBe(false);
    fireEvent.click(again);
    await waitFor(() => expect(st.posts).toBe(2));
  });

  it("the movements could not be read: Post adjustment waits; Try again reads only, says so when it fails again, then settles it", async () => {
    st.failMovements = true;
    render(<InventoryPage />);
    await adjust("-2", "Damaged in the van");
    await waitFor(() => expect(screen.queryByLabelText("Change")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: /^Adjust/ }));
    const post = (await screen.findByRole("button", { name: "Post adjustment" })) as HTMLButtonElement;
    expect(post.disabled).toBe(true);
    const line = screen.getByText(/waits until Try again reads whether it did/).closest("[role]") as HTMLElement;
    expect(line.getAttribute("role")).toBe("alert");
    const reads = st.movementReads;
    await act(async () => { fireEvent.click(within(line).getByRole("button", { name: "Try again" })); });
    await waitFor(() => expect(line.textContent).toMatch(/It still did not load\./));
    expect(st.movementReads).toBe(reads + 1);
    expect(st.posts).toBe(1);
    st.failMovements = false;
    st.mine = [{ id: "m1", kind: "write_off", qty: -2, unit_cost: 2, occurred_at: soon(), reason: "Damaged in the van" }];
    await act(async () => { fireEvent.click(within(line).getByRole("button", { name: "Try again" })); });
    await waitFor(() => expect(toasts.success[0]?.[0]).toBe("Adjustment posted"));
    await waitFor(() => expect(screen.queryByLabelText("Change")).toBeNull());
    expect(st.posts).toBe(1);
  });
});
