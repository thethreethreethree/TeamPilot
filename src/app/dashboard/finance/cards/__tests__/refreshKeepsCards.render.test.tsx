// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * A card registered, then a refresh that cannot be read: the cards stay on screen under the banner, instead of the
 * whole page turning into the could-not-load panel a second after "Card registered" (finance review 2026-12-24).
 */
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/finance/FinanceNav", () => ({ default: () => null }));
const toastApi = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => toastApi }));

import CardsPage from "../page";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const card = { id: "c1", label: "Ops Amex", last4: "4321", unmatched_count: 0, unmatched_total: 0 };

describe("Corporate cards", () => {
  it("a refresh that fails after a save keeps the cards and says they may be out of date", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
      if (init?.method === "POST") return json({ card: { id: "c2" } }, 201);
      reads += 1;
      if (reads === 1) return json({ cards: [card] });
      throw new TypeError("Failed to fetch");
    }));
    render(<CardsPage />);
    expect(await screen.findByText(/Ops Amex/)).toBeTruthy();
    fireEvent.change(screen.getByPlaceholderText("Ops Amex"), { target: { value: "Travel Visa" } });
    fireEvent.click(screen.getByRole("button", { name: /Register card/ }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("may be out of date");
    expect(screen.getAllByText(/Ops Amex/).length).toBeGreaterThan(0);
    await waitFor(() => expect(toastApi.success).toHaveBeenCalledWith("Card registered"));
  });

  it("a first load that fails still shows the could-not-load panel", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
    render(<CardsPage />);
    await waitFor(() => expect(document.body.textContent).toMatch(/couldn.t load|could not load/i));
    expect(document.body.textContent).not.toContain("may be out of date");
  });
});
