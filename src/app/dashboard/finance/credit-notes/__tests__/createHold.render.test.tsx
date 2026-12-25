// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act, waitFor } from "@testing-library/react";

/**
 * Creating a credit note (sweep 2026-12-25): words typed while it saved are kept when it answers, and a note whose
 * create got no answer holds Create until a box changes, unless the list read again shows it landed.
 */
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/finance/FinanceNav", () => ({ default: () => null }));
const toastApi = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => toastApi }));

import CreditNotesPage from "../page";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

type Post = "ok" | "drop" | "drop-landed";
function mount(post: Post) {
  const st = { posts: 0, release: () => {}, notes: [] as Array<Record<string, unknown>> };
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      st.posts += 1;
      const b = JSON.parse(String(init.body)) as { invoiceId: string; creditNumber: string; creditDate: string; reason?: string };
      await new Promise<void>((r) => { st.release = r; });
      if (post !== "drop") st.notes.push({ id: `n${st.posts}`, credit_number: b.creditNumber, credit_date: b.creditDate, invoice_id: b.invoiceId, status: "draft", reason: b.reason ?? null, total: 10 });
      if (post === "ok") return json({ ok: true });
      throw new TypeError("Failed to fetch");
    }
    if (url.includes("/ar/customers")) return json({ customers: [{ id: "c1", name: "Acme" }] });
    if (url.includes("/ar/invoices")) return json({ invoices: [{ id: "i1", invoice_number: "INV-1", customer_id: "c1", status: "sent" }] });
    if (url.includes("/ar/credit-notes")) return json({ creditNotes: st.notes });
    if (url.includes("/accounts")) return json({ accounts: [{ id: "a1", code: "1100", name: "AR", type: "asset" }] });
    return json({});
  }));
  render(<CreditNotesPage />);
  return st;
}
const box = (label: string) => screen.getByLabelText(label) as HTMLInputElement;
const createBtn = () => screen.getByRole("button", { name: /Create draft credit note/ }) as HTMLButtonElement;
async function fill() {
  await screen.findByRole("option", { name: "INV-1" });
  fireEvent.change(box("Customer"), { target: { value: "c1" } });
  fireEvent.change(box("Invoice"), { target: { value: "i1" } });
  fireEvent.change(box("Credit #"), { target: { value: "CN-1" } });
  fireEvent.change(box("Credit note date"), { target: { value: "2026-12-20" } });
  fireEvent.change(box("Amount"), { target: { value: "10" } });
  fireEvent.change(box("Reason"), { target: { value: "Damaged" } });
}

describe("Credit notes: creating one", () => {
  it("a reason typed while it saved is kept; the boxes still as sent are cleared", async () => {
    const st = mount("ok");
    await fill();
    fireEvent.click(createBtn());
    await waitFor(() => expect(st.posts).toBe(1));
    fireEvent.change(box("Reason"), { target: { value: "Damaged in transit" } });
    await act(async () => { st.release(); });
    await waitFor(() => expect(box("Credit #").value).toBe(""));
    expect(box("Amount").value).toBe("");
    expect(box("Reason").value).toBe("Damaged in transit");
  });

  it("no answer and not in the list: Create holds until a box changes", async () => {
    const st = mount("drop");
    await fill();
    fireEvent.click(createBtn());
    await waitFor(() => expect(st.posts).toBe(1));
    await act(async () => { st.release(); });
    expect((await screen.findByRole("status")).textContent).toMatch(/may have been created\. Check the list below, then change a box/);
    expect(createBtn().disabled).toBe(true);
    fireEvent.click(createBtn());
    expect(st.posts).toBe(1);
    expect(box("Credit #").value).toBe("CN-1");
    fireEvent.change(box("Credit #"), { target: { value: "CN-2" } });
    expect(createBtn().disabled).toBe(false);
  });

  it("no answer but the list read again shows it: the boxes clear with no hold", async () => {
    const st = mount("drop-landed");
    await fill();
    fireEvent.click(createBtn());
    await waitFor(() => expect(st.posts).toBe(1));
    await act(async () => { st.release(); });
    await waitFor(() => expect(box("Credit #").value).toBe(""));
    expect(screen.queryByText(/may have been created/)).toBeNull();
    expect(createBtn().disabled).toBe(false);
  });
});
