// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * Engage — a LinkedIn step (0492; Gong C-ENG-02). Pinned: Today shows the flow's message, a LinkedIn people search for
 * the person and their company (opened in a new tab), and "Mark sent" completes the step; the builder offers the kind.
 */
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => false }));
import { RemoteEngage, linkedInSearch } from "../RemoteEngage";
// The Call panel on call steps reads the app router, which every real page has.
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));

const item = (contactName: string | null) => ({
  enrolmentId: "e1", flowName: "Outreach", prospectId: "p1", dealName: "Acme renewal", contactName, contactTitle: null, contactEmail: null, contactPhone: null,
  state: "active", stepIndex: 1, stepCount: 3, step: { kind: "linkedin", delay: { amount: 1, unit: "business_days" }, title: "Connect", subject: "Connect with Dana", text: "Hi Dana, good to meet you on the call." },
  vars: { name: contactName, company: "Acme & Co", deal: "Acme renewal", myName: "Sam", myManager: null },
  overdue: false, dueAt: new Date().toISOString(),
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
function serve(items: unknown[], posts: unknown[] = []) {
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      posts.push(JSON.parse(String(init.body)));
      return new Response(JSON.stringify({ ok: true }));
    }
    return new Response(JSON.stringify(String(u).includes("/enrolments") ? { items, outcomes: [], viewerId: "me" } : String(u).includes("/templates") ? { templates: [] } : String(u).includes("/api/team") ? { members: [] } : { flows: [] }));
  }));
}

describe("Engage — LinkedIn step", () => {
  it("shows the message, searches LinkedIn for the person at their company, and marks it sent", async () => {
    const posts: Array<Record<string, unknown>> = [];
    serve([item("Dana Reyes")], posts);
    render(<RemoteEngage />);
    expect(await screen.findByText("Connect with Dana")).toBeTruthy();
    expect(screen.getByText("Hi Dana, good to meet you on the call.")).toBeTruthy();
    const find = screen.getByRole("link", { name: /Find on LinkedIn/ }) as HTMLAnchorElement;
    expect(find.href).toBe("https://www.linkedin.com/search/results/people/?keywords=Dana%20Reyes%20Acme%20%26%20Co");
    expect(find.target).toBe("_blank");
    expect(find.rel).toContain("noopener");
    fireEvent.click(screen.getByRole("button", { name: "Mark sent" }));
    await waitFor(() => expect(posts.at(-1)).toMatchObject({ action: "step", enrolmentId: "e1", kind: "complete_step" }));
  });
  it("no name: says so instead of an empty search", async () => {
    serve([item(null)]);
    render(<RemoteEngage />);
    expect(await screen.findByText(/No name on this contact/)).toBeTruthy();
    expect(screen.queryByRole("link", { name: /Find on LinkedIn/ })).toBeNull();
  });
  it("linkedInSearch leaves out a missing company", () => {
    expect(linkedInSearch("Dana Reyes", null)).toBe("https://www.linkedin.com/search/results/people/?keywords=Dana%20Reyes");
  });
});
