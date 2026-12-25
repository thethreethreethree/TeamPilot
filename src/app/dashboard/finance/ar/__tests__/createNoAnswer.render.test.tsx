// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act, waitFor } from "@testing-library/react";

/**
 * A customer or invoice whose create got no answer: Add / Create waits until the input changes, and words typed while it
 * saved are kept when it answers (sweep 2026-12-25).
 */
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/finance/FinanceNav", () => ({ default: () => null }));
const toastApi = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => toastApi }));
vi.mock("@/components/ui/usePromptDialog", () => ({ usePromptDialog: () => [vi.fn(), null], useConfirmDialog: () => [vi.fn(), null] }));

import ArPage from "../page";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

type Post = "ok" | "drop" | "drop-landed";
function stub(post: Post, opts: { failReadsAfterPost?: boolean } = {}) {
  const st = {
    posts: 0,
    release: () => {},
    customers: [{ id: "c1", name: "Acme" }] as Array<{ id: string; name: string }>,
    invoices: [] as Array<Record<string, unknown>>,
  };
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      st.posts += 1;
      const b = JSON.parse(String(init.body)) as { name?: string; customerId?: string; invoiceNumber?: string; invoiceDate?: string };
      await new Promise<void>((r) => { st.release = r; });
      if (post !== "drop") {
        if (url.includes("/ar/customers")) st.customers.push({ id: `c${st.posts + 1}`, name: b.name ?? "" });
        else st.invoices.push({ id: `i${st.posts}`, customer_id: b.customerId, invoice_number: b.invoiceNumber, invoice_date: b.invoiceDate, status: "draft", total: 10, received: 0 });
      }
      if (post === "ok") return json({ ok: true, id: "x" });
      throw new TypeError("Failed to fetch");
    }
    if (opts.failReadsAfterPost && st.posts > 0) throw new TypeError("Failed to fetch");
    if (url.includes("/ar/customers")) return json({ customers: st.customers });
    if (url.includes("/ar/invoices")) return json({ invoices: st.invoices });
    if (url.includes("/accounts")) return json({ accounts: [{ id: "a4", code: "4000", name: "Sales", type: "revenue", is_active: true }] });
    return json({});
  }));
  render(<ArPage />);
  return st;
}
const nameBox = () => screen.getByLabelText("Customer name") as HTMLInputElement;
const addBtn = () => screen.getByRole("button", { name: /^Add$/ }) as HTMLButtonElement;
const numBox = () => screen.getByLabelText("Invoice #") as HTMLInputElement;
const createBtn = () => screen.getByRole("button", { name: /Create draft invoice/ }) as HTMLButtonElement;

async function fillInvoice() {
  await screen.findByRole("option", { name: "4000 Sales" });
  fireEvent.change(screen.getByLabelText("Customer"), { target: { value: "c1" } });
  fireEvent.change(numBox(), { target: { value: "INV-9" } });
  fireEvent.change(screen.getByLabelText("Invoice date"), { target: { value: "2026-12-01" } });
  fireEvent.change(screen.getByLabelText("Revenue account"), { target: { value: "a4" } });
  fireEvent.change(screen.getAllByLabelText("Amount")[0]!, { target: { value: "10" } });
}

describe("AR customer add", () => {
  it("a name typed while the add saved is kept when it answers", async () => {
    const st = stub("ok");
    await screen.findByRole("option", { name: "Acme" });
    fireEvent.change(nameBox(), { target: { value: "Beta" } });
    fireEvent.click(addBtn());
    fireEvent.change(nameBox(), { target: { value: "Gamma" } });
    await act(async () => { st.release(); });
    await waitFor(() => expect(toastApi.success).toHaveBeenCalled());
    expect(nameBox().value).toBe("Gamma");
  });

  it("no answer and not in the list: Add holds until the name changes", async () => {
    const st = stub("drop");
    await screen.findByRole("option", { name: "Acme" });
    fireEvent.change(nameBox(), { target: { value: "Beta" } });
    fireEvent.click(addBtn());
    await act(async () => { st.release(); });
    expect((await screen.findByRole("status")).textContent).toMatch(/customer may have been added\. Check the list below, then change the name/);
    expect(addBtn().disabled).toBe(true);
    fireEvent.click(addBtn());
    expect(st.posts).toBe(1);
    expect(nameBox().value).toBe("Beta");
    fireEvent.change(nameBox(), { target: { value: "Beta Ltd" } });
    expect(addBtn().disabled).toBe(false);
  });

  it("no answer and the list could not be read: says so, never that it was checked", async () => {
    const st = stub("drop", { failReadsAfterPost: true });
    await screen.findByRole("option", { name: "Acme" });
    fireEvent.change(nameBox(), { target: { value: "Beta" } });
    fireEvent.click(addBtn());
    await act(async () => { st.release(); });
    expect((await screen.findByRole("status")).textContent).toMatch(/the list could not be read again/);
    expect(addBtn().disabled).toBe(true);
  });

  it("no answer but the list shows the customer: the box clears and Add is free", async () => {
    const st = stub("drop-landed");
    await screen.findByRole("option", { name: "Acme" });
    fireEvent.change(nameBox(), { target: { value: "Beta" } });
    fireEvent.click(addBtn());
    await act(async () => { st.release(); });
    await waitFor(() => expect(nameBox().value).toBe(""));
    expect(screen.queryByRole("status")).toBeNull();
    expect(toastApi.success).toHaveBeenCalled();
  });
});

describe("AR invoice create", () => {
  it("an invoice number typed while the invoice saved is kept when it answers", async () => {
    const st = stub("ok");
    await fillInvoice();
    fireEvent.click(createBtn());
    fireEvent.change(numBox(), { target: { value: "INV-10" } });
    await act(async () => { st.release(); });
    await waitFor(() => expect(toastApi.success).toHaveBeenCalled());
    expect(numBox().value).toBe("INV-10");
  });

  it("no answer and not in the invoices: Create holds until the invoice changes", async () => {
    const st = stub("drop");
    await fillInvoice();
    fireEvent.click(createBtn());
    await act(async () => { st.release(); });
    expect((await screen.findByRole("status")).textContent).toMatch(/invoice may have been created\. Check the invoices below/);
    expect(createBtn().disabled).toBe(true);
    fireEvent.click(createBtn());
    expect(st.posts).toBe(1);
    fireEvent.change(numBox(), { target: { value: "INV-9B" } });
    expect(createBtn().disabled).toBe(false);
  });

  it("no answer but the invoice is in the list: the number clears", async () => {
    const st = stub("drop-landed");
    await fillInvoice();
    fireEvent.click(createBtn());
    await act(async () => { st.release(); });
    await waitFor(() => expect(numBox().value).toBe(""));
    expect(screen.queryByRole("status")).toBeNull();
  });
});
