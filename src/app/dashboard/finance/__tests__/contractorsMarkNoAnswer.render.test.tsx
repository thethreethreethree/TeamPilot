// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * Supervisor B2 (round 27). Marking a vendor 1099 with no answer said "check before trying again" and read nothing, so
 * the box showed the old state. It now reads the worksheet again (and titles the toast "Not sure it went through").
 */
const toastError = vi.hoisted(() => vi.fn());
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/finance/FinanceNav", () => ({ default: () => null }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ success: vi.fn(), error: toastError, info: vi.fn() }) }));

import ContractorsPage from "../contractors/page";
import { UNSURE_TITLE, MAY_HAVE_GONE_THROUGH } from "@/lib/http/fetchJson";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  toastError.mockReset();
});

describe("Contractors: marking a vendor with no answer", () => {
  it("reads the worksheet again, so the box shows what holds", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
      if (init?.method === "POST") throw new TypeError("Failed to fetch");
      reads++;
      // The second read is the server's state after the write landed: now a 1099 contractor.
      return { ok: true, status: 200, json: async () => ({ year: 2026, rows: [], blockers: [], vendors: [{ id: "v1", name: "Ace Plumbing", is_1099: reads > 1, tax_id: null }] }) };
    }));
    render(<ContractorsPage />);
    const box = (await screen.findByRole("checkbox")) as HTMLInputElement;
    expect(box.checked).toBe(false);
    fireEvent.click(box);
    await waitFor(() => expect(reads).toBe(2));
    await waitFor(() => expect((screen.getByRole("checkbox") as HTMLInputElement).checked).toBe(true));
    expect(toastError).toHaveBeenCalledWith(UNSURE_TITLE, MAY_HAVE_GONE_THROUGH);
  });
});
