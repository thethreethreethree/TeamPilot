// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act, waitFor, within } from "@testing-library/react";

/**
 * Sweep 2026-12-25: a field changed while a policy, rate or delegation saved was wiped when it answered, and a policy
 * or delegation with no answer left its button live with the same fields, so one more press added it twice. Once the list
 * read again shows it is not there, "<verb> again anyway" sends the same one (supervisor round 39, broken 2).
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
function mount(post: Post, opts: { hold?: boolean; failReread?: boolean; policies?: unknown[] } = {}) {
  const st = {
    posts: 0,
    reads: 0,
    release: () => {},
    policies: [...(opts.policies ?? [])] as unknown[],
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

  // Supervisor round 39, broken 2: a policy the list read again does not show could only be sent again by changing a field.
  it("no answer and not in the list: Add again anyway sends the same policy once; editing brings back Add", async () => {
    const st = mount("drop");
    await ready();
    fireEvent.change(input("Category"), { target: { value: "meals" } });
    fireEvent.change(input("Cap"), { target: { value: "40" } });
    fireEvent.click(addPolicy());
    expect((await screen.findByText(/this policy is not in the list read just now/)).textContent).toBe(
      "The server did not answer, and this policy is not in the list read just now, so it was probably not saved: pressing Add again anyway sends it once more.",
    );
    const again = () => screen.getByRole("button", { name: "Add again anyway" }) as HTMLButtonElement;
    expect(again().disabled).toBe(false);
    expect(input("Category").value).toBe("meals");
    fireEvent.change(input("Cap"), { target: { value: "45" } });
    expect(addPolicy().disabled).toBe(false);
    fireEvent.change(input("Cap"), { target: { value: "40" } });
    const posts = () => vi.mocked(fetch).mock.calls.filter(([, i]) => (i as RequestInit | undefined)?.method === "POST");
    fireEvent.click(again());
    fireEvent.click(again());
    await waitFor(() => expect(st.posts).toBe(2));
    expect(posts()[1]![1]?.body).toBe(posts()[0]![1]?.body);
    await screen.findByRole("button", { name: "Add again anyway" });
    expect(st.posts).toBe(2);
  });

  it("no answer and the list could not be read again: Add waits, never says read again, and Try again settles it", async () => {
    const opts = { failReread: true };
    const st = mount("drop", opts);
    await ready();
    fireEvent.change(input("Category"), { target: { value: "meals" } });
    fireEvent.change(input("Cap"), { target: { value: "40" } });
    fireEvent.click(addPolicy());
    const line = await screen.findByText("The server did not answer, so this policy may have been saved, and the list could not be read again. Check in a moment: adding it again would save it twice if the first one went.");
    expect(line.closest("[role]")?.getAttribute("role")).toBe("alert");
    expect(screen.queryByText(/read just now/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Add again anyway" })).toBeNull();
    expect(addPolicy().disabled).toBe(true);
    opts.failReread = false;
    await act(async () => { fireEvent.click(within(line.closest("[role]") as HTMLElement).getByRole("button", { name: "Try again" })); });
    expect(await screen.findByRole("button", { name: "Add again anyway" })).toBeTruthy();
    expect(st.posts).toBe(1);
  });

  // Review round 41, CTL3: an older policy with the same rules, listed before the press, is not this one.
  it("no answer and only an older matching policy in the list: not called saved", async () => {
    mount("drop", { policies: [{ id: "p0", category: "meals", effective_from: "2026-10-01", is_disallowed: false, max_amount: 40, requires_receipt_above: null }] });
    await ready();
    fireEvent.change(input("Category"), { target: { value: "meals" } });
    fireEvent.change(input("Cap"), { target: { value: "40" } });
    fireEvent.click(addPolicy());
    expect(await screen.findByText(/this policy is not in the list read just now/)).toBeTruthy();
    expect(toastApi.success).not.toHaveBeenCalled();
    expect(input("Category").value).toBe("meals");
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

  // Supervisor round 39, broken 2: a delegation the list read again does not show could only be sent again by changing a field.
  it("no answer and not in the list: Delegate again anyway sends the same delegation once; editing brings back Delegate", async () => {
    const st = mount("drop");
    await ready();
    fill();
    fireEvent.click(delegateBtn());
    expect((await screen.findByText(/this delegation is not in the list read just now/)).textContent).toBe(
      "The server did not answer, and this delegation is not in the list read just now, so it was probably not saved: pressing Delegate again anyway sends it once more.",
    );
    const again = () => screen.getByRole("button", { name: "Delegate again anyway" }) as HTMLButtonElement;
    expect(again().disabled).toBe(false);
    fireEvent.change(input("Reason"), { target: { value: "Conference" } });
    expect(screen.getByRole("button", { name: "Delegate" })).toBeTruthy();
    fireEvent.change(input("Reason"), { target: { value: "Annual leave" } });
    const posts = () => vi.mocked(fetch).mock.calls.filter(([, i]) => (i as RequestInit | undefined)?.method === "POST");
    fireEvent.click(again());
    fireEvent.click(again());
    await waitFor(() => expect(st.posts).toBe(2));
    expect(posts()[1]![1]?.body).toBe(posts()[0]![1]?.body);
    await screen.findByRole("button", { name: "Delegate again anyway" });
    expect(st.posts).toBe(2);
  });

  it("no answer and the list could not be read again: Delegate waits, never says read again, and Try again settles it", async () => {
    const opts = { failReread: true };
    const st = mount("drop", opts);
    await ready();
    fill();
    fireEvent.click(delegateBtn());
    const line = await screen.findByText("The server did not answer, so this delegation may have been saved, and the list could not be read again. Check in a moment: delegating again would save it twice if the first one went.");
    expect(line.closest("[role]")?.getAttribute("role")).toBe("alert");
    expect(screen.queryByText(/read just now/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Delegate again anyway" })).toBeNull();
    expect(delegateBtn().disabled).toBe(true);
    opts.failReread = false;
    await act(async () => { fireEvent.click(within(line.closest("[role]") as HTMLElement).getByRole("button", { name: "Try again" })); });
    expect(await screen.findByRole("button", { name: "Delegate again anyway" })).toBeTruthy();
    expect(st.posts).toBe(1);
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
