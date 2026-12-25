// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, waitFor, cleanup, fireEvent, act, within } from "@testing-library/react";

/**
 * Cross-exam round 29: a stock posting that got no answer showed the generic sentence as its title and nothing said to
 * check the stock before posting again. Now it says it may have been posted, reads the stock again, and keeps the form.
 */
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/finance/FinanceNav", () => ({ default: () => null }));
const toasts = vi.hoisted(() => ({ error: [] as unknown[][], success: [] as unknown[][] }));
vi.mock("@/components/ui/toast", () => ({
  useToast: () => ({ success: (...a: unknown[]) => toasts.success.push(a), error: (...a: unknown[]) => toasts.error.push(a), warn: vi.fn() }),
}));

import InventoryPage from "../page";
import { UNSURE_TITLE } from "@/lib/http/fetchJson";

const item = { id: "33333333-3333-4333-8333-333333333333", sku: "W-1", name: "Widget", qty_on_hand: 4, avg_cost: 2, is_active: true };
const st = { gets: 0, posts: 0, post: "drop" as "drop" | "gateway" | "refuse", qtyAfter: null as number | null, failGets: false };

beforeEach(() => {
  st.gets = 0;
  st.posts = 0;
  st.qtyAfter = null;
  st.failGets = false;
  toasts.error.length = 0;
  toasts.success.length = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        st.posts += 1;
        if (st.post === "drop") throw new TypeError("Failed to fetch");
        if (st.post === "gateway") return new Response("<html>Bad gateway</html>", { status: 502 });
        return new Response(JSON.stringify({ error: "Only 4 on hand." }), { status: 400 });
      }
      st.gets += 1;
      if (st.failGets && st.posts > 0) return new Response(JSON.stringify({ error: "down" }), { status: 500 });
      // qtyAfter: the stock on hand the reads after a press show (null: unchanged).
      const shown = st.posts > 0 && st.qtyAfter !== null ? { ...item, qty_on_hand: st.qtyAfter } : item;
      return new Response(
        JSON.stringify({ items: [shown], discrepancies: [], shrinkage: [], missingCogs: [], openPeriodId: "11111111-1111-4111-8111-111111111111" }),
        { status: 200 },
      );
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function sell() {
  await screen.findByText("Widget");
  fireEvent.change(screen.getByLabelText("Quantity"), { target: { value: "1" } });
  fireEvent.click(screen.getByRole("button", { name: "Sell" }));
}

describe("a stock posting with no answer", () => {
  it.each(["drop", "gateway"] as const)("%s: says it may have been posted, reads the stock again, keeps the form", async (kind) => {
    st.post = kind;
    render(<InventoryPage />);
    await sell();
    const before = st.gets;
    await waitFor(() => expect(toasts.error.length).toBe(1));
    expect(toasts.error[0]?.[0]).toBe(UNSURE_TITLE);
    expect(String(toasts.error[0]?.[1])).toMatch(/may have been posted\. Check the stock on hand/);
    await waitFor(() => expect(st.gets).toBeGreaterThan(before));
    expect((screen.getByLabelText("Quantity") as HTMLInputElement).value).toBe("1");
    expect(toasts.success.length).toBe(0);
  });

  // Supervisor round 39, broken 2: the only way to post the same true quantity again was to type a different one.
  it("no answer and the stock on hand unchanged: Sell again anyway sends the same sale once; Receive waits; editing brings back Sell", async () => {
    st.post = "drop";
    render(<InventoryPage />);
    await sell();
    expect((await screen.findByText(/has not changed/)).textContent).toBe(
      "The server did not answer, and the stock on hand read just now has not changed, so it was probably not posted: pressing Sell again anyway sends it once more.",
    );
    const again = screen.getByRole("button", { name: "Sell again anyway" }) as HTMLButtonElement;
    expect(again.disabled).toBe(false);
    expect((screen.getByRole("button", { name: "Receive" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Quantity"), { target: { value: "2" } });
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.getByRole("button", { name: "Sell" })).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Quantity"), { target: { value: "1" } });
    const bodies = () => vi.mocked(fetch).mock.calls.filter(([, i]) => (i as RequestInit | undefined)?.method === "POST").map(([, i]) => (i as RequestInit).body);
    const pressed = screen.getByRole("button", { name: "Sell again anyway" });
    fireEvent.click(pressed);
    fireEvent.click(pressed);
    await waitFor(() => expect(st.posts).toBe(2));
    expect(bodies()[1]).toBe(bodies()[0]);
    await screen.findByRole("button", { name: "Sell again anyway" });
    expect(st.posts).toBe(2);
  });

  it("no answer and the stock on hand moved by exactly the sale: the row clears and it says it went in", async () => {
    st.post = "drop";
    st.qtyAfter = 3;
    render(<InventoryPage />);
    await sell();
    await waitFor(() => expect((screen.getByLabelText("Quantity") as HTMLInputElement).value).toBe(""));
    expect(toasts.success[0]?.[1]).toBe("The server was slow to answer, but the stock on hand shows it.");
    expect((screen.getByRole("button", { name: "Sell" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("no answer and the stock on hand moved by another amount: it says it cannot tell, and does not call it posted", async () => {
    st.post = "drop";
    st.qtyAfter = 9;
    render(<InventoryPage />);
    await sell();
    expect((await screen.findByText(/changed by a different amount/)).textContent).toBe(
      "The server did not answer, and the stock on hand read just now changed by a different amount, so another movement went in and it cannot show whether this one did: check before pressing Sell again anyway, which posts it twice if it went.",
    );
    expect(toasts.success.length).toBe(0);
    expect((screen.getByLabelText("Quantity") as HTMLInputElement).value).toBe("1");
  });

  it("no answer and the stock could not be read: Sell waits, never says read again, and Try again settles it", async () => {
    st.post = "drop";
    st.failGets = true;
    render(<InventoryPage />);
    await sell();
    const line = await screen.findByText("The server did not answer, so this may have been posted, and the stock on hand could not be read again. Check in a moment: posting it again would post it twice if the first one went.");
    expect(line.closest("[role]")?.getAttribute("role")).toBe("alert");
    expect(screen.queryByText(/read just now/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Sell again anyway" })).toBeNull();
    expect((screen.getByRole("button", { name: "Sell" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Receive" }) as HTMLButtonElement).disabled).toBe(true);
    st.failGets = false;
    await act(async () => { fireEvent.click(within(line.closest("[role]") as HTMLElement).getByRole("button", { name: "Try again" })); });
    expect(await screen.findByRole("button", { name: "Sell again anyway" })).toBeTruthy();
    expect(st.posts).toBe(1);
  });

  it("a refusal does not hold the buttons", async () => {
    st.post = "refuse";
    render(<InventoryPage />);
    await sell();
    await waitFor(() => expect(toasts.error.length).toBe(1));
    await waitFor(() => expect((screen.getByRole("button", { name: "Sell" }) as HTMLButtonElement).disabled).toBe(false));
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("a refusal shows the database's sentence, not the may-have-posted line", async () => {
    st.post = "refuse";
    render(<InventoryPage />);
    await sell();
    await waitFor(() => expect(toasts.error.length).toBe(1));
    expect(toasts.error[0]?.[0]).toBe("Only 4 on hand.");
  });

  // Supervisor round 39, broken 2: two presses in one tick, before the busy state reaches the button, send one sale.
  it("two presses before the page redraws send the sale once", async () => {
    st.post = "refuse";
    render(<InventoryPage />);
    await screen.findByText("Widget");
    fireEvent.change(screen.getByLabelText("Quantity"), { target: { value: "1" } });
    const btn = screen.getByRole("button", { name: "Sell" });
    act(() => {
      btn.click();
      btn.click();
    });
    await waitFor(() => expect(toasts.error.length).toBe(1));
    expect(st.posts).toBe(1);
  });
});
