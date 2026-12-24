// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * A bill approved, then the refresh after it fails: the page keeps its bills and says, in a notice that stays, that they
 * may be out of date. The toast that said so vanished after six seconds and left the bill reading "draft" with an
 * Approve button (cross-examination 2026-12-24). A good refresh clears the notice.
 */
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/finance/FinanceNav", () => ({ default: () => null }));
const toastApi = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => toastApi }));
vi.mock("@/components/ui/usePromptDialog", () => ({ usePromptDialog: () => [vi.fn(), null], useConfirmDialog: () => [vi.fn(), null] }));

import ApPage from "../page";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const bill = { id: "b1", vendor_id: "v1", bill_number: "INV-77", bill_date: "2026-12-01", status: "draft", total: 120, paid: 0 };

function stub(failReads: () => boolean) {
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "POST") return json({ ok: true });
    if (failReads()) throw new TypeError("Failed to fetch");
    if (url.includes("/ap/vendors")) return json({ vendors: [{ id: "v1", name: "Acme" }] });
    if (url.includes("/ap/bills")) return json({ bills: [bill] });
    if (url.includes("/accounts")) return json({ accounts: [{ id: "a1", code: "2000", name: "Payables", type: "liability", is_active: true }] });
    return json({});
  }));
}

describe("Accounts Payable — a refresh that fails", () => {
  it("keeps the bills and says so in a notice that stays, and a good refresh clears it", async () => {
    let fail = false;
    stub(() => fail);
    render(<ApPage />);
    expect(await screen.findByText(/INV-77/)).toBeTruthy();
    fail = true;
    fireEvent.click(screen.getByRole("button", { name: /Approve/ }));
    expect(await screen.findByText(/^The last refresh did not finish\. What is shown is from the last load and may be out of date\.$/)).toBeTruthy();
    expect(screen.getByText(/INV-77/)).toBeTruthy();
    expect(toastApi.error).not.toHaveBeenCalled();
    fail = false;
    fireEvent.click(screen.getByRole("button", { name: /Approve/ }));
    await waitFor(() => expect(screen.queryByText(/The last refresh did not finish/)).toBeNull());
  });

  it("a first load that fails shows the full panel with Try again, and no notice", async () => {
    stub(() => true);
    render(<ApPage />);
    expect(await screen.findByRole("button", { name: "Try again" })).toBeTruthy();
    expect(screen.queryByText(/The last refresh did not finish/)).toBeNull();
  });
});
