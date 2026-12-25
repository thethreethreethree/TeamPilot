// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act, waitFor } from "@testing-library/react";

/**
 * Registering an asset (sweep 2026-12-25): words typed while it saved are kept when it answers, and an asset whose
 * register got no answer holds Register until a box changes, unless the register read again shows it landed.
 */
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/finance/FinanceNav", () => ({ default: () => null }));
const toastApi = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => toastApi }));
vi.mock("@/components/ui/usePromptDialog", () => ({ usePromptDialog: () => [vi.fn(), null], useConfirmDialog: () => [vi.fn(), null] }));

import AssetsPage from "../page";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

type Post = "ok" | "drop" | "drop-landed" | "drop-unread";
function mount(post: Post) {
  const st = { posts: 0, release: () => {}, failReads: false, assets: [] as Array<Record<string, unknown>> };
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      st.posts += 1;
      const b = JSON.parse(String(init.body)) as { name: string; cost: number; salvageValue: number; usefulLifeMonths: number };
      await new Promise<void>((r) => { st.release = r; });
      if (post === "ok" || post === "drop-landed") {
        st.assets.push({ id: `a${st.posts}`, name: b.name, acquired_date: "2026-12-25", cost: b.cost, salvage_value: b.salvageValue, useful_life_months: b.usefulLifeMonths, status: "active", disposed_date: null, accumulated_depreciation: 0, net_book_value: b.cost, remaining_depreciable: b.cost });
      }
      if (post === "drop-unread") st.failReads = true;
      if (post === "ok") return json({ ok: true });
      throw new TypeError("Failed to fetch");
    }
    if (st.failReads) throw new TypeError("Failed to fetch");
    if (url.includes("/api/finance/periods")) return json({ periods: [] });
    if (url.includes("/api/finance/accounts")) return json({ accounts: [{ id: "acc1", code: "1500", name: "Equipment", type: "asset" }] });
    return json({ assets: st.assets });
  }));
  render(<AssetsPage />);
  return st;
}
const byPlaceholder = (p: string) => screen.getByPlaceholderText(p) as HTMLInputElement;
const registerBtn = () => screen.getByRole("button", { name: /Register/ }) as HTMLButtonElement;
async function fill() {
  await screen.findByRole("option", { name: /Equipment/ });
  fireEvent.change(byPlaceholder("Delivery van"), { target: { value: "Van" } });
  fireEvent.change(screen.getByRole("combobox"), { target: { value: "acc1" } });
  fireEvent.change(byPlaceholder("10000.00"), { target: { value: "5000" } });
  fireEvent.change(byPlaceholder("60"), { target: { value: "48" } });
}

describe("Assets: registering one", () => {
  it("a name typed while it saved is kept; the boxes still as sent are cleared", async () => {
    const st = mount("ok");
    await fill();
    fireEvent.click(registerBtn());
    await waitFor(() => expect(st.posts).toBe(1));
    fireEvent.change(byPlaceholder("Delivery van"), { target: { value: "Forklift" } });
    await act(async () => { st.release(); });
    await waitFor(() => expect(byPlaceholder("10000.00").value).toBe(""));
    expect(byPlaceholder("60").value).toBe("");
    expect(byPlaceholder("Delivery van").value).toBe("Forklift");
  });

  it("no answer and not in the register: Register holds until a box changes", async () => {
    const st = mount("drop");
    await fill();
    fireEvent.click(registerBtn());
    await waitFor(() => expect(st.posts).toBe(1));
    await act(async () => { st.release(); });
    expect((await screen.findByRole("status")).textContent).toMatch(/may have been registered\. Check the register below, then change a box/);
    expect(registerBtn().disabled).toBe(true);
    fireEvent.click(registerBtn());
    expect(st.posts).toBe(1);
    expect(byPlaceholder("Delivery van").value).toBe("Van");
    fireEvent.change(byPlaceholder("60"), { target: { value: "36" } });
    expect(registerBtn().disabled).toBe(false);
  });

  it("no answer and the register cannot be read again: the hold says so, not that it was read", async () => {
    const st = mount("drop-unread");
    await fill();
    fireEvent.click(registerBtn());
    await waitFor(() => expect(st.posts).toBe(1));
    await act(async () => { st.release(); });
    expect((await screen.findByRole("status")).textContent).toMatch(/the register could not be read again/);
    expect(registerBtn().disabled).toBe(true);
  });

  it("no answer but the register read again shows it: the boxes clear with no hold", async () => {
    const st = mount("drop-landed");
    await fill();
    fireEvent.click(registerBtn());
    await waitFor(() => expect(st.posts).toBe(1));
    await act(async () => { st.release(); });
    await waitFor(() => expect(byPlaceholder("Delivery van").value).toBe(""));
    expect(screen.queryByText(/may have been registered/)).toBeNull();
    expect(registerBtn().disabled).toBe(false);
  });
});
