// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act, waitFor } from "@testing-library/react";

/**
 * A vendor or bill whose create got no answer: Add / Create waits until the input changes, and words typed while it
 * saved are kept when it answers (sweep 2026-12-25).
 */
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/finance/FinanceNav", () => ({ default: () => null }));
const toastApi = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => toastApi }));
vi.mock("@/components/ui/usePromptDialog", () => ({ usePromptDialog: () => [vi.fn(), null], useConfirmDialog: () => [vi.fn(), null] }));

import ApPage from "../page";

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
    vendors: [{ id: "v1", name: "Acme" }] as Array<{ id: string; name: string }>,
    bills: [] as Array<Record<string, unknown>>,
  };
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      st.posts += 1;
      const b = JSON.parse(String(init.body)) as { name?: string; vendorId?: string; billNumber?: string; billDate?: string };
      await new Promise<void>((r) => { st.release = r; });
      if (post !== "drop") {
        if (url.includes("/ap/vendors")) st.vendors.push({ id: `v${st.posts + 1}`, name: b.name ?? "" });
        else st.bills.push({ id: `b${st.posts}`, vendor_id: b.vendorId, bill_number: b.billNumber, bill_date: b.billDate, status: "draft", total: 10, paid: 0 });
      }
      if (post === "ok") return json({ ok: true, id: "x" });
      throw new TypeError("Failed to fetch");
    }
    if (opts.failReadsAfterPost && st.posts > 0) throw new TypeError("Failed to fetch");
    if (url.includes("/ap/vendors")) return json({ vendors: st.vendors });
    if (url.includes("/ap/bills")) return json({ bills: st.bills });
    if (url.includes("/accounts")) return json({ accounts: [{ id: "a5", code: "5000", name: "Supplies", type: "expense", is_active: true }] });
    return json({});
  }));
  render(<ApPage />);
  return st;
}
const vendorBox = () => screen.getByLabelText("Vendor name") as HTMLInputElement;
const addVendor = () => screen.getByRole("button", { name: /^Add$/ }) as HTMLButtonElement;
const billNo = () => screen.getByLabelText("Bill #") as HTMLInputElement;
const createBill = () => screen.getByRole("button", { name: /Create draft bill/ }) as HTMLButtonElement;

async function fillBill() {
  await screen.findByRole("option", { name: "5000 Supplies" });
  fireEvent.change(screen.getByLabelText("Vendor"), { target: { value: "v1" } });
  fireEvent.change(billNo(), { target: { value: "INV-9" } });
  fireEvent.change(screen.getByLabelText("Bill date"), { target: { value: "2026-12-01" } });
  fireEvent.change(screen.getByLabelText("Account"), { target: { value: "a5" } });
  fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "10" } });
}

describe("AP vendor add", () => {
  it("a name typed while the add saved is kept when it answers", async () => {
    const st = stub("ok");
    await screen.findByRole("option", { name: "Acme" });
    fireEvent.change(vendorBox(), { target: { value: "Beta" } });
    fireEvent.click(addVendor());
    fireEvent.change(vendorBox(), { target: { value: "Gamma" } });
    await act(async () => { st.release(); });
    await waitFor(() => expect(toastApi.success).toHaveBeenCalled());
    expect(vendorBox().value).toBe("Gamma");
  });

  it("no answer and not in the list: Add holds until the name changes", async () => {
    const st = stub("drop");
    await screen.findByRole("option", { name: "Acme" });
    fireEvent.change(vendorBox(), { target: { value: "Beta" } });
    fireEvent.click(addVendor());
    await act(async () => { st.release(); });
    expect((await screen.findByRole("status")).textContent).toMatch(/may have been added\. Check the list below, then change the name/);
    expect(addVendor().disabled).toBe(true);
    fireEvent.click(addVendor());
    expect(st.posts).toBe(1);
    expect(vendorBox().value).toBe("Beta");
    fireEvent.change(vendorBox(), { target: { value: "Beta Ltd" } });
    expect(addVendor().disabled).toBe(false);
  });

  it("no answer and the list could not be read: says so, never that it was checked", async () => {
    const st = stub("drop", { failReadsAfterPost: true });
    await screen.findByRole("option", { name: "Acme" });
    fireEvent.change(vendorBox(), { target: { value: "Beta" } });
    fireEvent.click(addVendor());
    await act(async () => { st.release(); });
    expect((await screen.findByRole("status")).textContent).toMatch(/the list could not be read again/);
    expect(addVendor().disabled).toBe(true);
  });

  it("no answer but the list shows the vendor: the box clears and Add is free", async () => {
    const st = stub("drop-landed");
    await screen.findByRole("option", { name: "Acme" });
    fireEvent.change(vendorBox(), { target: { value: "Beta" } });
    fireEvent.click(addVendor());
    await act(async () => { st.release(); });
    await waitFor(() => expect(vendorBox().value).toBe(""));
    expect(screen.queryByRole("status")).toBeNull();
    expect(toastApi.success).toHaveBeenCalled();
  });
});

describe("AP bill create", () => {
  it("a bill number typed while the bill saved is kept when it answers", async () => {
    const st = stub("ok");
    await fillBill();
    fireEvent.click(createBill());
    fireEvent.change(billNo(), { target: { value: "INV-10" } });
    await act(async () => { st.release(); });
    await waitFor(() => expect(toastApi.success).toHaveBeenCalled());
    expect(billNo().value).toBe("INV-10");
  });

  it("no answer and not in the bills: Create holds until the bill changes", async () => {
    const st = stub("drop");
    await fillBill();
    fireEvent.click(createBill());
    await act(async () => { st.release(); });
    expect((await screen.findByRole("status")).textContent).toMatch(/may have been created\. Check the bills below/);
    expect(createBill().disabled).toBe(true);
    fireEvent.click(createBill());
    expect(st.posts).toBe(1);
    fireEvent.change(billNo(), { target: { value: "INV-9B" } });
    expect(createBill().disabled).toBe(false);
  });

  it("no answer but the bill is in the list: the number clears", async () => {
    const st = stub("drop-landed");
    await fillBill();
    fireEvent.click(createBill());
    await act(async () => { st.release(); });
    await waitFor(() => expect(billNo().value).toBe(""));
    expect(screen.queryByRole("status")).toBeNull();
  });
});
