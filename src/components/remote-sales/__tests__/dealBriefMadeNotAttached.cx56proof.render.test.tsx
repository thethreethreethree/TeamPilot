// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, act } from "@testing-library/react";

/**
 * cx56 proof (finding F5): round 55 says a 500 carrying taskId "keeps Add off on ... the deal panel". On the deal panel's
 * Brief tab it does not. RemotePipeline's `post` now calls onOk for that 500, so the brief's addTodo returns the task id;
 * the brief then records the step as added with that task, which 0444's policy refuses (the task is not on this deal: a
 * 403), and the panel says "The to-do was added, but this step couldn't be marked as done — it may offer “Add” again",
 * with the step's Add still offered. A second press makes a second task the deal can't show. FAILS today.
 */
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), useSearchParams: () => new URLSearchParams("p=p1") }));
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => false, useCurrentUserRole: () => "Member", isCompanyAdminRole: () => false }));
import { RemotePipeline } from "../RemotePipeline";

const MADE = "The task was created but couldn't be attached to this prospect.";
const BRIEF = {
  standing: "Waiting on the CFO.",
  happened: [],
  risks: [],
  next: [{ text: "Send the pricing sheet.", cites: [{ sessionId: "s1", seq: 9, atMs: null }] }],
};
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("cx56: deal brief step, task made but not on the deal", () => {
  it("doesn't offer the step's Add again, and doesn't say the to-do was added", async () => {
    let todoPosts = 0;
    const stepPosts: unknown[] = [];
    const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }));
    vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      if (url.includes("/brief/steps")) {
        if (method === "POST") {
          stepPosts.push(JSON.parse(String(init!.body)));
          // 0444's insert policy: "added" needs a to-do linked to this deal; this task isn't.
          return json({ error: "You can't record that on this deal." }, 403);
        }
        return json({ steps: {} });
      }
      if (url.startsWith("/api/coach/remote/prospects/p1/brief")) {
        return json({ available: true, brief: BRIEF, briefId: 7, steps: {}, callDates: { s1: new Date().toISOString() }, createdAt: "2026-12-20T10:00:00Z", stale: false });
      }
      if (url.startsWith("/api/coach/remote/prospects/p1")) {
        if (method === "POST") {
          todoPosts += 1;
          return json({ error: MADE, taskId: "0b9e2f0e-1111-4222-8333-444455556666" }, 500);
        }
        return json({ prospect: { id: "p1", name: "Acme", organization: null, status: "open", stage_label: null, amount: null, next_call_date: null }, calls: [], todos: [] });
      }
      if (url.startsWith("/api/coach/remote/prospects")) return json({ prospects: [{ id: "p1", repId: "r", name: "Acme", organization: null, status: "open", stageLabel: null, source: null, amount: null, nextCallDate: null, nextCallTime: null, lastCallAt: null, callCount: 0, createdAt: "2026-11-20T00:00:00Z", openTodos: 0, nextTodo: null, sentiment: null }], totals: { open: { count: 1, amount: 0 }, won: { count: 0, amount: 0 }, lost: { count: 0, amount: 0 } }, viewerId: "r" });
      return json({});
    }));
    render(<RemotePipeline />);
    fireEvent.click(await screen.findByRole("tab", { name: "Brief" }));
    fireEvent.click(await screen.findByRole("button", { name: /Add as to-do/ }));
    await waitFor(() => expect(todoPosts).toBe(1));
    await waitFor(() => expect(screen.getByText(MADE)).toBeTruthy());
    for (let i = 0; i < 5; i++) await act(async () => {});
    expect(screen.queryByText(/The to-do was added/)).toBeNull();
    const again = screen.queryByRole("button", { name: /Add as to-do/ }) as HTMLButtonElement | null;
    expect(again === null || again.disabled).toBe(true);
  });
});
