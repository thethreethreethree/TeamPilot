// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * C-AI-30: the flow editor drafts from a description — the draft fills the name and steps and says what was left out;
 * nothing is saved until Save flow; a refusal is said and the editor keeps what it had.
 */
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => false }));
import { RemoteEngage } from "../RemoteEngage";
// The Call panel on call steps reads the app router, which every real page has.
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));

function serve(draft: { status: number; body: unknown }) {
  const posts: Array<{ url: string; body: Record<string, unknown> }> = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const u = String(url);
    if (init?.method === "POST") {
      posts.push({ url: u, body: JSON.parse(String(init.body)) });
      if (u.includes("/flows/draft")) return new Response(JSON.stringify(draft.body), { status: draft.status });
      return new Response(JSON.stringify({ ok: true }));
    }
    return new Response(JSON.stringify(u.includes("/enrolments") ? { items: [], outcomes: [], viewerId: "me" } : u.includes("/api/team") ? { members: [] } : { flows: [] }));
  }));
  return posts;
}
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Engage — draft a flow from a description", () => {
  it("fills the editor, says what was left out, and saves only on Save flow", async () => {
    const posts = serve({ status: 200, body: { draft: { name: "After the demo", dropped: 1, steps: [{ kind: "email", delay: { amount: 0, unit: "business_days" }, title: "Thanks, {first_name}", body: "Hi {first_name}," }, { kind: "call", delay: { amount: 3, unit: "business_days" }, title: "Call {first_name}" }] } } });
    render(<RemoteEngage />);
    fireEvent.click(await screen.findByText("Flows"));
    fireEvent.click(await screen.findByText("New flow"));
    fireEvent.change(screen.getByLabelText("Describe the flow"), { target: { value: "An email after the demo, then a call three days later" } });
    fireEvent.click(screen.getByRole("button", { name: "Draft it" }));
    expect(await screen.findByText(/Drafted 2 steps \(1 couldn't be used and were left out\)/)).toBeTruthy();
    expect((screen.getByLabelText("Flow name") as HTMLInputElement).value).toBe("After the demo");
    expect((screen.getByLabelText("Step 2 title") as HTMLInputElement).value).toBe("Call {first_name}");
    expect(posts.map((p) => p.url).filter((u) => !u.includes("/draft"))).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Save flow" }));
    await waitFor(() => expect(posts.at(-1)?.url).toBe("/api/coach/remote/engage/flows"));
    expect(posts.at(-1)?.body).toMatchObject({ name: "After the demo", isCompany: false });
  });
  it("a refusal is said and the editor keeps its own step", async () => {
    serve({ status: 409, body: { error: "AI writing help is off for your account right now, so it can't draft a flow. Build it step by step." } });
    render(<RemoteEngage />);
    fireEvent.click(await screen.findByText("Flows"));
    fireEvent.click(await screen.findByText("New flow"));
    fireEvent.change(screen.getByLabelText("Describe the flow"), { target: { value: "Three emails a week apart" } });
    fireEvent.click(screen.getByRole("button", { name: "Draft it" }));
    expect(await screen.findByText(/AI writing help is off/)).toBeTruthy();
    expect((screen.getByLabelText("Step 1 title") as HTMLInputElement).value).toBe("Following up on our call, {first_name}");
  });
});
