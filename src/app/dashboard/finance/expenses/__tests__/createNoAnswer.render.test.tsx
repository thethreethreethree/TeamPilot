// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act, waitFor } from "@testing-library/react";

/**
 * An expense report whose create got no answer: Create draft waits until the report changes, and a title typed while
 * it saved is kept when it answers (sweep 2026-12-25).
 */
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/finance/FinanceNav", () => ({ default: () => null }));
const toastApi = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => toastApi }));
vi.mock("@/components/ui/usePromptDialog", () => ({ usePromptDialog: () => [vi.fn(), null], useConfirmDialog: () => [vi.fn(), null] }));

import ExpensesPage from "../page";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

type Post = "ok" | "drop" | "drop-landed";
function stub(post: Post, opts: { failReadsAfterPost?: boolean } = {}) {
  const st = { posts: 0, release: () => {}, reports: [] as Array<Record<string, unknown>> };
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      st.posts += 1;
      const b = JSON.parse(String(init.body)) as { title: string };
      await new Promise<void>((r) => { st.release = r; });
      if (post !== "drop") st.reports.push({ id: `r${st.posts}`, title: b.title, status: "draft", employee_user_id: "u1", total: 10 });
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

  it("no answer and not in the reports: Create draft holds until the report changes", async () => {
    const st = stub("drop");
    await fill();
    fireEvent.click(createBtn());
    await act(async () => { st.release(); });
    expect((await screen.findByRole("status")).textContent).toMatch(/report may have been created\. Check the reports below/);
    expect(createBtn().disabled).toBe(true);
    fireEvent.click(createBtn());
    expect(st.posts).toBe(1);
    expect(titleBox().value).toBe("Berlin trip");
    fireEvent.change(titleBox(), { target: { value: "Berlin trip 2" } });
    expect(createBtn().disabled).toBe(false);
  });

  it("no answer and the reports could not be read: says so", async () => {
    const st = stub("drop", { failReadsAfterPost: true });
    await fill();
    fireEvent.click(createBtn());
    await act(async () => { st.release(); });
    expect((await screen.findByRole("status")).textContent).toMatch(/the reports could not be read again/);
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
