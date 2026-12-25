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
import PosPage from "../page";

// Sweep 2026-12-25: a PO number or amount changed while a PO saved was wiped when it answered.
describe("Purchase orders: what was typed during a save", () => {
  it("a number and an amount changed while the PO saved are kept", async () => {
    const st = stub((url) =>
      url.includes("/ap/vendors") ? { vendors: [{ id: "v1", name: "Acme" }] }
        : url.includes("/ap/pos") ? { pos: [] }
        : url.includes("/accounts") ? { accounts: [{ id: "a1", code: "6000", name: "Supplies", type: "expense", is_active: true }] }
        : {},
    );
    render(<PosPage />);
    await screen.findByText("Acme");
    fireEvent.change(screen.getByLabelText("Vendor"), { target: { value: "v1" } });
    fireEvent.change(box("PO #"), { target: { value: "PO-1" } });
    fireEvent.change(box("Order date"), { target: { value: "2026-12-25" } });
    fireEvent.change(screen.getByLabelText("Account"), { target: { value: "a1" } });
    fireEvent.change(box("Amount"), { target: { value: "100" } });
    fireEvent.click(screen.getByRole("button", { name: /Create draft PO/ }));
    fireEvent.change(box("PO #"), { target: { value: "PO-2" } });
    fireEvent.change(box("Amount"), { target: { value: "250" } });
    await act(async () => { st.release(); });
    await waitFor(() => expect(toastApi.success).toHaveBeenCalledWith("Draft PO created"));
    expect(box("PO #").value).toBe("PO-2");
    expect(box("Amount").value).toBe("250");
  });

  it("boxes still holding what was sent are cleared", async () => {
    const st = stub((url) =>
      url.includes("/ap/vendors") ? { vendors: [{ id: "v1", name: "Acme" }] }
        : url.includes("/ap/pos") ? { pos: [] }
        : url.includes("/accounts") ? { accounts: [{ id: "a1", code: "6000", name: "Supplies", type: "expense", is_active: true }] }
        : {},
    );
    render(<PosPage />);
    await screen.findByText("Acme");
    fireEvent.change(screen.getByLabelText("Vendor"), { target: { value: "v1" } });
    fireEvent.change(box("PO #"), { target: { value: "PO-1" } });
    fireEvent.change(box("Order date"), { target: { value: "2026-12-25" } });
    fireEvent.change(screen.getByLabelText("Account"), { target: { value: "a1" } });
    fireEvent.change(box("Amount"), { target: { value: "100" } });
    fireEvent.click(screen.getByRole("button", { name: /Create draft PO/ }));
    await act(async () => { st.release(); });
    await waitFor(() => expect(box("PO #").value).toBe(""));
    expect(box("Amount").value).toBe("");
  });
});
