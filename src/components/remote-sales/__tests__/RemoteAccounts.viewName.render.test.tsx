// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";

/** Saved tabs on the accounts list (sweep 2026-12-25): a name typed while a tab saves, or while one is removed, stays. */
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => false }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
import { RemoteAccounts } from "../RemoteAccounts";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function mount() {
  const st = { release: () => {}, views: [{ name: "Old", filters: {} }] as Array<{ name: string; filters: object }> };
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: { method?: string; body?: string }) => {
    if (u.includes("account-views")) {
      if (init?.method === "POST") {
        const b = JSON.parse(String(init.body)) as { name: string; removed?: boolean };
        await new Promise<void>((r) => { st.release = r; });
        st.views = b.removed ? st.views.filter((v) => v.name !== b.name) : [...st.views, { name: b.name, filters: {} }];
        return new Response(JSON.stringify({ ok: true }));
      }
      return new Response(JSON.stringify({ views: st.views }));
    }
    return new Response(JSON.stringify({ accounts: [], capped: false }));
  }));
  render(<RemoteAccounts />);
  return st;
}
const box = () => screen.getByLabelText("Tab name") as HTMLInputElement;

describe("RemoteAccounts saved tabs keep what was typed", () => {
  it("a name changed while Save tab runs is kept when it answers", async () => {
    const st = mount();
    await screen.findByLabelText("Remove tab Old");
    fireEvent.change(box(), { target: { value: "Renewals" } });
    fireEvent.click(screen.getByRole("button", { name: "Save tab" }));
    fireEvent.change(box(), { target: { value: "Renewals Q1" } });
    await act(async () => { st.release(); });
    await screen.findByLabelText("Remove tab Renewals");
    expect(box().value).toBe("Renewals Q1");
  });

  it("a name typed before removing another tab stays", async () => {
    const st = mount();
    await screen.findByLabelText("Remove tab Old");
    fireEvent.change(box(), { target: { value: "Renewals" } });
    fireEvent.click(screen.getByLabelText("Remove tab Old"));
    await act(async () => { st.release(); });
    await act(async () => {});
    expect(screen.queryByLabelText("Remove tab Old")).toBeNull();
    expect(box().value).toBe("Renewals");
  });

  it("the saved name clears when the box still holds it", async () => {
    const st = mount();
    await screen.findByLabelText("Remove tab Old");
    fireEvent.change(box(), { target: { value: "Renewals" } });
    fireEvent.click(screen.getByRole("button", { name: "Save tab" }));
    await act(async () => { st.release(); });
    await screen.findByLabelText("Remove tab Renewals");
    expect(box().value).toBe("");
  });
});
