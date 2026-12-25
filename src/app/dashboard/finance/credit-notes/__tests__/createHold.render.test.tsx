// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act, waitFor, within } from "@testing-library/react";

/**
 * Creating a credit note (sweep 2026-12-25): words typed while it saved are kept when it answers, and a note whose
 * create got no answer holds Create, unless the list read again shows it landed; a read that shows nothing offers
 * "Create again anyway" (supervisor round 39, broken 2).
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

type Post = "ok" | "drop" | "drop-landed" | "drop-other";
function mount(post: Post, seed: Array<Record<string, unknown>> = []) {
  const st = { posts: 0, release: () => {}, failReads: false, notes: [...seed] as Array<Record<string, unknown>> };
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      st.posts += 1;
      const b = JSON.parse(String(init.body)) as { invoiceId: string; creditNumber: string; creditDate: string; reason?: string };
      await new Promise<void>((r) => { st.release = r; });
      // drop-other: someone else's note on the same invoice, with another number, lands while this answer is lost.
      if (post === "drop-other") st.notes.push({ id: `o${st.posts}`, credit_number: "CN-OTHER", credit_date: b.creditDate, invoice_id: b.invoiceId, status: "draft", reason: null, total: 10 });
      else if (post !== "drop") st.notes.push({ id: `n${st.posts}`, credit_number: b.creditNumber, credit_date: b.creditDate, invoice_id: b.invoiceId, status: "draft", reason: b.reason ?? null, total: 10 });
      if (post === "ok") return json({ ok: true });
      throw new TypeError("Failed to fetch");
    }
    if (st.failReads) throw new TypeError("Failed to fetch");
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

  // Supervisor round 39, broken 2: a note the list read again does not show could only be sent again by changing a box.
  it("no answer and not in the list: Create again anyway sends the same note once; editing brings back Create", async () => {
    const st = mount("drop");
    await fill();
    fireEvent.click(createBtn());
    await waitFor(() => expect(st.posts).toBe(1));
    await act(async () => { st.release(); });
    expect((await screen.findByRole("status")).textContent).toBe(
      "The server did not answer, and this credit note is not in the list read just now, so it was probably not created: pressing Create again anyway sends it once more.",
    );
    const again = () => screen.getByRole("button", { name: "Create again anyway" }) as HTMLButtonElement;
    expect(again().disabled).toBe(false);
    expect(box("Credit #").value).toBe("CN-1");
    fireEvent.change(box("Credit #"), { target: { value: "CN-2" } });
    expect(createBtn().disabled).toBe(false);
    fireEvent.change(box("Credit #"), { target: { value: "CN-1" } });
    const posts = () => vi.mocked(fetch).mock.calls.filter(([, i]) => (i as RequestInit | undefined)?.method === "POST");
    fireEvent.click(again());
    fireEvent.click(again());
    await waitFor(() => expect(st.posts).toBe(2));
    expect(posts()[1]![1]?.body).toBe(posts()[0]![1]?.body);
    await act(async () => { st.release(); });
    expect(st.posts).toBe(2);
  });

  // Cross-exam round 39, survivor 2: another note on the same invoice is not this one.
  it("no answer and the list read again shows a different note on the same invoice: not counted as created", async () => {
    const st = mount("drop-other");
    await fill();
    fireEvent.click(createBtn());
    await waitFor(() => expect(st.posts).toBe(1));
    await act(async () => { st.release(); });
    expect(await screen.findByRole("button", { name: "Create again anyway" })).toBeTruthy();
    expect(box("Credit #").value).toBe("CN-1");
    expect(toastApi.success).not.toHaveBeenCalled();
  });

  it("no answer and the list could not be read: Create waits, never says read again, and Try again settles it", async () => {
    const st = mount("drop");
    await fill();
    fireEvent.click(createBtn());
    await waitFor(() => expect(st.posts).toBe(1));
    st.failReads = true;
    await act(async () => { st.release(); });
    const line = await screen.findByText("The server did not answer, so this credit note may have been created, and the list could not be read again. Check in a moment before creating it again.");
    expect(line.closest("[role]")?.getAttribute("role")).toBe("alert");
    expect(screen.queryByText(/read just now/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Create again anyway" })).toBeNull();
    expect(createBtn().disabled).toBe(true);
    st.failReads = false;
    await act(async () => { fireEvent.click(within(line.closest("[role]") as HTMLElement).getByRole("button", { name: "Try again" })); });
    expect(await screen.findByRole("button", { name: "Create again anyway" })).toBeTruthy();
    expect(st.posts).toBe(1);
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

  // Review round 41, CN2: an older note with this number on this invoice, listed before the press, is not this one.
  it("no answer and only an older matching note in the list: not called created", async () => {
    const st = mount("drop", [{ id: "n0", credit_number: "CN-1", credit_date: "2026-11-02", invoice_id: "i1", status: "issued", reason: null, total: 10 }]);
    await fill();
    fireEvent.click(createBtn());
    await waitFor(() => expect(st.posts).toBe(1));
    await act(async () => { st.release(); });
    expect(await screen.findByRole("button", { name: "Create again anyway" })).toBeTruthy();
    expect(toastApi.success).not.toHaveBeenCalled();
    expect(box("Credit #").value).toBe("CN-1");
  });
});
