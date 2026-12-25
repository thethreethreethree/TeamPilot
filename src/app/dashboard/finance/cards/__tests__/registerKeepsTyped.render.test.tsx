// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act, waitFor } from "@testing-library/react";

/** A card typed while the previous one registered is kept when it answers (sweep 2026-12-25). */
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

describe("Register card", () => {
  it("clears only the boxes that still hold what was sent", async () => {
    const st = { release: () => {} };
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        await new Promise<void>((r) => { st.release = r; });
        return json({ card: { id: "c2" } }, 201);
      }
      return json({ cards: [] });
    }));
    render(<CardsPage />);
    const name = await screen.findByPlaceholderText("Ops Amex") as HTMLInputElement;
    const last4 = screen.getByPlaceholderText("4321") as HTMLInputElement;
    await waitFor(() => expect(screen.getByRole("button", { name: /Register card/ })).toBeTruthy());
    fireEvent.change(name, { target: { value: "Travel Visa" } });
    fireEvent.change(last4, { target: { value: "1111" } });
    fireEvent.click(screen.getByRole("button", { name: /Register card/ }));
    fireEvent.change(name, { target: { value: "Fuel Card" } });
    await act(async () => { st.release(); });
    await waitFor(() => expect(toastApi.success).toHaveBeenCalled());
    expect(name.value).toBe("Fuel Card");
    expect(last4.value).toBe("");
  });
});
