// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

/**
 * Engage — Ask about this deal (C-ENG-47). Pinned: a step card offers it, the deal is read only when it is opened,
 * and the Ask box asks the deal's calls with its record.
 */
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => false }));
import { RemoteEngage } from "../RemoteEngage";
// The Call panel on call steps reads the app router, which every real page has.
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));

const item = {
  enrolmentId: "e1", flowName: "Outreach", prospectId: "p1", dealName: "Acme renewal", contactName: "Dana", contactTitle: null, contactEmail: null, contactPhone: null,
  state: "active", stepIndex: 1, stepCount: 3, step: { kind: "linkedin", delay: { amount: 1, unit: "business_days" }, title: "Connect", subject: "Connect with Dana", text: "Hi Dana." },
  vars: { name: "Dana", company: "Acme", deal: "Acme renewal", myName: "Sam", myManager: null },
  overdue: false, dueAt: new Date().toISOString(),
};
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Engage — Ask about this deal", () => {
  it("opens on demand: reads the deal's calls, then asks them with the deal", async () => {
    const urls: string[] = [];
    const asks: Array<Record<string, unknown>> = [];
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
      const url = String(u);
      urls.push(url);
      if (init?.method === "POST") {
        asks.push(JSON.parse(String(init.body)));
        return new Response(JSON.stringify({ answer: "Send the pricing.", citations: [] }));
      }
      if (url === "/api/coach/remote/prospects/p1") return new Response(JSON.stringify({ calls: [{ id: "c1", label: "Demo", startedAt: "2026-12-10T15:00:00Z" }] }));
      if (url.includes("/on-demand-agents")) return new Response(JSON.stringify({ agents: [] }));
      return new Response(JSON.stringify(url.includes("/enrolments") ? { items: [item], outcomes: [], viewerId: "me" } : url.includes("/templates") ? { templates: [] } : url.includes("/api/team") ? { members: [] } : { flows: [] }));
    }));
    render(<RemoteEngage />);
    fireEvent.click(await screen.findByRole("button", { name: "Ask about this deal" }));
    expect(urls.filter((u) => u === "/api/coach/remote/prospects/p1")).toHaveLength(1);
    fireEvent.click(await screen.findByRole("button", { name: "What did we promise to do?" }));
    expect(await screen.findByText(/Send the pricing/)).toBeTruthy();
    expect(asks[0]).toMatchObject({ sessionIds: ["c1"], prospectId: "p1" });
    fireEvent.click(screen.getByRole("button", { name: "Hide Ask about this deal" }));
    expect(screen.queryByText(/Send the pricing/)).toBeNull();
  });
});
