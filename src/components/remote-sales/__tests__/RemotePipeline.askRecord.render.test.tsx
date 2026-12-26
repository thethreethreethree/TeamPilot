// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

/** C-AI-36 (2026-12-26): a deal with no calls is asked about from its record on the Brief tab; with calls, the calls Ask stays. */
const nav = vi.hoisted(() => ({ q: "" }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), useSearchParams: () => new URLSearchParams(nav.q) }));
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => false, useCurrentUserRole: () => "Member", isCompanyAdminRole: () => false }));
import { RemotePipeline } from "../RemotePipeline";

const json = (body: unknown) => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body) });
const DEAL = { id: "p1", repId: "me", name: "Globex", organization: null, status: "open", stageLabel: "Demo", source: null, amount: 1000, nextCallDate: null, nextCallTime: null, lastCallAt: null, callCount: 0, createdAt: "2026-11-20T00:00:00Z", openTodos: 0, nextTodo: null, sentiment: null };
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  nav.q = "";
});
const page = (calls: unknown[]) =>
  vi.stubGlobal("fetch", vi.fn((url: string) => {
    if (url.startsWith("/api/coach/remote/prospects/p1")) return json({ prospect: { id: "p1", rep_id: "me", name: "Globex", organization: null, status: "open", stage_label: "Demo", amount: 1000, next_call_date: null }, calls, todos: [], readOnly: false, split: [], splitFailed: false });
    if (url.startsWith("/api/coach/remote/prospects")) return json({ prospects: [DEAL], coOwned: [], totals: { open: { count: 0, amount: 0 }, won: { count: 0, amount: 0 }, lost: { count: 0, amount: 0 } }, viewerId: "me" });
    return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve({ error: "Not found." }) });
  }));

describe("the deal's Brief tab", () => {
  it("with no calls, offers Ask about the deal's record", async () => {
    nav.q = "p=p1";
    page([]);
    render(<RemotePipeline />);
    fireEvent.click(await screen.findByRole("tab", { name: "Brief" }));
    expect(await screen.findByText(/No calls on Globex yet, so this reads the deal's record only/)).toBeTruthy();
    expect(screen.getByRole("region", { name: "Ask about Globex" })).toBeTruthy();
  });
  it("with a call, the record-only Ask is not shown", async () => {
    nav.q = "p=p1";
    page([{ id: "s1", label: "Discovery", context: "", startedAt: "2026-12-01T10:00:00Z", outcome: null }]);
    render(<RemotePipeline />);
    fireEvent.click(await screen.findByRole("tab", { name: "Brief" }));
    await screen.findByText(/Ask about this deal/);
    expect(screen.queryByText(/No calls on Globex yet/)).toBeNull();
  });
});
