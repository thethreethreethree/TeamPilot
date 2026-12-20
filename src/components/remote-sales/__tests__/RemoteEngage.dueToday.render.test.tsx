// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

/** Engage Today, "Due now and today" (review 2026-12-20): today ends at midnight on the viewer's clock, not 24 hours
 *  from now — at 9 pm a step due tomorrow morning is a later step. */
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => false }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
import { RemoteEngage } from "../RemoteEngage";

const item = (id: string, deal: string, dueAt: string) => ({
  enrolmentId: id, flowName: "After the call", prospectId: `p-${id}`, dealName: deal, contactName: "Dana", contactTitle: null, contactEmail: null, contactPhone: null,
  state: "active", stepIndex: 0, stepCount: 1, step: { kind: "task", delay: { amount: 0, unit: "business_days" }, title: `Step for ${deal}`, subject: `Step for ${deal}`, text: "" },
  overdue: false, dueAt,
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("Engage — due now and today", () => {
  it("at 9 pm, a step due tonight is today's and one due tomorrow morning is not", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const now = new Date(2026, 11, 14, 21, 0, 0); // local 9 pm
    vi.setSystemTime(now);
    const tonight = new Date(2026, 11, 14, 23, 0, 0).toISOString();
    const tomorrow = new Date(2026, 11, 15, 8, 0, 0).toISOString(); // 11 hours away: inside 24 hours, not today
    const items = [item("e1", "Tonight", tonight), item("e2", "Tomorrow", tomorrow)];
    vi.stubGlobal("fetch", vi.fn(async (u: string) => new Response(JSON.stringify(String(u).includes("/enrolments") ? { items, outcomes: [], viewerId: "me" } : String(u).includes("/api/team") ? { members: [] } : { flows: [], templates: [] }))));
    render(<RemoteEngage />);
    expect(await screen.findByText("Step for Tonight")).toBeTruthy();
    expect(screen.getByText("Due now and today (1)")).toBeTruthy();
  });
});
