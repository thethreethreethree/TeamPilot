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
  toast.success.mockReset();
  reg.after = "active";
});
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const asset = {
  id: "a1", name: "Delivery van", acquired_date: "2025-01-01", cost: 30000, salvage_value: 3000, useful_life_months: 60,
  status: "active", disposed_date: null, accumulated_depreciation: 6000, net_book_value: 24000, remaining_depreciable: 21000,
};
// `register`: what reads of the register after the press show ("disposed", "active", or "fail").
const reg = { after: "active" as "active" | "disposed" | "fail", posts: 0, reads: 0 };
function serve(write: () => Promise<Response>) {
  reg.posts = 0;
  reg.reads = 0;
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
    if ((init?.method ?? "GET") === "POST") {
      reg.posts += 1;
      return write();
    }
    const url = String(u);
    if (url.startsWith("/api/finance/assets")) {
      if (reg.posts > 0) {
        reg.reads += 1;
        if (reg.after === "fail") return json({ error: "down" }, 500);
        return json({ assets: [{ ...asset, status: reg.after }] });
      }
      return json({ assets: [asset] });
    }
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
    expect(screen.getByText(/A read afterwards did not show it, so it probably did not go through: Dispose again anyway sends it\./)).toBeTruthy();
  });

  // Sweep 2026-12-25: the way on after no answer is a read, never changing the amount.
  it("no answer and the register shows it disposed: the dialog closes and says so", async () => {
    reg.after = "disposed";
    serve(async () => { throw new TypeError("Failed to fetch"); });
    await dispose();
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Asset disposed", "The server was slow to answer, but the register shows it disposed."));
    expect(proceeds()).toBeNull();
  });

  it("no answer and the register shows it still active: the same amount offers Dispose again anyway", async () => {
    serve(async () => { throw new TypeError("Failed to fetch"); });
    await dispose();
    await waitFor(() => expect(proceeds()).toBeNull());
    fireEvent.click(await screen.findByRole("button", { name: "Dispose" }));
    expect(((await screen.findByLabelText("Proceeds received")) as HTMLInputElement).value).toBe("12500");
    const again = within(screen.getByRole("dialog")).getByRole("button", { name: "Dispose again anyway" }) as HTMLButtonElement;
    expect(again.disabled).toBe(false);
    fireEvent.click(again);
    await waitFor(() => expect(reg.posts).toBe(2));
  });

  it("no answer and the register could not be read: Dispose waits; Try again reads, says so when it fails again, then settles", async () => {
    reg.after = "fail";
    serve(async () => { throw new TypeError("Failed to fetch"); });
    await dispose();
    await waitFor(() => expect(proceeds()).toBeNull());
    fireEvent.click(await screen.findByRole("button", { name: "Dispose" }));
    const dialog = screen.getByRole("dialog");
    expect((within(dialog).getByRole("button", { name: "Dispose" }) as HTMLButtonElement).disabled).toBe(true);
    const line = within(dialog).getByText(/Dispose waits until Try again reads whether it did/).closest("[role]") as HTMLElement;
    expect(line.getAttribute("role")).toBe("alert");
    const reads = reg.reads;
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(line.textContent).toMatch(/It still did not load\./));
    expect(reg.reads).toBe(reads + 1);
    reg.after = "disposed";
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Asset disposed", "The server was slow to answer, but the register shows it disposed."));
    await waitFor(() => expect(proceeds()).toBeNull());
    expect(reg.posts).toBe(1);
  });

  it("accepted: the dialog closes and says it was disposed", async () => {
    serve(async () => json({ ok: true }));
    await dispose();
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Asset disposed", expect.any(String)));
    expect(proceeds()).toBeNull();
  });
});
