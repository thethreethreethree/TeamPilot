// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * Engage → Agents, "describe it" (C-AI-18). Pinned: Draft it stays off under 10 characters; a draft only fills the
 * editor (nothing is saved until Save) — including the tracker, which a prefilled editor once ignored; the message
 * says how many steps were left out; a refusal shows the server's words and opens nothing.
 */
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => true }));
import { RemoteEngage } from "../RemoteEngage";
// The Call panel on call steps reads the app router, which every real page has.
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const TR = "11111111-1111-4111-8111-111111111111";
const stub = (draft: { status: number; body: unknown }, posts: Array<{ url: string; body: Record<string, unknown> }>) =>
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const u = String(url);
    if (init?.method === "POST") {
      posts.push({ url: u, body: JSON.parse(String(init.body)) });
      if (u.includes("/agents/draft")) return new Response(JSON.stringify(draft.body), { status: draft.status });
      return new Response(JSON.stringify({ id: "a1" }));
    }
    if (u.includes("/api/team")) return new Response(JSON.stringify({ members: [] }));
    if (u.includes("/on-demand-agents")) return new Response(JSON.stringify({ agents: [] }));
    if (u.includes("/agents")) return new Response(JSON.stringify({ agents: [], runs: [] }));
    if (u.includes("/trackers")) return new Response(JSON.stringify({ trackers: [{ id: TR, name: "Competitor" }] }));
    if (u.includes("/prospects")) return new Response(JSON.stringify({ prospects: [] }));
    return new Response(JSON.stringify({ items: [], outcomes: [], flows: [], viewerId: "me" }));
  }));

describe("Engage → Agents describe it", () => {
  it("a draft fills the editor, tracker included; only Save writes", async () => {
    const posts: Array<{ url: string; body: Record<string, unknown> }> = [];
    stub({ status: 200, body: { draft: { name: "Competitor alert", trigger: { kind: "tracker_heard", tracker_id: TR }, actions: [{ kind: "notify", to: "owner" }], dropped: 1, repsMissing: 1 } } }, posts);
    render(<RemoteEngage />);
    fireEvent.click(await screen.findByRole("tab", { name: "Agents" }));
    const box = await screen.findByLabelText("Describe an agent");
    fireEvent.change(box, { target: { value: "too short" } });
    expect((screen.getByRole("button", { name: "Draft it" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(box, { target: { value: "When a competitor is mentioned, tell me." } });
    fireEvent.click(screen.getByRole("button", { name: "Draft it" }));
    expect(await screen.findByText(/Drafted from what you wrote — 1 step it couldn't make valid was left out\. 1 rep you named isn't on your team list, so it isn't limited to that rep: pick the reps before saving\./)).toBeTruthy();
    expect((screen.getByLabelText("Agent name") as HTMLInputElement).value).toBe("Competitor alert");
    await waitFor(() => expect((screen.getByLabelText("Tracker") as HTMLSelectElement).value).toBe(TR));
    expect(posts.map((p) => p.url)).toEqual(["/api/coach/remote/agents/draft"]);
    expect(posts[0]?.body).toEqual({ description: "When a competitor is mentioned, tell me." });
    fireEvent.click(screen.getByRole("button", { name: "Save agent" }));
    await waitFor(() => expect(posts.at(-1)).toEqual({ url: "/api/coach/remote/agents", body: { name: "Competitor alert", trigger: { kind: "tracker_heard", tracker_id: TR }, actions: [{ kind: "notify", to: "owner" }] } }));
  });

  it("a refusal shows the server's words and opens no editor", async () => {
    stub({ status: 409, body: { error: "AI is off for your company, so it can't draft an agent." } }, []);
    render(<RemoteEngage />);
    fireEvent.click(await screen.findByRole("tab", { name: "Agents" }));
    fireEvent.change(await screen.findByLabelText("Describe an agent"), { target: { value: "When a competitor is mentioned, tell me." } });
    fireEvent.click(screen.getByRole("button", { name: "Draft it" }));
    expect(await screen.findByText("AI is off for your company, so it can't draft an agent.")).toBeTruthy();
    expect(screen.queryByLabelText("Agent name")).toBeNull();
  });
});
