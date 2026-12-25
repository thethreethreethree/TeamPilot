// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act, waitFor } from "@testing-library/react";

vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/finance/FinanceNav", () => ({ default: () => null }));
const toastApi = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => toastApi }));
vi.mock("@/components/ui/usePromptDialog", () => ({ usePromptDialog: () => [vi.fn(), null], useConfirmDialog: () => [vi.fn(), null] }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });
/** Every POST waits for release(); reads answer from `reads`. */
function stub(reads: (url: string) => unknown) {
  const st = { posts: 0, release: () => {} };
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      st.posts += 1;
      await new Promise<void>((r) => { st.release = r; });
      return json({ ok: true, id: "new1" });
    }
    return json(reads(url));
  }));
  return st;
}
const box = (label: string) => screen.getByLabelText(label) as HTMLInputElement;
import PeriodsPage from "../page";

// Sweep 2026-12-25: a field changed while a period saved was wiped when it answered.
describe("Fiscal periods: what was typed during a save", () => {
  it("a name changed while the period saved is kept; the dates sent are cleared", async () => {
    const st = stub(() => ({ periods: [] }));
    render(<PeriodsPage />);
    fireEvent.change(box("Name"), { target: { value: "2027" } });
    fireEvent.change(box("Period start"), { target: { value: "2027-01-01" } });
    fireEvent.change(box("Period end"), { target: { value: "2027-12-31" } });
    fireEvent.click(screen.getByRole("button", { name: /Create|Add/ }));
    fireEvent.change(box("Name"), { target: { value: "FY2027" } });
    fireEvent.change(box("Period end"), { target: { value: "2027-06-30" } });
    await act(async () => { st.release(); });
    await waitFor(() => expect(toastApi.success).toHaveBeenCalledWith("Period created"));
    expect(box("Name").value).toBe("FY2027");
    expect(box("Period end").value).toBe("2027-06-30");
    expect(box("Period start").value).toBe("");
  });
});
