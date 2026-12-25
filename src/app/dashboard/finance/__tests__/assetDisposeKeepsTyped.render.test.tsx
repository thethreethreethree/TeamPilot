// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, waitFor, cleanup, fireEvent, within } from "@testing-library/react";

/**
 * Cross-exam round 30 (D3): the Dispose dialog closed before the request, so a refusal lost the proceeds typed. It now
 * posts from inside the dialog: a refusal keeps it open with the amount; no answer closes it and the amount comes back
 * next time, said to be from a try that may have gone through.
 */
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/finance/FinanceNav", () => ({ default: () => null }));
const toast = { success: vi.fn(), error: vi.fn(), warn: vi.fn(), info: vi.fn() };
vi.mock("@/components/ui/toast", () => ({ useToast: () => toast }));

import AssetsPage from "../assets/page";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  toast.error.mockReset();
});
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const asset = {
  id: "a1", name: "Delivery van", acquired_date: "2025-01-01", cost: 30000, salvage_value: 3000, useful_life_months: 60,
  status: "active", disposed_date: null, accumulated_depreciation: 6000, net_book_value: 24000, remaining_depreciable: 21000,
};
function serve(write: () => Promise<Response>) {
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
    if ((init?.method ?? "GET") === "POST") return write();
    const url = String(u);
    if (url.startsWith("/api/finance/assets")) return json({ assets: [asset] });
    if (url.startsWith("/api/finance/periods")) return json({ periods: [{ id: "p1", start_date: "2026-12-01", status: "open" }] });
    return json({ accounts: [] });
  }));
}
async function dispose() {
  render(<AssetsPage />);
  fireEvent.click(await screen.findByRole("button", { name: "Dispose" }));
  fireEvent.change(await screen.findByLabelText("Proceeds received"), { target: { value: "12500" } });
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Dispose" }));
}
const proceeds = () => screen.queryByLabelText("Proceeds received") as HTMLInputElement | null;

describe("Fixed assets: disposing keeps the proceeds typed", () => {
  it("a refusal keeps the dialog open with the amount", async () => {
    serve(async () => json({ error: "The asset is already disposed." }, 409));
    await dispose();
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("The asset is already disposed."));
    expect(proceeds()?.value).toBe("12500");
  });

  it("no answer closes it, and the amount comes back next time with a note", async () => {
    serve(async () => { throw new TypeError("Failed to fetch"); });
    await dispose();
    await waitFor(() => expect(proceeds()).toBeNull());
    fireEvent.click(await screen.findByRole("button", { name: "Dispose" }));
    expect(((await screen.findByLabelText("Proceeds received")) as HTMLInputElement).value).toBe("12500");
    expect(screen.getByText(/may have gone through/)).toBeTruthy();
  });

  it("accepted: the dialog closes and says it was disposed", async () => {
    serve(async () => json({ ok: true }));
    await dispose();
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Asset disposed", expect.any(String)));
    expect(proceeds()).toBeNull();
  });
});
