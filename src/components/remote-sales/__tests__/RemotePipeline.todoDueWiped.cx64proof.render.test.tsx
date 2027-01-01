// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, act } from "@testing-library/react";

/**
 * cx64 F5: 465408fd8 keeps a New to-do typed while the last one was being added, but still clears the Due date beside it
 * (and the To-do for pick) — both stay enabled while it saves, so the next to-do's date, set meanwhile, is dropped and it is
 * added with no date unless the rep notices.
 */
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), useSearchParams: () => new URLSearchParams("p=p1") }));
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => false, useCurrentUserRole: () => "Member", isCompanyAdminRole: () => false }));
import { RemotePipeline } from "../RemotePipeline";

beforeEach(() => { window.localStorage.clear(); window.sessionStorage.clear(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.localStorage.clear(); window.sessionStorage.clear(); });

describe("cx64 F5: deal panel New to-do", () => {
  it("the due date set for the next to-do while the previous one saved is kept with it", async () => {
    let release: (() => void) | null = null;
    const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }));
    vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => {
      if (url.startsWith("/api/coach/remote/prospects/p1")) {
        if ((init?.method ?? "GET") === "POST") return new Promise((r) => { release = () => r(new Response(JSON.stringify({ ok: true }))); });
        return json({ prospect: { id: "p1", name: "Acme", organization: null, status: "open", stage_label: null, amount: null, next_call_date: null }, calls: [], todos: [] });
      }
      if (url.startsWith("/api/coach/remote/prospects")) return json({ prospects: [{ id: "p1", repId: "r", name: "Acme", organization: null, status: "open", stageLabel: null, source: null, amount: null, nextCallDate: null, nextCallTime: null, lastCallAt: null, callCount: 0, createdAt: "2026-11-20T00:00:00Z", openTodos: 0, nextTodo: null, sentiment: null }], totals: { open: { count: 1, amount: 0 }, won: { count: 0, amount: 0 }, lost: { count: 0, amount: 0 } }, viewerId: "r" });
      return json({});
    }));
    render(<RemotePipeline />);
    const box = (await screen.findByLabelText("New to-do")) as HTMLInputElement;
    const due = screen.getByLabelText("Due date") as HTMLInputElement;
    fireEvent.change(box, { target: { value: "Send Acme the contract" } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() => expect(release).not.toBeNull());
    expect(due.disabled).toBe(false);
    fireEvent.change(box, { target: { value: "Book the security review" } });
    fireEvent.change(due, { target: { value: "2027-01-15" } });
    await act(async () => { release!(); });
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(box.value).toBe("Book the security review");
    expect(due.value).toBe("2027-01-15");
  });
});
