// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act, waitFor, within } from "@testing-library/react";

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
function stub(post: Post, opts: { failReadsAfterPost?: boolean; invoices?: Array<Record<string, unknown>> } = {}) {
  const st = {
    posts: 0,
    release: () => {},
    customers: [{ id: "c1", name: "Acme" }] as Array<{ id: string; name: string }>,
    invoices: [...(opts.invoices ?? [])] as Array<Record<string, unknown>>,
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

  // Supervisor round 39, broken 2: the name is unique per company, so Add is never held; a second press is refused or adds it once.
  it("no answer and not in the list: Add stays free and a second press sends the same name once", async () => {
    const st = stub("drop");
    await screen.findByRole("option", { name: "Acme" });
    fireEvent.change(nameBox(), { target: { value: "Beta" } });
    fireEvent.click(addBtn());
    await act(async () => { st.release(); });
    expect((await screen.findByRole("status")).textContent).toMatch(/this customer is not in the list read just now, so it was probably not added: pressing Add sends it once more/);
    expect(addBtn().disabled).toBe(false);
    expect(nameBox().value).toBe("Beta");
    const posts = () => vi.mocked(fetch).mock.calls.filter(([, i]) => (i as RequestInit | undefined)?.method === "POST");
    fireEvent.click(addBtn());
    fireEvent.click(addBtn());
    await waitFor(() => expect(st.posts).toBe(2));
    expect(posts()[1]![1]?.body).toBe(posts()[0]![1]?.body);
    await act(async () => { st.release(); });
    expect(st.posts).toBe(2);
  });

  it("no answer and the list could not be read: says so, never that it was checked", async () => {
    const st = stub("drop", { failReadsAfterPost: true });
    await screen.findByRole("option", { name: "Acme" });
    fireEvent.change(nameBox(), { target: { value: "Beta" } });
    fireEvent.click(addBtn());
    await act(async () => { st.release(); });
    expect((await screen.findByRole("status")).textContent).toMatch(/the list could not be read again/);
    expect(screen.queryByText(/read just now/)).toBeNull();
    // A second press is allowed: a name already added is refused by the unique key (supervisor round 39, broken 2).
    expect(addBtn().disabled).toBe(false);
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

  // Supervisor round 39, broken 2: a invoice the invoices read again do not show could only be sent again by changing it.
  it("no answer and not in the invoices: Create again anyway sends the same invoice once; a line touched and put back stays held", async () => {
    const st = stub("drop");
    await fillInvoice();
    fireEvent.click(createBtn());
    await act(async () => { st.release(); });
    expect((await screen.findByRole("status")).textContent).toBe(
      "The server did not answer, and this invoice is not in the invoices read just now, so it was probably not created: pressing Create again anyway sends it once more.",
    );
    const again = () => screen.getByRole("button", { name: "Create again anyway" }) as HTMLButtonElement;
    expect(again().disabled).toBe(false);
    // Lines are compared by what they say: touching the amount and putting it back keeps the deliberate press.
    fireEvent.change(screen.getAllByLabelText("Amount")[0]!, { target: { value: "11" } });
    expect(screen.getByRole("button", { name: "Create draft invoice" })).toBeTruthy();
    fireEvent.change(screen.getAllByLabelText("Amount")[0]!, { target: { value: "10" } });
    const posts = () => vi.mocked(fetch).mock.calls.filter(([, i]) => (i as RequestInit | undefined)?.method === "POST");
    fireEvent.click(again());
    fireEvent.click(again());
    await waitFor(() => expect(st.posts).toBe(2));
    expect(posts()[1]![1]?.body).toBe(posts()[0]![1]?.body);
    await act(async () => { st.release(); });
    expect(st.posts).toBe(2);
  });

  it("no answer and the invoices could not be read: Create waits, never says read again, and Try again settles it", async () => {
    const opts = { failReadsAfterPost: true };
    const st = stub("drop", opts);
    await fillInvoice();
    fireEvent.click(createBtn());
    await act(async () => { st.release(); });
    const line = await screen.findByText("The server did not answer, so this invoice may have been created, and the invoices could not be read again. Check in a moment before creating it again.");
    expect(line.closest("[role]")?.getAttribute("role")).toBe("alert");
    expect(screen.queryByText(/read just now/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Create again anyway" })).toBeNull();
    expect(createBtn().disabled).toBe(true);
    opts.failReadsAfterPost = false;
    await act(async () => { fireEvent.click(within(line.closest("[role]") as HTMLElement).getByRole("button", { name: "Try again" })); });
    expect(await screen.findByRole("button", { name: "Create again anyway" })).toBeTruthy();
    expect(st.posts).toBe(1);
  });

  // Review round 41, ARP1: an older invoice with this customer and number, listed before the press, is not this one.
  const OLDER = { id: "i0", customer_id: "c1", invoice_number: "INV-9", invoice_date: "2026-11-01", status: "draft", total: 10, received: 0 };
  it("no answer and only an older matching invoice in the list: not called created", async () => {
    const st = stub("drop", { invoices: [OLDER] });
    await fillInvoice();
    fireEvent.click(createBtn());
    await act(async () => { st.release(); });
    expect((await screen.findByRole("status")).textContent).toMatch(/this invoice is not in the invoices read just now/);
    expect(toastApi.success).not.toHaveBeenCalled();
    expect(numBox().value).toBe("INV-9");
  });

  it("Try again after a failed read compares with the invoices before the press, so an older matching invoice is not called created", async () => {
    const opts = { failReadsAfterPost: true, invoices: [OLDER] };
    const st = stub("drop", opts);
    await fillInvoice();
    fireEvent.click(createBtn());
    await act(async () => { st.release(); });
    const line = await screen.findByText(/the invoices could not be read again/);
    opts.failReadsAfterPost = false;
    await act(async () => { fireEvent.click(within(line.closest("[role]") as HTMLElement).getByRole("button", { name: "Try again" })); });
    expect(await screen.findByRole("button", { name: "Create again anyway" })).toBeTruthy();
    expect(toastApi.success).not.toHaveBeenCalled();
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
