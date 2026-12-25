// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act, waitFor, within } from "@testing-library/react";

/**
 * Recording a payroll run (sweep 2026-12-25): figures typed while it saved are kept when it answers, and a run whose
 * record got no answer holds Record, unless the runs read again show it landed; a read that shows nothing offers
 * "Record again anyway" (supervisor round 39, broken 2).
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
function mount(post: Post, seed: Array<Record<string, unknown>> = []) {
  const st = { posts: 0, release: () => {}, runs: [...seed] as Array<Record<string, unknown>> };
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

  // Supervisor round 39, broken 2: a run the runs read again do not show could only be sent again by typing a wrong figure.
  it("no answer and not in the runs: Record again anyway sends the same run once; editing brings back Record", async () => {
    const st = mount("drop");
    await fill();
    fireEvent.click(recordBtn());
    await waitFor(() => expect(st.posts).toBe(1));
    await act(async () => { st.release(); });
    expect((await screen.findByRole("status")).textContent).toBe(
      "The server did not answer, and this run is not in the runs read just now, so it was probably not recorded: pressing Record again anyway sends it once more.",
    );
    const again = screen.getByRole("button", { name: "Record again anyway" }) as HTMLButtonElement;
    expect(again.disabled).toBe(false);
    expect(box("Gross").value).toBe("100");
    // Editing the form brings back the plain label; changing it back offers the deliberate press again.
    fireEvent.change(box("Gross"), { target: { value: "101" } });
    expect(screen.getByRole("button", { name: "Record" })).toBeTruthy();
    fireEvent.change(box("Gross"), { target: { value: "100" } });
    const fetchMock = vi.mocked(fetch);
    fireEvent.click(screen.getByRole("button", { name: "Record again anyway" }));
    fireEvent.click(screen.getByRole("button", { name: /Record/ }));
    await waitFor(() => expect(st.posts).toBe(2));
    const posts = fetchMock.mock.calls.filter(([, i]) => (i as RequestInit | undefined)?.method === "POST");
    expect(posts[1]![1]?.body).toBe(posts[0]![1]?.body);
    await act(async () => { st.release(); });
    expect(st.posts).toBe(2);
  });

  it("no answer and the runs could not be read: Record waits, the line never says read again, and Try again settles it", async () => {
    const st = mount("drop");
    await fill();
    let runsFail = true;
    const inner = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (url, init) => {
      if (st.posts > 0 && runsFail && init?.method !== "POST" && String(url).includes("/api/finance/payroll")) return json({ error: "down" }, 500);
      return inner(url as string, init);
    });
    fireEvent.click(recordBtn());
    await waitFor(() => expect(st.posts).toBe(1));
    await act(async () => { st.release(); });
    const line = await screen.findByText(/and the runs could not be read again\. Check in a moment: recording it again would file it twice if the first one went\./);
    expect(line.closest("[role]")?.getAttribute("role")).toBe("alert");
    expect(screen.queryByText(/read just now/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Record again anyway" })).toBeNull();
    expect(recordBtn().disabled).toBe(true);
    runsFail = false;
    await act(async () => { fireEvent.click(within(line.closest("[role]") as HTMLElement).getByRole("button", { name: "Try again" })); });
    expect(await screen.findByRole("button", { name: "Record again anyway" })).toBeTruthy();
    expect(st.posts).toBe(1);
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

  // Review round 41, PAY2: an older run with this pay date, gross and net, listed before the press, is not this one.
  it("no answer and only an older matching run in the list: not called recorded", async () => {
    const older = { id: "r0", provider: null, period_start: "2026-12-01", period_end: "2026-12-01", pay_date: "2026-12-01", gross: 100, withholdings: 20, net_pay: 80, employer_tax: 0, benefits: 0, headcount: null, status: "posted" };
    const st = mount("drop", [older]);
    await fill();
    fireEvent.change(box("Pay date"), { target: { value: "2026-12-01" } });
    fireEvent.click(recordBtn());
    await waitFor(() => expect(st.posts).toBe(1));
    await act(async () => { st.release(); });
    expect((await screen.findByRole("status")).textContent).toMatch(/this run is not in the runs read just now/);
    expect(toastApi.success).not.toHaveBeenCalled();
    expect(box("Gross").value).toBe("100");
  });
});
