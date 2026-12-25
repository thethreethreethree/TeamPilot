// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act, waitFor } from "@testing-library/react";

/**
 * A tax code typed while the previous one saved is kept when the save answers; only boxes still holding what was sent
 * are cleared (sweep 2026-12-25).
 */
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/finance/FinanceNav", () => ({ default: () => null }));
const toastApi = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => toastApi }));
vi.mock("@/components/ui/usePromptDialog", () => ({ usePromptDialog: () => [vi.fn(), null], useConfirmDialog: () => [vi.fn(), null] }));

import TaxPage from "../page";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("Tax code create", () => {
  it("clears only the boxes that still hold what was sent", async () => {
    const st = { release: () => {} };
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        await new Promise<void>((r) => { st.release = r; });
        return json({ ok: true });
      }
      if (url.includes("/accounts")) return json({ accounts: [{ id: "a1", code: "2200", name: "Tax", type: "liability", is_active: true }] });
      if (url.includes("/tax-codes")) return json({ taxCodes: [] });
      return json({ report: null });
    }));
    render(<TaxPage />);
    await screen.findByText("No tax codes yet.");
    const box = (l: string) => screen.getByLabelText(l) as HTMLInputElement;
    fireEvent.change(box("Code"), { target: { value: "VAT20" } });
    fireEvent.change(box("Name"), { target: { value: "VAT 20%" } });
    fireEvent.change(box("Jurisdiction"), { target: { value: "UK" } });
    fireEvent.change(box("Rate %"), { target: { value: "20" } });
    fireEvent.click(screen.getByRole("button", { name: /Add tax code/ }));
    fireEvent.change(box("Code"), { target: { value: "VAT5" } });
    fireEvent.change(box("Rate %"), { target: { value: "5" } });
    await act(async () => { st.release(); });
    await waitFor(() => expect(toastApi.success).toHaveBeenCalled());
    expect(box("Code").value).toBe("VAT5");
    expect(box("Rate %").value).toBe("5");
    expect(box("Name").value).toBe("");
    expect(box("Jurisdiction").value).toBe("");
  });
});
