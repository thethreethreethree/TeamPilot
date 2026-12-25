// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act, waitFor } from "@testing-library/react";

/**
 * Sweep 2026-12-25: a field changed while a policy, rate or delegation saved was wiped when it answered, and a policy
 * or delegation with no answer left its button live with the same fields, so one more press added it twice.
 */
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/finance/FinanceNav", () => ({ default: () => null }));
const toastApi = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => toastApi }));

import ControlsPage from "../page";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });

type Post = "ok" | "drop" | "drop-landed";
function mount(post: Post, opts: { hold?: boolean; failReread?: boolean } = {}) {
  const st = {
    posts: 0,
    reads: 0,
    release: () => {},
    policies: [] as unknown[],
    delegations: [] as unknown[],
  };
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      st.posts += 1;
      const b = JSON.parse(String(init.body)) as Record<string, unknown>;
      if (opts.hold) await new Promise<void>((r) => { st.release = r; });
      if (post !== "drop") {
        if (url.includes("expense-policies")) {
          st.policies.push({ id: `p${st.posts}`, category: b.category, effective_from: "2026-12-25", is_disallowed: b.isDisallowed, max_amount: b.maxAmount ?? null, requires_receipt_above: b.requiresReceiptAbove ?? null });
        }
        if (url.includes("delegations")) {
          st.delegations.push({ id: `d${st.posts}`, delegator_id: "me", delegate_id: b.delegateId, starts_on: b.startsOn, ends_on: b.endsOn, reason: b.reason ?? null, revoked_at: null });
        }
      }
      if (post === "ok") return json({ ok: true });
      throw new TypeError("Failed to fetch");
    }
    st.reads += 1;
    if (opts.failReread && st.posts > 0) throw new TypeError("Failed to fetch");
    if (url.includes("/api/team")) return json({ members: [{ id: "m1", full_name: "Casey Colleague" }] });
    if (url.includes("roles")) return json({ roles: [] });
    if (url.includes("expense-policies")) return json({ policies: st.policies });
    if (url.includes("rates")) return json({ mileage: [], perDiem: [], fx: [] });
    if (url.includes("delegations")) return json({ delegations: st.delegations });
    if (url.includes("accounts")) return json({ accounts: [] });
    return json({});
  }));
  render(<ControlsPage />);
  return st;
}
const input = (label: string | RegExp) => screen.getByLabelText(label) as HTMLInputElement;
const addPolicy = () => screen.getByRole("button", { name: "Add" }) as HTMLButtonElement;
const delegateBtn = () => screen.getByRole("button", { name: /Delegate/ }) as HTMLButtonElement;
const sets = () => screen.getAllByRole("button", { name: "Set" }) as HTMLButtonElement[];
async function ready() {
  await screen.findByText("Casey Colleague");
}

describe("Finance controls: expense policy", () => {
  it("a category typed while the policy saved is kept", async () => {
    const st = mount("ok", { hold: true });
    await ready();
    fireEvent.change(input("Category"), { target: { value: "meals" } });
    fireEvent.change(input("Cap"), { target: { value: "40" } });
    fireEvent.click(addPolicy());
    fireEvent.change(input("Category"), { target: { value: "travel" } });
    await act(async () => { st.release(); });
    await waitFor(() => expect(toastApi.success).toHaveBeenCalled());
    expect(input("Category").value).toBe("travel");
    expect(input("Cap").value).toBe("");
  });

  it("no answer and not in the list: Add holds until a field changes", async () => {
    const st = mount("drop");
    await ready();
    fireEvent.change(input("Category"), { target: { value: "meals" } });
    fireEvent.change(input("Cap"), { target: { value: "40" } });
    fireEvent.click(addPolicy());
    expect(await screen.findByText(/this policy may have been saved\. Check the list below, then change it to save again/)).toBeTruthy();
    expect(addPolicy().disabled).toBe(true);
    fireEvent.click(addPolicy());
    expect(st.posts).toBe(1);
    expect(input("Category").value).toBe("meals");
    fireEvent.change(input("Cap"), { target: { value: "45" } });
    expect(addPolicy().disabled).toBe(false);
  });

  it("no answer and the list could not be read again: says so", async () => {
    mount("drop", { failReread: true });
    await ready();
    fireEvent.change(input("Category"), { target: { value: "meals" } });
    fireEvent.change(input("Cap"), { target: { value: "40" } });
    fireEvent.click(addPolicy());
    expect(await screen.findByText(/this policy may have been saved, and the list could not be read again/)).toBeTruthy();
    expect(addPolicy().disabled).toBe(true);
  });

  it("no answer but the list shows the policy: the boxes clear and nothing is held", async () => {
    mount("drop-landed");
    await ready();
    fireEvent.change(input("Category"), { target: { value: "meals" } });
    fireEvent.change(input("Cap"), { target: { value: "40" } });
    fireEvent.click(addPolicy());
    await waitFor(() => expect(input("Category").value).toBe(""));
    expect(toastApi.success).toHaveBeenCalledWith("Policy saved", expect.stringMatching(/is in the list/));
    expect(screen.queryByText(/may have been saved/)).toBeNull();
    expect(addPolicy().disabled).toBe(false);
  });
});

