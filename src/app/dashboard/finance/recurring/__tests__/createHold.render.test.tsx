// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act, waitFor, within } from "@testing-library/react";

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
  const st = { posts: 0, release: () => {}, failReads: false, templates: [] as Array<Record<string, unknown>> };
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      st.posts += 1;
      const b = JSON.parse(String(init.body)) as { vendorId: string; description: string; accountId: string; amount: number; frequency: string; nextDate: string };
      await new Promise<void>((r) => { st.release = r; });
      if (post !== "drop") st.templates.push({ id: `t${st.posts}`, vendor_id: b.vendorId, description: b.description, account_id: b.accountId, amount: b.amount, frequency: b.frequency, next_date: b.nextDate, is_active: true });
      if (post === "ok") return json({ ok: true });
      throw new TypeError("Failed to fetch");
    }
    if (st.failReads) throw new TypeError("Failed to fetch");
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

  // Supervisor round 39, broken 2: a record the list read again does not show could only be sent again by changing a box.
  it("no answer and not in the list: Create again anyway sends the same values once; editing brings back Create", async () => {
    const st = mount("drop");
    await fill();
    fireEvent.click(createBtn());
    await waitFor(() => expect(st.posts).toBe(1));
    await act(async () => { st.release(); });
    expect((await screen.findByRole("status")).textContent).toBe(
      "The server did not answer, and this template is not in the list read just now, so it was probably not created: pressing Create again anyway sends it once more.",
    );
    const again = () => screen.getByRole("button", { name: "Create again anyway" }) as HTMLButtonElement;
    expect(again().disabled).toBe(false);
    expect(box("Description").value).toBe("Office rent");
    fireEvent.change(box("Amount"), { target: { value: "1300" } });
    expect(screen.getByRole("button", { name: "Create" })).toBeTruthy();
    fireEvent.change(box("Amount"), { target: { value: "1200" } });
    const posts = () => vi.mocked(fetch).mock.calls.filter(([, i]) => (i as RequestInit | undefined)?.method === "POST");
    fireEvent.click(again());
    fireEvent.click(again());
    await waitFor(() => expect(st.posts).toBe(2));
    expect(posts()[1]![1]?.body).toBe(posts()[0]![1]?.body);
    await act(async () => { st.release(); });
    expect(st.posts).toBe(2);
  });

  it("no answer and the list could not be read: Create waits, never says read again, and Try again settles it", async () => {
    const st = mount("drop");
    await fill();
    fireEvent.click(createBtn());
    await waitFor(() => expect(st.posts).toBe(1));
    st.failReads = true;
    await act(async () => { st.release(); });
    const line = await screen.findByText("The server did not answer, so this template may have been created, and the list could not be read again. Check in a moment: creating it again would file it twice if the first one went.");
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
    await waitFor(() => expect(box("Description").value).toBe(""));
    expect(screen.queryByText(/may have been created/)).toBeNull();
    expect(createBtn().disabled).toBe(false);
  });
});
