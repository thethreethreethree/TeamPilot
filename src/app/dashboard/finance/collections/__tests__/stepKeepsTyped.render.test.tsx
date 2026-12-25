// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act, waitFor } from "@testing-library/react";

/** Adding a ladder step (sweep 2026-12-25): words typed in "What happens" while it saved are kept when it answers. */
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/finance/FinanceNav", () => ({ default: () => null }));
const toastApi = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => toastApi }));

import CollectionsPage from "../page";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function mount() {
  const st = { puts: 0, release: () => {} };
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method === "PUT") {
      st.puts += 1;
      await new Promise<void>((r) => { st.release = r; });
      return json({ ok: true });
    }
    return json({ worklist: [], policies: [] });
  }));
  render(<CollectionsPage />);
  return st;
}
const label = () => screen.getByPlaceholderText("Gentle reminder") as HTMLInputElement;

describe("Collections: adding a step", () => {
  it("a step typed while the last one saved is kept", async () => {
    const st = mount();
    await screen.findByPlaceholderText("Gentle reminder");
    fireEvent.change(label(), { target: { value: "Reminder email" } });
    fireEvent.click(screen.getByRole("button", { name: "Add step" }));
    await waitFor(() => expect(st.puts).toBe(1));
    fireEvent.change(label(), { target: { value: "Firm phone call" } });
    await act(async () => { st.release(); });
    await waitFor(() => expect(toastApi.success).toHaveBeenCalled());
    expect(label().value).toBe("Firm phone call");
  });

  it("a box still holding the step sent is cleared", async () => {
    const st = mount();
    await screen.findByPlaceholderText("Gentle reminder");
    fireEvent.change(label(), { target: { value: "Reminder email" } });
    fireEvent.click(screen.getByRole("button", { name: "Add step" }));
    await waitFor(() => expect(st.puts).toBe(1));
    await act(async () => { st.release(); });
    await waitFor(() => expect(label().value).toBe(""));
  });
});
