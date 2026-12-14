// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";

/**
 * Switching deals on the Board (review 2026-12-14): the open deal's panel was reused for the next deal, so a to-do typed
 * on one deal stayed in the field under the next (and "Add" filed it there), the next-call date kept the first deal's
 * value, and a slower answer for the first deal could land under the second's name. Each deal now gets its own panel.
 */
let search = "p=p1";
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), useSearchParams: () => new URLSearchParams(search) }));
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => false, useCurrentUserRole: () => "Member", isCompanyAdminRole: () => false }));
import { RemotePipeline } from "../RemotePipeline";

const json = (body: unknown) => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body) });
const row = (id: string, name: string) => ({ id, repId: "r", name, organization: null, status: "open", stageLabel: null, source: null, amount: null, nextCallDate: null, nextCallTime: null, lastCallAt: null, callCount: 0, createdAt: "2026-11-20T00:00:00Z", openTodos: 0, nextTodo: null, sentiment: null });
const detail = (id: string, name: string, next: string) => ({ prospect: { id, name, organization: null, status: "open", stage_label: null, amount: null, next_call_date: next }, calls: [], todos: [] });
const list = { prospects: [row("p1", "Acme"), row("p2", "Globex")], totals: { open: { count: 2, amount: 0 }, won: { count: 0, amount: 0 }, lost: { count: 0, amount: 0 } }, viewerId: "r" };

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  search = "p=p1";
});

describe("Board — opening another deal", () => {
  it("starts the next deal's panel fresh: no carried to-do text, its own next-call date", async () => {
    vi.stubGlobal("fetch", vi.fn((url: string) => {
      if (url.startsWith("/api/coach/remote/prospects/p1")) return json(detail("p1", "Acme", "2026-12-01"));
      if (url.startsWith("/api/coach/remote/prospects/p2")) return json(detail("p2", "Globex", "2026-12-09"));
      if (url.startsWith("/api/coach/remote/prospects")) return json(list);
      return json({});
    }));
    const { rerender } = render(<RemotePipeline />);
    expect(((await screen.findByLabelText("Next call date")) as HTMLInputElement).value).toBe("2026-12-01");
    fireEvent.change(screen.getByLabelText("New to-do"), { target: { value: "Send Acme the contract" } });
    search = "p=p2";
    rerender(<RemotePipeline />);
    await act(async () => {});
    await act(async () => {});
    expect(((await screen.findByLabelText("Next call date")) as HTMLInputElement).value).toBe("2026-12-09");
    expect((screen.getByLabelText("New to-do") as HTMLInputElement).value).toBe("");
  });

  it("a slower answer for the first deal never lands under the second", async () => {
    let releaseFirst: () => void = () => {};
    const gate = new Promise<void>((r) => (releaseFirst = r));
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.startsWith("/api/coach/remote/prospects/p1")) {
        await gate;
        return json(detail("p1", "Acme", "2026-12-01"));
      }
      if (url.startsWith("/api/coach/remote/prospects/p2")) return json(detail("p2", "Globex", "2026-12-09"));
      if (url.startsWith("/api/coach/remote/prospects")) return json(list);
      return json({});
    }));
    const { rerender } = render(<RemotePipeline />);
    await act(async () => {});
    search = "p=p2";
    rerender(<RemotePipeline />);
    expect(((await screen.findByLabelText("Next call date")) as HTMLInputElement).value).toBe("2026-12-09");
    await act(async () => {
      releaseFirst();
      await gate;
    });
    await act(async () => {});
    expect((screen.getByLabelText("Next call date") as HTMLInputElement).value).toBe("2026-12-09");
  });
});
