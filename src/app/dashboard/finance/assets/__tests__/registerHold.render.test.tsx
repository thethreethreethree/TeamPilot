// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act, waitFor, within } from "@testing-library/react";

/**
 * Registering an asset (sweep 2026-12-25): words typed while it saved are kept when it answers, and an asset whose
 * register got no answer holds Register, unless the register read again shows it landed; a read that shows nothing
 * offers "Register again anyway" (supervisor round 39, broken 2).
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
function mount(post: Post, seed: Array<Record<string, unknown>> = []) {
  const st = { posts: 0, release: () => {}, failReads: false, assets: [...seed] as Array<Record<string, unknown>> };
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

  // Supervisor round 39, broken 2: an asset the register read again does not show could only be sent again by changing a box.
  it("no answer and not in the register: Register again anyway sends the same asset once; editing brings back Register", async () => {
    const st = mount("drop");
    await fill();
    fireEvent.click(registerBtn());
    await waitFor(() => expect(st.posts).toBe(1));
    await act(async () => { st.release(); });
    expect((await screen.findByRole("status")).textContent).toBe(
      "The server did not answer, and this asset is not in the register read just now, so it was probably not registered: pressing Register again anyway sends it once more.",
    );
    const again = () => screen.getByRole("button", { name: "Register again anyway" }) as HTMLButtonElement;
    expect(again().disabled).toBe(false);
    expect(byPlaceholder("Delivery van").value).toBe("Van");
    fireEvent.change(byPlaceholder("60"), { target: { value: "36" } });
    expect(screen.getByRole("button", { name: "Register" })).toBeTruthy();
    fireEvent.change(byPlaceholder("60"), { target: { value: "48" } });
    const posts = () => vi.mocked(fetch).mock.calls.filter(([, i]) => (i as RequestInit | undefined)?.method === "POST");
    fireEvent.click(again());
    fireEvent.click(again());
    await waitFor(() => expect(st.posts).toBe(2));
    expect(posts()[1]![1]?.body).toBe(posts()[0]![1]?.body);
    await act(async () => { st.release(); });
    expect(st.posts).toBe(2);
  });

  it("no answer and the register cannot be read again: Register waits, never says read again, and Try again settles it", async () => {
    const st = mount("drop-unread");
    await fill();
    fireEvent.click(registerBtn());
    await waitFor(() => expect(st.posts).toBe(1));
    await act(async () => { st.release(); });
    const line = await screen.findByText("The server did not answer, so this asset may have been registered, and the register could not be read again. Check in a moment: registering it again would file it twice if the first one went.");
    expect(line.closest("[role]")?.getAttribute("role")).toBe("alert");
    expect(screen.queryByText(/read just now/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Register again anyway" })).toBeNull();
    expect(registerBtn().disabled).toBe(true);
    st.failReads = false;
    await act(async () => { fireEvent.click(within(line.closest("[role]") as HTMLElement).getByRole("button", { name: "Try again" })); });
    expect(await screen.findByRole("button", { name: "Register again anyway" })).toBeTruthy();
    expect(st.posts).toBe(1);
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

  // Review round 41, AST2: an older asset with this name and cost, listed before the press, is not this one.
  it("no answer and only an older matching asset in the register: not called registered", async () => {
    const older = { id: "a0", name: "Van", acquired_date: "2026-01-02", cost: 5000, salvage_value: 0, useful_life_months: 48, status: "active", disposed_date: null, accumulated_depreciation: 500, net_book_value: 4500, remaining_depreciable: 4500 };
    const st = mount("drop", [older]);
    await fill();
    fireEvent.click(registerBtn());
    await waitFor(() => expect(st.posts).toBe(1));
    await act(async () => { st.release(); });
    expect(await screen.findByRole("button", { name: "Register again anyway" })).toBeTruthy();
    expect(toastApi.success).not.toHaveBeenCalled();
    expect(byPlaceholder("10000.00").value).toBe("5000");
  });
});
