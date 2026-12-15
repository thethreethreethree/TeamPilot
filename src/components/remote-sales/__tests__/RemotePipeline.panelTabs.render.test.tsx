// @vitest-environment jsdom
import { beforeEach, describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * The deal panel's tabs (revenue UI spec: Overview · Warnings · Contacts · Activity · Playbook · Brief). Pinned: it
 * opens on Overview; Warnings lists each warning with what to do about it; Activity holds the calls.
 */
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), useSearchParams: () => new URLSearchParams("p=p1") }));
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => false, useCurrentUserRole: () => "Member", isCompanyAdminRole: () => false }));
import { RemotePipeline } from "../RemotePipeline";
import { RISK_ACTION, RISK_FIX } from "@/lib/coach/remote/dealRisk";

const json = (body: unknown) => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body) });
// No next call and no amount: two warnings with fixes.
const PROSPECT = { id: "p1", repId: "r", name: "Acme", organization: null, status: "open", stageLabel: null, source: null, amount: null, nextCallDate: null, nextCallTime: null, lastCallAt: null, callCount: 0, createdAt: "2026-11-20T00:00:00Z", openTodos: 0, nextTodo: null, sentiment: null };
// The deal's warnings depend on its age (a deal with no call past the gone-quiet limit, counted from when it was made, also reads "gone quiet"): pin the
// clock to a week after it was made, so the two warnings below don't become three as the calendar moves (2026-12-05).
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-27T12:00:00Z"));
});
afterEach(() => {
  vi.useRealTimers();
  cleanup();
  vi.unstubAllGlobals();
});