describe("Finance controls: rates", () => {
  it("setting the mileage rate keeps a per-diem rate being typed, and a mileage rate changed while it saved", async () => {
    const st = mount("ok", { hold: true });
    await ready();
    fireEvent.change(input("Per-diem / day"), { target: { value: "45" } });
    fireEvent.change(input("Rate per km"), { target: { value: "0.30" } });
    fireEvent.click(sets()[0]!);
    fireEvent.change(input("Rate per km"), { target: { value: "0.35" } });
    await act(async () => { st.release(); });
    await waitFor(() => expect(toastApi.success).toHaveBeenCalled());
    expect(input("Rate per km").value).toBe("0.35");
    expect(input("Per-diem / day").value).toBe("45");
  });

  it("an exchange rate typed while one saved is kept", async () => {
    const st = mount("ok", { hold: true });
    await ready();
    fireEvent.change(input("EUR"), { target: { value: "EUR" } });
    fireEvent.change(input("GBP"), { target: { value: "GBP" } });
    fireEvent.change(input("0.8540"), { target: { value: "0.85" } });
    fireEvent.click(sets()[1]!);
    fireEvent.change(input("0.8540"), { target: { value: "0.86" } });
    await act(async () => { st.release(); });
    await waitFor(() => expect(toastApi.success).toHaveBeenCalled());
    expect(input("0.8540").value).toBe("0.86");
  });
});

describe("Finance controls: delegation", () => {
  const fill = () => {
    fireEvent.change(screen.getByLabelText("Who covers for you"), { target: { value: "m1" } });
    fireEvent.change(input("Until"), { target: { value: "2099-01-31" } });
    fireEvent.change(input("Reason"), { target: { value: "Annual leave" } });
  };

  it("a reason changed while the delegation saved is kept", async () => {
    const st = mount("ok", { hold: true });
    await ready();
    fill();
    fireEvent.click(delegateBtn());
    fireEvent.change(input("Reason"), { target: { value: "Parental leave" } });
    await act(async () => { st.release(); });
    await waitFor(() => expect(toastApi.success).toHaveBeenCalled());
    expect(input("Reason").value).toBe("Parental leave");
    expect(input("Until").value).toBe("");
  });

  it("no answer and not in the list: Delegate holds until a field changes", async () => {
    const st = mount("drop");
    await ready();
    fill();
    fireEvent.click(delegateBtn());
    expect(await screen.findByText(/this delegation may have been saved\. Check the list below, then change it to delegate again/)).toBeTruthy();
    expect(delegateBtn().disabled).toBe(true);
    fireEvent.click(delegateBtn());
    expect(st.posts).toBe(1);
    fireEvent.change(input("Reason"), { target: { value: "Conference" } });
    expect(delegateBtn().disabled).toBe(false);
  });

  it("no answer but the list shows it: the boxes clear and nothing is held", async () => {
    mount("drop-landed");
    await ready();
    fill();
    fireEvent.click(delegateBtn());
    await waitFor(() => expect(input("Reason").value).toBe(""));
    expect(toastApi.success).toHaveBeenCalledWith("Cover arranged", expect.stringMatching(/is in the list/));
    expect(screen.queryByText(/may have been saved/)).toBeNull();
  });
});
