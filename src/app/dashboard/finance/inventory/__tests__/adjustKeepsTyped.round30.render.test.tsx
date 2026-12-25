// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, waitFor, cleanup, fireEvent } from "@testing-library/react";

/**
 * Cross-exam round 30, D3. Every write that asks through usePromptDialog loses what was typed when the write fails.
 * ask() resolves with the values and closes the dialog BEFORE the request is sent; a refusal (or no answer) then has
 * nowhere to put them back, and the next ask() opens on the field defaults. Inventory's Adjust is the proof: the person
 * types the change and the reason (the fraud-trail record), the ledger refuses ("Only 4 on hand."), and pressing Adjust
 * again shows two empty fields. Same shape in Fixed assets → Dispose and Team → Revoke invitation.
 */
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/finance/FinanceNav", () => ({ default: () => null }));
const toasts = vi.hoisted(() => ({ error: [] as unknown[][], success: [] as unknown[][] }));
vi.mock("@/components/ui/toast", () => ({
  useToast: () => ({ success: (...a: unknown[]) => toasts.success.push(a), error: (...a: unknown[]) => toasts.error.push(a), warn: vi.fn() }),
}));

import InventoryPage from "../page";

const item = { id: "33333333-3333-4333-8333-333333333333", sku: "W-1", name: "Widget", qty_on_hand: 4, avg_cost: 2, is_active: true };
const st = { post: "refuse" as "refuse" | "drop" };

beforeEach(() => {
  toasts.error.length = 0;
  toasts.success.length = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        if (st.post === "drop") throw new TypeError("Failed to fetch");
        return new Response(JSON.stringify({ error: "Only 4 on hand." }), { status: 400 });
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
});

describe("D3: an adjustment the ledger refuses, or does not answer, keeps what was typed", () => {
  it.each(["refuse", "drop"] as const)("%s: typed change and reason survive a failed adjustment", async (kind) => {
    st.post = kind;
    render(<InventoryPage />);
    await screen.findByText("Widget");
    fireEvent.click(screen.getByRole("button", { name: /^Adjust/ }));
    fireEvent.change(await screen.findByLabelText("Change"), { target: { value: "-5" } });
    fireEvent.change(screen.getByLabelText("Why?"), { target: { value: "Damaged in the van on the Tuesday run" } });
    fireEvent.click(screen.getByRole("button", { name: "Post adjustment" }));
    await waitFor(() => expect(toasts.error.length).toBe(1));
    fireEvent.click(screen.getByRole("button", { name: /^Adjust/ }));
    const change = (await screen.findByLabelText("Change")) as HTMLInputElement;
    const why = screen.getByLabelText("Why?") as HTMLInputElement;
    expect(change.value).toBe("-5");
    expect(why.value).toBe("Damaged in the van on the Tuesday run");
  });
});

describe("the adjustment form after a failure", () => {
  it("a refusal keeps the form open with what was typed", async () => {
    st.post = "refuse";
    render(<InventoryPage />);
    await screen.findByText("Widget");
    fireEvent.click(screen.getByRole("button", { name: /^Adjust/ }));
    fireEvent.change(await screen.findByLabelText("Change"), { target: { value: "-5" } });
    fireEvent.change(screen.getByLabelText("Why?"), { target: { value: "Damaged in the van" } });
    fireEvent.click(screen.getByRole("button", { name: "Post adjustment" }));
    await waitFor(() => expect(toasts.error.length).toBe(1));
    expect((screen.getByLabelText("Change") as HTMLInputElement).value).toBe("-5");
  });

  it("no answer closes the form, and opening it again says the values may have been posted", async () => {
    st.post = "drop";
    render(<InventoryPage />);
    await screen.findByText("Widget");
    fireEvent.click(screen.getByRole("button", { name: /^Adjust/ }));
    fireEvent.change(await screen.findByLabelText("Change"), { target: { value: "-5" } });
    fireEvent.change(screen.getByLabelText("Why?"), { target: { value: "Damaged in the van" } });
    fireEvent.click(screen.getByRole("button", { name: "Post adjustment" }));
    await waitFor(() => expect(screen.queryByLabelText("Change")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: /^Adjust/ }));
    expect(await screen.findByText(/may have gone through\. Post adjustment waits until Try again reads whether it did/)).toBeTruthy();
    // Cross-exam round 31: the refilled values cannot be posted again by one press; changing a value frees the button.
    const post = screen.getByRole("button", { name: "Post adjustment" }) as HTMLButtonElement;
    expect(post.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Change"), { target: { value: "-4" } });
    expect(post.disabled).toBe(false);
  });
});
