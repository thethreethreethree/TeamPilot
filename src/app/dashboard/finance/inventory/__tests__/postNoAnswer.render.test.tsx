// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, waitFor, cleanup, fireEvent } from "@testing-library/react";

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
const st = { gets: 0, posts: 0, post: "drop" as "drop" | "gateway" | "refuse" };

beforeEach(() => {
  st.gets = 0;
  st.posts = 0;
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

  it("after no answer, Sell and Receive wait for a changed quantity before posting again", async () => {
    st.post = "drop";
    render(<InventoryPage />);
    await sell();
    expect((await screen.findByRole("status")).textContent).toMatch(/may have been posted\. Check the stock on hand/);
    const sellBtn = screen.getByRole("button", { name: "Sell" }) as HTMLButtonElement;
    await waitFor(() => expect(sellBtn.disabled).toBe(true));
    expect((screen.getByRole("button", { name: "Receive" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(sellBtn);
    expect(st.posts).toBe(1);
    fireEvent.change(screen.getByLabelText("Quantity"), { target: { value: "2" } });
    expect(screen.queryByRole("status")).toBeNull();
    expect(sellBtn.disabled).toBe(false);
    fireEvent.click(sellBtn);
    await waitFor(() => expect(st.posts).toBe(2));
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
});
