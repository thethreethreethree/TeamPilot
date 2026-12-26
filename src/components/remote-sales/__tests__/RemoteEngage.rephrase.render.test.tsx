// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * Engage → an email step, "Change the tone…" (C-ENG-42). Pinned: the flow's own text is sent with the tone; the rewrite
 * replaces the email on screen (and in the mail link), with one undo back to the words before it; a refusal leaves the
 * email as it was and says so. Nothing is saved: only the rephrase is POSTed.
 */
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => false }));
import { RemoteEngage } from "../RemoteEngage";
// The Call panel on call steps reads the app router, which every real page has.
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));

const ITEM = {
  enrolmentId: "e1", flowName: "After the call", prospectId: "d1", dealName: "Acme", contactName: "Dana", contactTitle: null,
  contactEmail: "dana@example.com", contactPhone: null, state: "active", stepIndex: 0, stepCount: 1,
  step: { kind: "email", delay: { amount: 0, unit: "business_days" }, title: "Hi", subject: "Hi Dana", text: "Hello Dana, the plan is $65 a month." },
  dueAt: new Date(Date.now() - 60_000).toISOString(), overdue: true,
};
function serve(reply: { status: number; body: unknown }) {
  const posts: Array<{ url: string; body: Record<string, unknown> }> = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const u = String(url);
    if (init?.method === "POST") {
      posts.push({ url: u, body: JSON.parse(String(init.body)) });
      return new Response(JSON.stringify(reply.body), { status: reply.status });
    }
    return new Response(JSON.stringify(u.includes("/enrolments") ? { items: [ITEM], outcomes: [], viewerId: "me" } : u.includes("/api/team") ? { members: [] } : { flows: [], templates: [] }));
  }));
  return posts;
}
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  // Cross-exam round 60: a step card keeps its draft in this tab, so one test's draft must not reach the next.
  window.sessionStorage.clear();
});

describe("Engage — change the tone", () => {
  it("rewrites the email on screen, with an undo; only the rephrase is sent", async () => {
    const posts = serve({ status: 200, body: { text: "Dana — $65 a month." } });
    render(<RemoteEngage />);
    fireEvent.change(await screen.findByLabelText("Change the tone"), { target: { value: "shorter" } });
    await waitFor(() => expect((screen.getByLabelText("Email draft") as HTMLTextAreaElement).value).toBe("Dana — $65 a month."));
    expect(posts).toEqual([{ url: "/api/coach/remote/engage/rephrase", body: { text: "Hello Dana, the plan is $65 a month.", tone: "shorter" } }]);
    expect(screen.getByText("Open in email").closest("a")!.getAttribute("href")).toContain(`body=${encodeURIComponent("Dana — $65 a month.")}`);
    fireEvent.click(screen.getByRole("button", { name: "Undo the rewrite" }));
    expect((screen.getByLabelText("Email draft") as HTMLTextAreaElement).value).toBe("Hello Dana, the plan is $65 a month.");
    expect(screen.queryByRole("button", { name: "Undo the rewrite" })).toBeNull();
  });
  it("a refusal leaves the email as it was and says so", async () => {
    serve({ status: 502, body: { error: "The rewrite didn't come back usable — your email is unchanged. Try again." } });
    render(<RemoteEngage />);
    fireEvent.change(await screen.findByLabelText("Change the tone"), { target: { value: "formal" } });
    expect(await screen.findByText(/your email is unchanged/)).toBeTruthy();
    expect(screen.queryByLabelText("Email draft")).toBeNull();
    expect(screen.getByText("Hello Dana, the plan is $65 a month.")).toBeTruthy();
  });
});
