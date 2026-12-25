// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act, waitFor } from "@testing-library/react";

/**
 * Creating a recurring template (sweep 2026-12-25): words typed while it saved are kept when it answers, and a
 * template whose create got no answer holds Create until a box changes, unless the list read again shows it landed.
 */
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/finance/FinanceNav", () => ({ default: () => null }));
const toastApi = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => toastApi }));

import RecurringPage from "../page";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

type Post = "ok" | "drop" | "drop-landed";
function mount(post: Post) {
  const st = { posts: 0, release: () => {}, templates: [] as Array<Record<string, unknown>> };
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      st.posts += 1;
      const b = JSON.parse(String(init.body)) as { vendorId: string; description: string; accountId: string; amount: number; frequency: string; nextDate: string };
      await new Promise<void>((r) => { st.release = r; });
      if (post !== "drop") st.templates.push({ id: `t${st.posts}`, vendor_id: b.vendorId, description: b.description, account_id: b.accountId, amount: b.amount, frequency: b.frequency, next_date: b.nextDate, is_active: true });
      if (post === "ok") return json({ ok: true });
      throw new TypeError("Failed to fetch");
    }
    if (url.includes("/ap/vendors")) return json({ vendors: [{ id: "v1", name: "Landlord" }] });
    if (url.includes("/ap/recurring")) return json({ templates: st.templates });
    if (url.includes("/accounts")) return json({ accounts: [{ id: "a1", code: "6100", name: "Rent", type: "expense" }] });
    return json({});
  }));
  render(<RecurringPage />);
  return st;
}
const box = (label: string) => screen.getByLabelText(label) as HTMLInputElement;
const createBtn = () => screen.getByRole("button", { name: /^Create$/ }) as HTMLButtonElement;
async function fill() {
  await screen.findByRole("option", { name: "Landlord" });
  fireEvent.change(box("Vendor"), { target: { value: "v1" } });
  fireEvent.change(box("Description"), { target: { value: "Office rent" } });
  fireEvent.change(box("Account"), { target: { value: "a1" } });
  fireEvent.change(box("Amount"), { target: { value: "1200" } });
  fireEvent.change(box("Next date"), { target: { value: "2027-01-01" } });
}

describe("Recurring bills: creating a template", () => {
  it("a description typed while it saved is kept; the boxes still as sent are cleared", async () => {
    const st = mount("ok");
    await fill();
    fireEvent.click(createBtn());
    await waitFor(() => expect(st.posts).toBe(1));
    fireEvent.change(box("Description"), { target: { value: "Warehouse rent" } });
    await act(async () => { st.release(); });
    await waitFor(() => expect(box("Amount").value).toBe(""));
    expect(box("Description").value).toBe("Warehouse rent");
  });

  it("an amount typed while it saved is kept", async () => {
    const st = mount("ok");
    await fill();
    fireEvent.click(createBtn());
    await waitFor(() => expect(st.posts).toBe(1));
    fireEvent.change(box("Amount"), { target: { value: "900" } });
    await act(async () => { st.release(); });
    await waitFor(() => expect(box("Description").value).toBe(""));
    expect(box("Amount").value).toBe("900");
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
    expect(box("Description").value).toBe("Office rent");
    fireEvent.change(box("Amount"), { target: { value: "1300" } });
    expect(createBtn().disabled).toBe(false);
  });

  it("no answer but the list read again shows it: the boxes clear with no hold", async () => {
    const st = mount("drop-landed");
    await fill();
    fireEvent.click(createBtn());
    await waitFor(() => expect(st.posts).toBe(1));
    await act(async () => { st.release(); });
    await waitFor(() => expect(box("Description").value).toBe(""));
    expect(screen.queryByText(/may have been created/)).toBeNull();
    expect(createBtn().disabled).toBe(false);
  });
});