describe("deal panel tabs", () => {
  it("opens on Overview; Warnings shows each warning with its fix; Activity holds the calls", async () => {
    vi.stubGlobal("fetch", vi.fn((url: string) => {
      if (url.startsWith("/api/coach/remote/prospects/p1")) return json({ prospect: { id: "p1", name: "Acme", organization: null, status: "open", stage_label: null, amount: null, next_call_date: null }, calls: [], todos: [] });
      if (url.startsWith("/api/coach/remote/prospects")) return json({ prospects: [PROSPECT], totals: { open: { count: 1, amount: 0 }, won: { count: 0, amount: 0 }, lost: { count: 0, amount: 0 } }, viewerId: "r" });
      return json({});
    }));
    render(<RemotePipeline />);
    const overview = await screen.findByRole("tab", { name: "Overview" });
    expect(overview.getAttribute("aria-selected")).toBe("true");
    expect(screen.getByLabelText("Next call date")).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: /Warnings \(3\)/ }));
    expect(screen.getByText(RISK_FIX.no_next_call)).toBeTruthy();
    expect(screen.getByText(RISK_FIX.no_amount)).toBeTruthy();
    expect(screen.getByText(RISK_FIX.no_todo)).toBeTruthy(); // 0494: no open to-do
    expect(screen.queryByLabelText("Next call date")).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: "Activity" }));
    expect(screen.getByText(/No calls linked yet/)).toBeTruthy();
    expect(screen.queryByRole("list", { name: "Deal changes" })).toBeNull(); // no history → no Changes list
  });
  it("C-DEAL-49: the Warnings tab lists the deal's buying signals above its warnings; none shows no signals box", async () => {
    const warm = { ...PROSPECT, nextCallDate: "2026-12-01", lastCallAt: "2026-11-25T10:00:00Z", sentiment: { last: "warming" }, contract: "sent", contractAt: "2026-11-26T10:00:00Z" };
    vi.stubGlobal("fetch", vi.fn((url: string) => {
      if (url.startsWith("/api/coach/remote/prospects/p1")) return json({ prospect: { id: "p1", name: "Acme", organization: null, status: "open", stage_label: null, amount: null, next_call_date: "2026-12-01" }, calls: [], todos: [] });
      if (url.startsWith("/api/coach/remote/prospects")) return json({ prospects: [warm], totals: { open: { count: 1, amount: 0 }, won: { count: 0, amount: 0 }, lost: { count: 0, amount: 0 } }, viewerId: "r" });
      return json({});
    }));
    render(<RemotePipeline />);
    fireEvent.click(await screen.findByRole("tab", { name: /Warnings/ }));
    const box = screen.getByLabelText("Buying signals");
    expect(box.textContent).toContain("Buying signals (4)");
    expect(box.textContent).toContain("The customer warmed up over the last call");
    expect(box.textContent).toContain("The next call is booked");
    expect(box.textContent).toContain("The contract has been sent");
    expect(screen.getByText(RISK_FIX.no_amount)).toBeTruthy(); // the warnings are still listed
  });
  it("C-DEAL-58: Warnings says when the deal is slower than 3 in 4 similar won deals; too few to compare says nothing", async () => {
    const won = (id: string, took: number) => ({ ...PROSPECT, id, status: "won", amount: null, createdAt: "2026-06-01T12:00:00Z", closedAt: new Date(Date.parse("2026-06-01T12:00:00Z") + took * 86_400_000).toISOString() });
    const old = { ...PROSPECT, createdAt: "2026-10-01T00:00:00Z" }; // open 57 days on 2026-11-27
    const stub = (prospects: unknown[]) => vi.stubGlobal("fetch", vi.fn((url: string) => {
      if (url.startsWith("/api/coach/remote/prospects/p1")) return json({ prospect: { id: "p1", name: "Acme", organization: null, status: "open", stage_label: null, amount: null, next_call_date: null }, calls: [], todos: [] });
      if (url.startsWith("/api/coach/remote/prospects")) return json({ prospects, totals: { open: { count: 1, amount: 0 }, won: { count: 0, amount: 0 }, lost: { count: 0, amount: 0 } }, viewerId: "r" });
      return json({});
    }));
    stub([old, won("w1", 10), won("w2", 20), won("w3", 30), won("w4", 40), won("w5", 50)]);
    render(<RemotePipeline />);
    fireEvent.click(await screen.findByRole("tab", { name: /Warnings/ }));
    expect(screen.getByLabelText("Deal pace").textContent).toBe("Slower than usual: open 57 days; 5 similar won deals took 30 days (half of them) and 40 days (3 in 4).");
    cleanup();
    stub([old, won("w1", 10)]);
    render(<RemotePipeline />);
    fireEvent.click(await screen.findByRole("tab", { name: /Warnings/ }));
    expect(screen.queryByLabelText("Deal pace")).toBeNull();
    cleanup();
    // Deals that closed the day after they opened read "1 day", not "1 days" (audit 2026-12-15).
    stub([old, won("w1", 1), won("w2", 1), won("w3", 1), won("w4", 1), won("w5", 2)]);
    render(<RemotePipeline />);
    fireEvent.click(await screen.findByRole("tab", { name: /Warnings/ }));
    expect(screen.getByLabelText("Deal pace").textContent).toBe("Slower than usual: open 57 days; 5 similar won deals took 1 day (half of them) and 1 day (3 in 4).");
  });
  it("C-AI-14: a quiet deal's Warnings offers a re-engagement draft from its calls; a deal with only record warnings doesn't", async () => {
    const quiet = { ...PROSPECT, amount: 500, nextCallDate: "2026-12-01", lastCallAt: "2026-10-01T10:00:00Z", createdAt: "2026-09-01T00:00:00Z", nextTodo: { due: "2026-12-02" } };
    const f = vi.fn((url: string) => {
      if (url.endsWith("/rescue-draft")) return json({ draft: "Hi Dana, picking up where we left off.", citations: [], sessionIds: ["s1"], reasons: ["gone_quiet"] });
      if (url.startsWith("/api/coach/remote/prospects/p1")) return json({ prospect: { id: "p1", name: "Acme", organization: null, status: "open", stage_label: null, amount: 500, next_call_date: "2026-12-01" }, calls: [], todos: [], contacts: [{ id: "c1", name: "Dana" }] });
      if (url.startsWith("/api/coach/remote/prospects")) return json({ prospects: [quiet], totals: { open: { count: 1, amount: 0 }, won: { count: 0, amount: 0 }, lost: { count: 0, amount: 0 } }, viewerId: "r" });
      return json({});
    });
    vi.stubGlobal("fetch", f);
    render(<RemotePipeline />);
    fireEvent.click(await screen.findByRole("tab", { name: /Warnings/ }));
    fireEvent.click(screen.getByRole("button", { name: /Draft a re-engagement email/ }));
    expect(((await screen.findByLabelText("Re-engagement email draft")) as HTMLTextAreaElement).value).toBe("Hi Dana, picking up where we left off.");
    const call = f.mock.calls.find((c) => String(c[0]).endsWith("/rescue-draft"))!;
    expect(String(call[0])).toBe("/api/coach/remote/prospects/p1/rescue-draft");
  });
  it("C-AI-14: a deal whose warnings only its records can fix offers no draft", async () => {
    vi.stubGlobal("fetch", vi.fn((url: string) => {
      if (url.startsWith("/api/coach/remote/prospects/p1")) return json({ prospect: { id: "p1", name: "Acme", organization: null, status: "open", stage_label: null, amount: null, next_call_date: null }, calls: [], todos: [] });
      if (url.startsWith("/api/coach/remote/prospects")) return json({ prospects: [PROSPECT], totals: { open: { count: 1, amount: 0 }, won: { count: 0, amount: 0 }, lost: { count: 0, amount: 0 } }, viewerId: "r" });
      return json({});
    }));
    render(<RemotePipeline />);
    fireEvent.click(await screen.findByRole("tab", { name: /Warnings/ }));
    expect(screen.queryByRole("button", { name: /Draft a re-engagement email/ })).toBeNull();
  });
  it("Activity lists the deal's changes (F23.11): from → to, who; none recorded shows no Changes list", async () => {
    vi.stubGlobal("fetch", vi.fn((url: string) => {
      if (url.startsWith("/api/coach/remote/prospects/p1")) return json({
        prospect: { id: "p1", name: "Acme", organization: null, status: "open", stage_label: null, amount: 5000, next_call_date: null },
        calls: [], todos: [],
        history: [
          { kind: "amount", value: { amount: 5000 }, actor_id: "u1", created_at: "2026-11-26T10:00:00Z" },
          { kind: "amount", value: { amount: 3000 }, actor_id: "u2", created_at: "2026-11-24T10:00:00Z" },
        ],
        actors: { u1: "Ana" },
      });
      if (url.startsWith("/api/coach/remote/prospects")) return json({ prospects: [PROSPECT], totals: { open: { count: 1, amount: 0 }, won: { count: 0, amount: 0 }, lost: { count: 0, amount: 0 } }, viewerId: "r" });
      return json({});
    }));
    render(<RemotePipeline />);
    fireEvent.click(await screen.findByRole("tab", { name: "Activity" }));
    const list = screen.getByRole("list", { name: "Deal changes" });
    expect(list.textContent).toMatch(/Amount\s*\$3,000 → \$5,000 · Ana/);
    expect(list.textContent).toMatch(/set to \$3,000 · A teammate/);
  });
  it("Activity lists emails, messages and meetings other tools logged (0438, F4.7), with their tool", async () => {
    vi.stubGlobal("fetch", vi.fn((url: string) => {
      if (url.startsWith("/api/coach/remote/prospects/p1")) return json({ prospect: { id: "p1", name: "Acme", organization: null, status: "open", stage_label: null, amount: null, next_call_date: null }, calls: [], todos: [], activities: [{ kind: "email_received", at: "2026-11-25T10:00:00Z", source: "HubSpot" }, { kind: "something_new", at: "2026-11-24T10:00:00Z", source: "Sync" }] });
      if (url.startsWith("/api/coach/remote/prospects")) return json({ prospects: [PROSPECT], totals: { open: { count: 1, amount: 0 }, won: { count: 0, amount: 0 }, lost: { count: 0, amount: 0 } }, viewerId: "r" });
      return json({});
    }));
    render(<RemotePipeline />);
    fireEvent.click(await screen.findByRole("tab", { name: "Activity" }));
    expect(screen.getByText("Emails & messages")).toBeTruthy();
    expect(screen.getByText(/Email received/)).toBeTruthy();
    expect(screen.getByText(/from HubSpot/)).toBeTruthy();
    expect(screen.getByText(/· Activity/)).toBeTruthy(); // an unknown kind reads "Activity", never blank
  });
});

