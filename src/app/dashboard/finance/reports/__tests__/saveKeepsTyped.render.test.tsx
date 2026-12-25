// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act, waitFor } from "@testing-library/react";

/** Saving a report (sweep 2026-12-25): a name typed while it saved is kept when it answers. */
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/finance/FinanceNav", () => ({ default: () => null }));
const toastApi = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => toastApi }));
vi.mock("@/components/finance/ReportSchedules", () => ({ default: () => null }));

import ReportsPage from "../page";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function mount() {
  const st = { posts: 0, release: () => {} };
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      st.posts += 1;
      await new Promise<void>((r) => { st.release = r; });
      return json({ id: "r1" });
    }
    return json({ reports: [] });
  }));
  render(<ReportsPage />);
  return st;
}
const nameBox = () => screen.getByPlaceholderText("Monthly burn") as HTMLInputElement;

describe("Reports: saving one", () => {
  it("a name typed while the last one saved is kept", async () => {
    const st = mount();
    await screen.findByPlaceholderText("Monthly burn");
    fireEvent.change(nameBox(), { target: { value: "Burn" } });
    fireEvent.click(screen.getByRole("button", { name: /^Save$/ }));
    await waitFor(() => expect(st.posts).toBe(1));
    fireEvent.change(nameBox(), { target: { value: "Quarterly revenue" } });
    await act(async () => { st.release(); });
    await waitFor(() => expect(toastApi.success).toHaveBeenCalled());
    expect(nameBox().value).toBe("Quarterly revenue");
  });

  it("a box still holding the name sent is cleared", async () => {
    const st = mount();
    await screen.findByPlaceholderText("Monthly burn");
    fireEvent.change(nameBox(), { target: { value: "Burn " } });
    fireEvent.click(screen.getByRole("button", { name: /^Save$/ }));
    await waitFor(() => expect(st.posts).toBe(1));
    await act(async () => { st.release(); });
    await waitFor(() => expect(nameBox().value).toBe(""));
  });
});
