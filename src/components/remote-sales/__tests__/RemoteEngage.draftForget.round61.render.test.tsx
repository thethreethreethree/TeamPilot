// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * Review round 61 (cross-exam): skipping a step and taking someone out of the flow forget the step's kept draft, like
 * Mark sent; and a draft kept for another step at the same position (a flow edited meanwhile) is not shown.
 */
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => false }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
import { RemoteEngage } from "../RemoteEngage";

const KEY = "elostate-engage-draft:e1:0";
const AI = "Hi Dana, AI-written follow-up.";
const item = () => ({
  enrolmentId: "e1", flowName: "After the call", prospectId: "d1", dealName: "Acme", contactName: "Dana", contactTitle: null,
  contactEmail: "dana@example.com", contactPhone: null, state: "active", stepIndex: 0, stepCount: 2,
  step: { kind: "email", delay: { amount: 0, unit: "business_days" }, title: "Step 1", subject: "Subject 1", text: "Body of the flow step" },
  dueAt: new Date(Date.now() - 60_000).toISOString(), overdue: true, snoozedUntil: null,
});
function serve() {
  const st = { done: false, posts: [] as Array<{ kind?: string }> };
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const u = String(url);
    if (init?.method === "POST" && u === "/api/coach/remote/engage/draft") return new Response(JSON.stringify({ draft: AI }));
    if (init?.method === "POST") {
      st.posts.push(JSON.parse(String(init.body)) as { kind?: string });
      st.done = true;
      return new Response(JSON.stringify({ ok: true }));
    }
    if (u.includes("/templates")) return new Response(JSON.stringify({ templates: [] }));
    return new Response(JSON.stringify(u.includes("/enrolments") ? { items: st.done ? [] : [item()], outcomes: [], viewerId: "me" } : u.includes("/api/team") ? { members: [] } : { flows: [] }));
  }));
  return st;
}
const kept = (step?: string) =>
  JSON.stringify({ draft: "Kept draft", subject: null, paidShown: true, beforeRephrase: null, paidBeforeRephrase: false, draftOpened: [], templateUsed: null, note: "", ...(step ? { step } : {}), savedAt: Date.now() });

beforeEach(() => { window.sessionStorage.clear(); window.localStorage.clear(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); window.sessionStorage.clear(); window.localStorage.clear(); });

describe("a finished step forgets its kept draft (review round 61)", () => {
  for (const [label, kind] of [["Skip this step", "skip_step"], ["Take them out of this flow", "remove"], ["They replied", "replied"]] as const) {
    it(`${label} clears the kept draft and does not write it back`, async () => {
      const st = serve();
      render(<RemoteEngage />);
      fireEvent.click(await screen.findByRole("button", { name: "Draft from the last call" }));
      await screen.findByDisplayValue(AI);
      await waitFor(() => expect(window.sessionStorage.getItem(KEY)).not.toBeNull());
      fireEvent.click(screen.getAllByRole("button", { name: label })[0]!);
      await waitFor(() => expect(st.posts.some((p) => p.kind === kind)).toBe(true));
      await waitFor(() => expect(window.sessionStorage.getItem(KEY)).toBeNull());
      await new Promise((r) => setTimeout(r, 30));
      expect(window.sessionStorage.getItem(KEY)).toBeNull();
    });
  }
});

describe("a kept draft is shown only on the step it was written for (review round 61)", () => {
  it("a draft kept for another step at this position is not shown", async () => {
    window.sessionStorage.setItem(KEY, kept("email|Old step"));
    serve();
    render(<RemoteEngage />);
    expect(await screen.findByRole("button", { name: "Draft from the last call" })).toBeTruthy();
    expect(screen.queryByDisplayValue("Kept draft")).toBeNull();
  });
  it("a new draft is kept with the step it was written for", async () => {
    serve();
    render(<RemoteEngage />);
    fireEvent.click(await screen.findByRole("button", { name: "Draft from the last call" }));
    await screen.findByDisplayValue(AI);
    await waitFor(() => expect(JSON.parse(window.sessionStorage.getItem(KEY) ?? "{}").step).toBe("email|Step 1"));
  });
  it("a draft kept for this step is shown", async () => {
    window.sessionStorage.setItem(KEY, kept("email|Step 1"));
    serve();
    render(<RemoteEngage />);
    expect(await screen.findByDisplayValue("Kept draft")).toBeTruthy();
  });
});
