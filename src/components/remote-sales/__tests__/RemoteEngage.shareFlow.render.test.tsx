// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";

/**
 * Engage → Flows → Share… (0436, Gong F24.6). Pinned: only your own personal flow offers Share; ticking a teammate
 * posts { share, userId, shared: true } and unticking posts shared: false; a flow shared with you is labelled with its
 * owner; the agent editor's flow picker leaves shared flows out (0432's rule: company or your own).
 */
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => true }));
import { RemoteEngage } from "../RemoteEngage";
// The Call panel on call steps reads the app router, which every real page has.
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const step = [{ kind: "task", delay: { amount: 0, unit: "hours" }, title: "Do it" }];
const flows = (sharedWith: string[]) => [
  { id: "f-mine", name: "My flow", isCompany: false, steps: step, mine: true, ownerId: "me", sharedWith },
  { id: "f-co", name: "Company flow", isCompany: true, steps: step, mine: false, ownerId: "boss", sharedWith: [] },
  { id: "f-theirs", name: "Ana's flow", isCompany: false, steps: step, mine: false, ownerId: "ana", sharedWith: [] },
];
const stub = (posts: Array<Record<string, unknown>>, state: { sharedWith: string[] }) =>
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const u = String(url);
    if (init?.method === "POST") {
      const b = JSON.parse(String(init.body)) as { userId: string; shared: boolean };
      posts.push(b);
      state.sharedWith = b.shared ? [...state.sharedWith, b.userId] : state.sharedWith.filter((x) => x !== b.userId);
      return new Response(JSON.stringify({ ok: true }));
    }
    if (u.includes("/api/team")) return new Response(JSON.stringify({ members: [{ id: "me", full_name: "Me" }, { id: "ana", full_name: "Ana" }, { id: "bo", full_name: "Bo" }] }));
    if (u.includes("/engage/flows")) return new Response(JSON.stringify({ flows: flows(state.sharedWith) }));
    if (u.includes("/on-demand-agents")) return new Response(JSON.stringify({ agents: [] }));
    if (u.includes("/agents")) return new Response(JSON.stringify({ agents: [], runs: [] }));
    if (u.includes("/trackers")) return new Response(JSON.stringify({ trackers: [] }));
    if (u.includes("/prospects")) return new Response(JSON.stringify({ prospects: [] }));
    return new Response(JSON.stringify({ items: [], outcomes: [], viewerId: "me" }));
  }));

describe("Engage → Flows → Share", () => {
  it("shares your own flow with a teammate, then stops", async () => {
    const posts: Array<Record<string, unknown>> = [];
    stub(posts, { sharedWith: [] });
    render(<RemoteEngage />);
    fireEvent.click(await screen.findByRole("tab", { name: "Flows" }));
    expect(await screen.findByText(/shared by Ana/)).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Share…" })).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Share…" }));
    const box = screen.getByRole("group");
    expect(within(box).queryByLabelText("Me")).toBeNull();
    fireEvent.click(within(box).getByLabelText("Bo"));
    await waitFor(() => expect(posts.at(-1)).toEqual({ share: "f-mine", userId: "bo", shared: true }));
    expect(await screen.findByText("Shared with Bo")).toBeTruthy();
    await waitFor(() => expect((within(screen.getByRole("group")).getByLabelText("Bo") as HTMLInputElement).checked).toBe(true));
    fireEvent.click(within(screen.getByRole("group")).getByLabelText("Bo"));
    await waitFor(() => expect(posts.at(-1)).toEqual({ share: "f-mine", userId: "bo", shared: false }));
    await waitFor(() => expect(screen.queryByText("Shared with Bo")).toBeNull());
  });
  it("the agent editor offers company flows and your own, not one shared with you", async () => {
    stub([], { sharedWith: [] });
    render(<RemoteEngage />);
    fireEvent.click(await screen.findByRole("tab", { name: "Agents" }));
    fireEvent.click(await screen.findByRole("button", { name: /New agent/ }));
    const pick = (await screen.findByLabelText("Flow")) as HTMLSelectElement;
    await waitFor(() => expect(pick.disabled).toBe(false));
    const names = [...pick.options].map((o) => o.textContent ?? "");
    expect(names.some((n) => n.includes("My flow"))).toBe(true);
    expect(names.some((n) => n.includes("Company flow"))).toBe(true);
    expect(names.some((n) => n.includes("Ana's flow"))).toBe(false);
  });
});
