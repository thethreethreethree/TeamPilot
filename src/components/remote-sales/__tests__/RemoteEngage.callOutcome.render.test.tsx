// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * Engage → Agents, "a call ends with an outcome" (0472; C-ENG-04). Pinned: the list says the trigger with the outcomes
 * in words; the editor keeps Save off until an outcome is ticked, and saves the ticked outcomes (a dial's and a recorded
 * call's) in the order ticked, with un-ticking removing one.
 */
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => true }));
import { RemoteEngage } from "../RemoteEngage";
// The Call panel on call steps reads the app router, which every real page has.
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const REP = "11111111-1111-4111-8111-111111111111";
const stub = (agents: unknown[], posts: Array<Record<string, unknown>>) =>
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      posts.push(JSON.parse(String(init.body)));
      return new Response(JSON.stringify({ id: "a1" }));
    }
    const u = String(url);
    if (u.includes("/api/team")) return new Response(JSON.stringify({ members: [{ id: REP, full_name: "Dana Rep" }] }));
    if (u.includes("/on-demand-agents")) return new Response(JSON.stringify({ agents: [] }));
    if (u.includes("/agents")) return new Response(JSON.stringify({ agents, runs: [] }));
    if (u.includes("/trackers")) return new Response(JSON.stringify({ trackers: [] }));
    if (u.includes("/prospects")) return new Response(JSON.stringify({ prospects: [] }));
    return new Response(JSON.stringify({ items: [], outcomes: [], flows: [], viewerId: "me" }));
  }));

describe("Engage → Agents call outcome", () => {
  it("lists the trigger with the outcomes in words", async () => {
    stub([{ id: "a1", name: "Booked", trigger: { kind: "call_outcome", outcomes: ["meeting_booked", "sold"] }, actions: [{ kind: "notify", to: "owner" }], enabled: true }], []);
    render(<RemoteEngage />);
    fireEvent.click(await screen.findByRole("tab", { name: "Agents" }));
    expect(await screen.findByText(/When a deal.s call ends with “Meeting booked” or “Sold” \(once per call and outcome\): notify me\./)).toBeTruthy();
  });

  it("saves the ticked outcomes; Save stays off with none", async () => {
    const posts: Array<Record<string, unknown>> = [];
    stub([], posts);
    render(<RemoteEngage />);
    fireEvent.click(await screen.findByRole("tab", { name: "Agents" }));
    fireEvent.click(await screen.findByRole("button", { name: /New agent/ }));
    fireEvent.change(screen.getByLabelText("Agent name"), { target: { value: "Booked" } });
    fireEvent.click(screen.getByRole("button", { name: "A call ends with an outcome" }));
    expect((screen.getByRole("button", { name: "Save agent" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByLabelText("Meeting booked"));
    fireEvent.click(screen.getByLabelText("Busy"));
    fireEvent.click(screen.getByLabelText("Sold"));
    fireEvent.click(screen.getByLabelText("Busy"));
    fireEvent.click(screen.getByRole("button", { name: "Save agent" }));
    await waitFor(() => expect(posts.at(-1)).toEqual({ name: "Booked", trigger: { kind: "call_outcome", outcomes: ["meeting_booked", "sold"] }, actions: [{ kind: "brief" }, { kind: "notify", to: "rep" }] }));
  });

  // Gong builder 4: the "Follow up after the call" template fills the editor with the outcome trigger; nothing is saved
  // until Save, and un-ticking every outcome turns Save off again.
  it("the call-outcome template fills the editor with its outcomes and saves only on Save", async () => {
    const posts: Array<Record<string, unknown>> = [];
    stub([], posts);
    render(<RemoteEngage />);
    fireEvent.click(await screen.findByRole("tab", { name: "Agents" }));
    fireEvent.click(await screen.findByRole("button", { name: "Follow up after the call" }));
    expect((screen.getByLabelText("Follow up") as HTMLInputElement).checked).toBe(true);
    expect((screen.getByLabelText("Undecided") as HTMLInputElement).checked).toBe(true);
    expect((screen.getByLabelText("Sold") as HTMLInputElement).checked).toBe(false);
    expect(screen.getByText(/A call put on a deal after its outcome was saved runs it then\./)).toBeTruthy();
    expect(posts).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Save agent" }));
    await waitFor(() => expect(posts.at(-1)).toMatchObject({ name: "Follow up after the call", trigger: { kind: "call_outcome", outcomes: ["follow_up", "undecided"] } }));
    expect((posts.at(-1)!.actions as Array<{ kind: string }>).map((a) => a.kind)).toEqual(["notify", "todo"]);
  });
  it("un-ticking every outcome of the template turns Save off", async () => {
    stub([], []);
    render(<RemoteEngage />);
    fireEvent.click(await screen.findByRole("tab", { name: "Agents" }));
    fireEvent.click(await screen.findByRole("button", { name: "Meeting booked" }));
    fireEvent.click(screen.getByLabelText("Meeting booked"));
    expect((screen.getByRole("button", { name: "Save agent" }) as HTMLButtonElement).disabled).toBe(true);
  });
});

