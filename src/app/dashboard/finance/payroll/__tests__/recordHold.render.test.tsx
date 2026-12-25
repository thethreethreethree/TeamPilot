// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act, waitFor } from "@testing-library/react";

/**
 * Recording a payroll run (sweep 2026-12-25): figures typed while it saved are kept when it answers, and a run whose
 * record got no answer holds Record until a figure changes, unless the runs read again show it landed.
 */
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/finance/FinanceNav", () => ({ default: () => null }));
const toastApi = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => toastApi }));

import PayrollPage from "../page";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

type Post = "ok" | "drop" | "drop-landed";
function mount(post: Post) {
  const st = { posts: 0, release: () => {}, runs: [] as Array<Record<string, unknown>> };
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      st.posts += 1;
      const b = JSON.parse(String(init.body)) as { payDate: string; gross: number; netPay: number; withholdings: number };
      await new Promise<void>((r) => { st.release = r; });
      if (post !== "drop") {
        st.runs.push({ id: `r${st.posts}`, provider: null, period_start: b.payDate, period_end: b.payDate, pay_date: b.payDate, gross: b.gross, withholdings: b.withholdings, net_pay: b.netPay, employer_tax: 0, benefits: 0, headcount: null, status: "draft" });
      }
      if (post === "ok") return json({ ok: true });
      throw new TypeError("Failed to fetch");
    }
    if (url.includes("/api/finance/periods")) return json({ periods: [] });
    return json({ runs: st.runs });
  }));
  render(<PayrollPage />);
  return st;
}
const box = (label: string) => screen.getByLabelText(label) as HTMLInputElement;
const recordBtn = () => screen.getByRole("button", { name: /Record/ }) as HTMLButtonElement;
async function fill() {
  await screen.findByLabelText("Gross");
  fireEvent.change(box("Gross"), { target: { value: "100" } });
  fireEvent.change(box("Net pay"), { target: { value: "80" } });
  fireEvent.change(box("Withholdings"), { target: { value: "20" } });
}

describe("Payroll: recording a run", () => {
  it("a figure typed while it saved is kept; the ones still as sent are cleared", async () => {
    const st = mount("ok");
    await fill();
    fireEvent.click(recordBtn());
    await waitFor(() => expect(st.posts).toBe(1));
    fireEvent.change(box("Gross"), { target: { value: "250" } });
    await act(async () => { st.release(); });
    await waitFor(() => expect(box("Net pay").value).toBe(""));
    expect(box("Withholdings").value).toBe("");
    expect(box("Gross").value).toBe("250");
  });

  it("no answer and not in the runs: Record holds until a figure changes", async () => {
    const st = mount("drop");
    await fill();
    fireEvent.click(recordBtn());
    await waitFor(() => expect(st.posts).toBe(1));
    await act(async () => { st.release(); });
    expect((await screen.findByRole("status")).textContent).toMatch(/may have been recorded\. Check the runs below, then change a figure/);
    expect(recordBtn().disabled).toBe(true);
    fireEvent.click(recordBtn());
    expect(st.posts).toBe(1);
    expect(box("Gross").value).toBe("100");
    fireEvent.change(box("Gross"), { target: { value: "101" } });
    expect(recordBtn().disabled).toBe(false);
  });

  it("no answer but the runs read again show it: the boxes clear with no hold", async () => {
    const st = mount("drop-landed");
    await fill();
    fireEvent.click(recordBtn());
    await waitFor(() => expect(st.posts).toBe(1));
    await act(async () => { st.release(); });
    await waitFor(() => expect(box("Gross").value).toBe(""));
    expect(screen.queryByText(/may have been recorded/)).toBeNull();
    expect(recordBtn().disabled).toBe(false);
    expect(toastApi.success).toHaveBeenCalled();
  });
});
