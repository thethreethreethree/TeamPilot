// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act, waitFor, within } from "@testing-library/react";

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
function stub(post: Post, opts: { failReadsAfterPost?: boolean; bills?: Array<Record<string, unknown>> } = {}) {
  const st = {
    posts: 0,
    release: () => {},
    vendors: [{ id: "v1", name: "Acme" }] as Array<{ id: string; name: string }>,
    bills: [...(opts.bills ?? [])] as Array<Record<string, unknown>>,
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

  // Supervisor round 39, broken 2: the name is unique per company, so Add is never held; a second press is refused or adds it once.
  it("no answer and not in the list: Add stays free and a second press sends the same name once", async () => {
    const st = stub("drop");
    await screen.findByRole("option", { name: "Acme" });
    fireEvent.change(vendorBox(), { target: { value: "Beta" } });
    fireEvent.click(addVendor());
    await act(async () => { st.release(); });
    expect((await screen.findByRole("status")).textContent).toMatch(/this vendor is not in the list read just now, so it was probably not added: pressing Add sends it once more/);
    expect(addVendor().disabled).toBe(false);
    expect(vendorBox().value).toBe("Beta");
    const posts = () => vi.mocked(fetch).mock.calls.filter(([, i]) => (i as RequestInit | undefined)?.method === "POST");
    fireEvent.click(addVendor());
    fireEvent.click(addVendor());
    await waitFor(() => expect(st.posts).toBe(2));
    expect(posts()[1]![1]?.body).toBe(posts()[0]![1]?.body);
    await act(async () => { st.release(); });
    expect(st.posts).toBe(2);
  });

  it("no answer and the list could not be read: says so, never that it was checked", async () => {
    const st = stub("drop", { failReadsAfterPost: true });
    await screen.findByRole("option", { name: "Acme" });
    fireEvent.change(vendorBox(), { target: { value: "Beta" } });
    fireEvent.click(addVendor());
    await act(async () => { st.release(); });
    expect((await screen.findByRole("status")).textContent).toMatch(/the list could not be read again/);
    expect(screen.queryByText(/read just now/)).toBeNull();
    // A second press is allowed: a name already added is refused by the unique key (supervisor round 39, broken 2).
    expect(addVendor().disabled).toBe(false);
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

  // Supervisor round 39, broken 2: a bill the bills read again do not show could only be sent again by changing it.
  it("no answer and not in the bills: Create again anyway sends the same bill once; a line touched and put back stays held", async () => {
    const st = stub("drop");
    await fillBill();
    fireEvent.click(createBill());
    await act(async () => { st.release(); });
    expect((await screen.findByRole("status")).textContent).toBe(
      "The server did not answer, and this bill is not in the bills read just now, so it was probably not created: pressing Create again anyway sends it once more.",
    );
    const again = () => screen.getByRole("button", { name: "Create again anyway" }) as HTMLButtonElement;
    expect(again().disabled).toBe(false);
    // Lines are compared by what they say: touching the amount and putting it back keeps the deliberate press.
    fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "11" } });
    expect(screen.getByRole("button", { name: "Create draft bill" })).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "10" } });
    const posts = () => vi.mocked(fetch).mock.calls.filter(([, i]) => (i as RequestInit | undefined)?.method === "POST");
    fireEvent.click(again());
    fireEvent.click(again());
    await waitFor(() => expect(st.posts).toBe(2));
    expect(posts()[1]![1]?.body).toBe(posts()[0]![1]?.body);
    await act(async () => { st.release(); });
    expect(st.posts).toBe(2);
  });

  it("no answer and the bills could not be read: Create waits, never says read again, and Try again settles it", async () => {
    const opts = { failReadsAfterPost: true };
    const st = stub("drop", opts);
    await fillBill();
    fireEvent.click(createBill());
    await act(async () => { st.release(); });
    const line = await screen.findByText("The server did not answer, so this bill may have been created, and the bills could not be read again. Check in a moment before creating it again.");
    expect(line.closest("[role]")?.getAttribute("role")).toBe("alert");
    expect(screen.queryByText(/read just now/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Create again anyway" })).toBeNull();
    expect(createBill().disabled).toBe(true);
    opts.failReadsAfterPost = false;
    await act(async () => { fireEvent.click(within(line.closest("[role]") as HTMLElement).getByRole("button", { name: "Try again" })); });
    expect(await screen.findByRole("button", { name: "Create again anyway" })).toBeTruthy();
    expect(st.posts).toBe(1);
  });

  // Review round 41, APP1/APP3: an older bill with this vendor and number, listed before the press, is not this one.
  const OLDER = { id: "b0", vendor_id: "v1", bill_number: "INV-9", bill_date: "2026-11-01", status: "draft", total: 10, paid: 0 };
  it("no answer and only an older matching bill in the list: not called created", async () => {
    const st = stub("drop", { bills: [OLDER] });
    await fillBill();
    fireEvent.click(createBill());
    await act(async () => { st.release(); });
    expect((await screen.findByRole("status")).textContent).toMatch(/this bill is not in the bills read just now/);
    expect(toastApi.success).not.toHaveBeenCalled();
    expect(billNo().value).toBe("INV-9");
  });

  it("Try again after a failed read compares with the bills before the press, so an older matching bill is not called created", async () => {
    const opts = { failReadsAfterPost: true, bills: [OLDER] };
    const st = stub("drop", opts);
    await fillBill();
    fireEvent.click(createBill());
    await act(async () => { st.release(); });
    const line = await screen.findByText(/the bills could not be read again/);
    opts.failReadsAfterPost = false;
    await act(async () => { fireEvent.click(within(line.closest("[role]") as HTMLElement).getByRole("button", { name: "Try again" })); });
    expect(await screen.findByRole("button", { name: "Create again anyway" })).toBeTruthy();
    expect(toastApi.success).not.toHaveBeenCalled();
    expect(billNo().value).toBe("INV-9");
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
