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
import BankingPage from "../page";

// Sweep 2026-12-25: a field changed while a bank account saved was wiped when it answered.
describe("Banking: what was typed during a save", () => {
  it("a name and last 4 changed while the account saved are kept; the institution sent is cleared", async () => {
    const st = stub((url) =>
      url.includes("/bank/accounts") ? { accounts: [] }
        : url.includes("/accounts") ? { accounts: [{ id: "g1", code: "1000", name: "Cash", type: "asset", is_active: true }] }
        : {},
    );
    render(<BankingPage />);
    await screen.findByText(/1000 Cash/);
    fireEvent.change(box("Account name"), { target: { value: "Operating" } });
    fireEvent.change(box("Institution"), { target: { value: "First Bank" } });
    fireEvent.change(box("Last 4"), { target: { value: "1234" } });
    fireEvent.change(screen.getByLabelText("Cash GL account"), { target: { value: "g1" } });
    fireEvent.click(screen.getByRole("button", { name: /Add account|Add bank|Add/ }));
    fireEvent.change(box("Account name"), { target: { value: "Payroll" } });
    fireEvent.change(box("Last 4"), { target: { value: "9876" } });
    await act(async () => { st.release(); });
    await waitFor(() => expect(toastApi.success).toHaveBeenCalledWith("Bank account added"));
    expect(box("Account name").value).toBe("Payroll");
    expect(box("Last 4").value).toBe("9876");
    expect(box("Institution").value).toBe("");
  });
});
