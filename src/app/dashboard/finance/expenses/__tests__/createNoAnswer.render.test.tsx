// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act, waitFor, within } from "@testing-library/react";

/**
 * An expense report whose create got no answer: Create draft waits until the report changes, and a title typed while
 * it saved is kept when it answers (sweep 2026-12-25).
 */
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/finance/FinanceNav", () => ({ default: () => null }));
const toastApi = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => toastApi }));
vi.mock("@/lib/hooks/useCurrentUserId", () => ({ useCurrentUserId: () => "u1" }));
vi.mock("@/components/ui/usePromptDialog", () => ({ usePromptDialog: () => [vi.fn(), null], useConfirmDialog: () => [vi.fn(), null] }));

import ExpensesPage from "../page";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

type Post = "ok" | "drop" | "drop-landed";
// `landed`: the row a lost create leaves in the list (sweep 2026-12-25: who made it, its status and its total count too).
function stub(post: Post, opts: { failReadsAfterPost?: boolean; reports?: Array<Record<string, unknown>>; landed?: Record<string, unknown> } = {}) {
  const st = { posts: 0, release: () => {}, reports: [...(opts.reports ?? [])] as Array<Record<string, unknown>> };
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      st.posts += 1;
      const b = JSON.parse(String(init.body)) as { title: string };
      await new Promise<void>((r) => { st.release = r; });
      if (post !== "drop") st.reports.push({ id: `r${st.posts}`, title: b.title, status: "draft", employee_user_id: "u1", total: 10, ...opts.landed });
      if (post === "ok") return json({ ok: true, id: "x" });
      throw new TypeError("Failed to fetch");
    }
    if (opts.failReadsAfterPost && st.posts > 0) throw new TypeError("Failed to fetch");
    if (url.includes("/expenses/reports")) return json({ reports: st.reports });
    if (url.includes("/accounts")) return json({ accounts: [{ id: "a6", code: "6100", name: "Travel", type: "expense", is_active: true }] });
    return json({});
  }));
  render(<ExpensesPage />);
  return st;
}
const titleBox = () => screen.getByLabelText("Report title") as HTMLInputElement;
const createBtn = () => screen.getByRole("button", { name: /Create draft/ }) as HTMLButtonElement;
async function fill() {
  await screen.findByRole("option", { name: "6100 Travel" });
  fireEvent.change(titleBox(), { target: { value: "Berlin trip" } });
  fireEvent.change(screen.getByLabelText("Expense account"), { target: { value: "a6" } });
  fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "10" } });
}

describe("Expense report create", () => {
  it("a title typed while the report saved is kept when it answers", async () => {
    const st = stub("ok");
    await fill();
    fireEvent.click(createBtn());
    fireEvent.change(titleBox(), { target: { value: "Paris trip" } });
    await act(async () => { st.release(); });
    await waitFor(() => expect(toastApi.success).toHaveBeenCalled());
    expect(titleBox().value).toBe("Paris trip");
  });

  // Supervisor round 39, broken 2: a record the list read again does not show could only be sent again by changing a box.
  it("no answer and not in the list: Create again anyway sends the same values once; editing brings back Create draft", async () => {
    const opts = { failReadsAfterPost: false };
    const st = stub("drop", opts);
    await fill();
    fireEvent.click(createBtn());
    await act(async () => { st.release(); });
    expect((await screen.findByRole("status")).textContent).toBe(
      "The server did not answer, and this report is not in the reports read just now, so it was probably not created: pressing Create again anyway sends it once more.",
    );
    const again = () => screen.getByRole("button", { name: "Create again anyway" }) as HTMLButtonElement;
    expect(again().disabled).toBe(false);
    expect(titleBox().value).toBe("Berlin trip");
    fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "11" } });
    expect(screen.getByRole("button", { name: "Create draft" })).toBeTruthy();
    // Items are compared by what they say: touching the amount and putting it back keeps the deliberate press.
    fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "10" } });
    const posts = () => vi.mocked(fetch).mock.calls.filter(([, i]) => (i as RequestInit | undefined)?.method === "POST");
    const pressed = again();
    fireEvent.click(pressed);
    fireEvent.click(pressed);
    await waitFor(() => expect(st.posts).toBe(2));
    expect(posts()[1]![1]?.body).toBe(posts()[0]![1]?.body);
    await act(async () => { st.release(); });
    expect(st.posts).toBe(2);
  });

  it("no answer and the list could not be read: Create draft waits, never says read again, and Try again settles it", async () => {
    const opts = { failReadsAfterPost: false };
    const st = stub("drop", opts);
    await fill();
    fireEvent.click(createBtn());
    opts.failReadsAfterPost = true;
    await act(async () => { st.release(); });
    const line = await screen.findByText("The server did not answer, so this report may have been created, and the reports could not be read again. Check in a moment: creating it again would file it twice if the first one went.");
    expect(line.closest("[role]")?.getAttribute("role")).toBe("alert");
    expect(screen.queryByText(/read just now/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Create again anyway" })).toBeNull();
    expect(createBtn().disabled).toBe(true);
    opts.failReadsAfterPost = false;
    await act(async () => { fireEvent.click(within(line.closest("[role]") as HTMLElement).getByRole("button", { name: "Try again" })); });
    expect(await screen.findByRole("button", { name: "Create again anyway" })).toBeTruthy();
    expect(st.posts).toBe(1);
  });

  // Review round 41, EXP2: an older report with this title, listed before the press, is not this one.
  it("no answer and only an older report with this title in the list: not called created", async () => {
    const st = stub("drop", { reports: [{ id: "r0", title: "Berlin trip", status: "submitted", employee_user_id: "u1", total: 40 }] });
    await fill();
    fireEvent.click(createBtn());
    await act(async () => { st.release(); });
    expect((await screen.findByRole("status")).textContent).toMatch(/this report is not in the reports read just now/);
    expect(toastApi.success).not.toHaveBeenCalled();
    expect(titleBox().value).toBe("Berlin trip");
  });

  // Sweep 2026-12-25: a lost create was matched on its title alone.
  it.each([
    ["a colleague's report", { employee_user_id: "u2" }],
    ["a report with another total", { total: 11 }],
    ["a report that is no longer a draft", { status: "submitted" }],
  ] as const)("no answer and only %s with this title is new in the list: not called created", async (_what, landed) => {
    const st = stub("drop-landed", { landed });
    await fill();
    fireEvent.click(createBtn());
    await act(async () => { st.release(); });
    expect((await screen.findByRole("status")).textContent).toMatch(/this report is not in the reports read just now/);
    expect(toastApi.success).not.toHaveBeenCalled();
    expect(titleBox().value).toBe("Berlin trip");
    expect(screen.getByRole("button", { name: "Create again anyway" })).toBeTruthy();
  });

  it("no answer and an earlier draft of mine with this title and total was listed before the press: not called created", async () => {
    const st = stub("drop", { reports: [{ id: "r0", title: "Berlin trip", status: "draft", employee_user_id: "u1", total: 10 }] });
    await fill();
    fireEvent.click(createBtn());
    await act(async () => { st.release(); });
    expect((await screen.findByRole("status")).textContent).toMatch(/this report is not in the reports read just now/);
    expect(toastApi.success).not.toHaveBeenCalled();
  });

  it("no answer but the report is in the list: the title clears", async () => {
    const st = stub("drop-landed");
    await fill();
    fireEvent.click(createBtn());
    await act(async () => { st.release(); });
    await waitFor(() => expect(titleBox().value).toBe(""));
    expect(screen.queryByRole("status")).toBeNull();
  });
});