describe("one-click to-do from a warning (C-DEAL-74)", () => {
  it("adds the warning's action as a to-do due tomorrow on the deal, then says it was added", async () => {
    const posts: unknown[] = [];
    vi.stubGlobal("fetch", vi.fn((url: string, init?: { method?: string; body?: string }) => {
      if (init?.method === "POST" && url === "/api/coach/remote/prospects/p1") {
        posts.push(JSON.parse(init.body!));
        return json({ ok: true, taskId: "t1" });
      }
      if (url.startsWith("/api/coach/remote/prospects/p1")) return json({ prospect: { id: "p1", name: "Acme", organization: null, status: "open", stage_label: null, amount: null, next_call_date: null }, calls: [], todos: [] });
      if (url.startsWith("/api/coach/remote/prospects")) return json({ prospects: [PROSPECT], totals: { open: { count: 1, amount: 0 }, won: { count: 0, amount: 0 }, lost: { count: 0, amount: 0 } }, viewerId: "r" });
      return json({});
    }));
    render(<RemotePipeline />);
    fireEvent.click(await screen.findByRole("tab", { name: /Warnings/ }));
    fireEvent.click(screen.getByRole("button", { name: `Add to-do: ${RISK_ACTION.no_next_call}` }));
    await waitFor(() => expect(posts).toEqual([{ action: "todo", title: RISK_ACTION.no_next_call, due: "2026-11-28" }]));
    expect(await screen.findByText(/Added to this deal.s to-dos, due tomorrow/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: `Add to-do: ${RISK_ACTION.no_next_call}` })).toBeNull();
    expect(screen.getByRole("button", { name: `Add to-do: ${RISK_ACTION.no_amount}` })).toBeTruthy();
  });
});
