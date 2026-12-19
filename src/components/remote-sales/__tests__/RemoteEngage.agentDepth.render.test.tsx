// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * Engage → Agents, depth (0469; C-AI-18/19/20). Pinned: the list says a contact/field trigger, the set-category action
 * and the conditions in words (reps by name); the editor saves a contact trigger with a role, conditions (amount and a
 * ticked rep) and a set-category action with its reason; a bad amount keeps Save off; no conditions sends no "when".
 */
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => true }));
import { RemoteEngage, customFieldWord } from "../RemoteEngage";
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
    if (u.includes("/deal-stages")) return new Response(JSON.stringify({ stages: [{ name: "Demo", kind: "open" }, { name: "Proposal", kind: "open" }, { name: "Won", kind: "won" }] }));
    if (u.includes("/api/team")) return new Response(JSON.stringify({ members: [{ id: REP, full_name: "Dana Rep" }] }));
    if (u.includes("/ai-fields")) return new Response(JSON.stringify({ available: true, fields: [{ id: "budget-ab12cd", name: "Budget", question: "q", type: "yes_no" }] }));
    if (u.includes("/on-demand-agents")) return new Response(JSON.stringify({ agents: [] }));
    if (u.includes("/agents")) return new Response(JSON.stringify({ agents, runs: [] }));
    if (u.includes("/trackers")) return new Response(JSON.stringify({ trackers: [] }));
    if (u.includes("/prospects")) return new Response(JSON.stringify({ prospects: [] }));
    return new Response(JSON.stringify({ items: [], outcomes: [], flows: [], viewerId: "me" }));
  }));

describe("Engage → Agents depth", () => {
  it("lists the new triggers, the category action and the conditions in words", async () => {
    stub([
      { id: "a1", name: "Champion", trigger: { kind: "contact_added", role: "champion", when: { min_amount: 5000, reps: [REP] } }, actions: [{ kind: "set_category", category: "commit", reason: "decision_maker_engaged" }], enabled: true },
      { id: "a2", name: "Slip", trigger: { kind: "field_changed", field: "close_date" }, actions: [{ kind: "notify", to: "owner" }], enabled: true },
    ], []);
    render(<RemoteEngage />);
    fireEvent.click(await screen.findByRole("tab", { name: "Agents" }));
    expect(await screen.findByText(/When a contact joins a deal as its champion \(once per deal and contact\): put the deal in “Commit”/)).toBeTruthy();
    expect(await screen.findByText(/Only when the deal's amount is at least 5,000 and the deal's rep is Dana Rep\./)).toBeTruthy();
    expect(screen.getByText(/When a deal.s close date changes: notify me\./)).toBeTruthy();
  });

  it("saves a contact trigger with conditions and a set-category action", async () => {
    const posts: Array<Record<string, unknown>> = [];
    stub([], posts);
    render(<RemoteEngage />);
    fireEvent.click(await screen.findByRole("tab", { name: "Agents" }));
    fireEvent.click(await screen.findByRole("button", { name: /New agent/ }));
    fireEvent.change(screen.getByLabelText("Agent name"), { target: { value: "Champion found" } });
    fireEvent.click(screen.getByRole("button", { name: "A contact joins a deal" }));
    fireEvent.change(screen.getByLabelText("Contact role"), { target: { value: "champion" } });
    fireEvent.change(screen.getByLabelText("Minimum deal amount"), { target: { value: "-3" } });
    expect((screen.getByRole("button", { name: "Save agent" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Minimum deal amount"), { target: { value: "5000" } });
    fireEvent.click(await screen.findByLabelText("Dana Rep"));
    fireEvent.change(screen.getByLabelText("Forecast category"), { target: { value: "best_case" } });
    fireEvent.change(screen.getByLabelText("Reason"), { target: { value: "decision_maker_engaged" } });
    fireEvent.click(screen.getByRole("button", { name: "Save agent" }));
    await waitFor(() => expect(posts.at(-1)).toEqual({
      name: "Champion found",
      trigger: { kind: "contact_added", role: "champion", when: { min_amount: 5000, reps: [REP] } },
      actions: [{ kind: "brief" }, { kind: "notify", to: "rep" }, { kind: "set_category", category: "best_case", reason: "decision_maker_engaged" }],
    }));
  });

  it("a field trigger with no conditions sends no when", async () => {
    const posts: Array<Record<string, unknown>> = [];
    stub([], posts);
    render(<RemoteEngage />);
    fireEvent.click(await screen.findByRole("tab", { name: "Agents" }));
    fireEvent.click(await screen.findByRole("button", { name: /New agent/ }));
    fireEvent.change(screen.getByLabelText("Agent name"), { target: { value: "Amount moved" } });
    fireEvent.click(screen.getByRole("button", { name: "A deal field changes" }));
    fireEvent.click(screen.getByRole("button", { name: "Save agent" }));
    await waitFor(() => expect(posts.at(-1)).toEqual({ name: "Amount moved", trigger: { kind: "field_changed", field: "amount" }, actions: [{ kind: "brief" }, { kind: "notify", to: "rep" }] }));
  });
  it("0550: a company field can be picked, is saved by its id, and an agent on it reads back by the field's name", async () => {
    const posts: Array<Record<string, unknown>> = [];
    stub([{ id: "a9", name: "Budget moved", trigger: { kind: "field_changed", field: "custom", field_id: "budget-ab12cd" }, actions: [{ kind: "notify", to: "rep" }], enabled: true }], posts);
    render(<RemoteEngage />);
    fireEvent.click(await screen.findByRole("tab", { name: "Agents" }));
    expect(await screen.findByText(/When a deal.s “Budget” field changes/)).toBeTruthy();
    fireEvent.click(await screen.findByRole("button", { name: /New agent/ }));
    fireEvent.change(screen.getByLabelText("Agent name"), { target: { value: "Budget moved" } });
    fireEvent.click(screen.getByRole("button", { name: "A deal field changes" }));
    await screen.findByRole("option", { name: "Budget" });
    fireEvent.change(screen.getByLabelText("Which field"), { target: { value: "custom:budget-ab12cd" } });
    fireEvent.click(screen.getByRole("button", { name: "Save agent" }));
    await waitFor(() => expect(posts.at(-1)).toMatchObject({ trigger: { kind: "field_changed", field: "custom", field_id: "budget-ab12cd" } }));
  });
  it("C-DEAL-57: a tracker agent only at Proposal saves the stage condition and reads it back in words", async () => {
    const posts: Array<Record<string, unknown>> = [];
    stub([{ id: "a3", name: "Competitor late", trigger: { kind: "call_linked", when: { stages: ["Proposal"] } }, actions: [{ kind: "notify", to: "owner" }], enabled: true }], posts);
    render(<RemoteEngage />);
    fireEvent.click(await screen.findByRole("tab", { name: "Agents" }));
    expect(await screen.findByText(/Only when the deal is at Proposal\./)).toBeTruthy();
    fireEvent.click(await screen.findByRole("button", { name: /New agent/ }));
    fireEvent.change(screen.getByLabelText("Agent name"), { target: { value: "Late stage" } });
    fireEvent.click(screen.getByRole("button", { name: "A call is added to a deal" }));
    // Open stages only: a won stage is not offered.
    expect(screen.queryByLabelText("Won")).toBeNull();
    fireEvent.click(await screen.findByLabelText("Proposal"));
    fireEvent.click(screen.getByRole("button", { name: "Save agent" }));
    await waitFor(() => expect((posts.at(-1) as { trigger: unknown }).trigger).toEqual({ kind: "call_linked", when: { stages: ["Proposal"] } }));
  });
  it("0552: with two conditions the editor offers any-of, saves it, and the list reads it with or", async () => {
    const posts: Array<Record<string, unknown>> = [];
    stub([{ id: "a4", name: "Big or late", trigger: { kind: "call_linked", when: { min_amount: 9000, stages: ["Proposal"], match: "any" } }, actions: [{ kind: "notify", to: "owner" }], enabled: true }], posts);
    render(<RemoteEngage />);
    fireEvent.click(await screen.findByRole("tab", { name: "Agents" }));
    expect(await screen.findByText(/Only when the deal's amount is at least 9,000 or the deal is at Proposal\./)).toBeTruthy();
    fireEvent.click(await screen.findByRole("button", { name: /New agent/ }));
    fireEvent.change(screen.getByLabelText("Agent name"), { target: { value: "Either" } });
    fireEvent.click(screen.getByRole("button", { name: "A call is added to a deal" }));
    fireEvent.change(screen.getByLabelText("Minimum deal amount"), { target: { value: "5000" } });
    // One condition: nothing to choose between.
    expect(screen.queryByLabelText("Which conditions must hold")).toBeNull();
    fireEvent.click(await screen.findByLabelText("Proposal"));
    fireEvent.change(screen.getByLabelText("Which conditions must hold"), { target: { value: "any" } });
    fireEvent.click(screen.getByRole("button", { name: "Save agent" }));
    await waitFor(() => expect((posts.at(-1) as { trigger: unknown }).trigger).toEqual({ kind: "call_linked", when: { min_amount: 5000, stages: ["Proposal"], match: "any" } }));
  });
  it("customFieldWord: the name; company field while names are unknown; removed only when the loaded list lacks it", () => {
    expect(customFieldWord([{ id: "b", name: "Budget" }], "b")).toBe("“Budget” field");
    expect(customFieldWord(null, "b")).toBe("company field");
    expect(customFieldWord([{ id: "x", name: "Other" }], "b")).toBe("field (one no longer on your list)");
  });
  it("a failed read of the company fields never says the agent's field was removed", async () => {
    stub([{ id: "a9", name: "Budget moved", trigger: { kind: "field_changed", field: "custom", field_id: "budget-ab12cd" }, actions: [{ kind: "notify", to: "rep" }], enabled: true }], []);
    const inner = globalThis.fetch;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => (String(url).includes("/ai-fields") ? new Response("{}", { status: 500 }) : inner(url, init))));
    render(<RemoteEngage />);
    fireEvent.click(await screen.findByRole("tab", { name: "Agents" }));
    expect(await screen.findByText(/When a deal.s company field changes/)).toBeTruthy();
    expect(screen.queryByText(/no longer on your list/)).toBeNull();
  });
  it("the tracker picker says when trackers couldn't load, and when there are none yet", async () => {
    stub([], []);
    const inner = globalThis.fetch;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => (String(url).includes("/trackers") ? new Response("{}", { status: 500 }) : inner(url, init))));
    render(<RemoteEngage />);
    fireEvent.click(await screen.findByRole("tab", { name: "Agents" }));
    fireEvent.click(await screen.findByRole("button", { name: /New agent/ }));
    fireEvent.click(screen.getByRole("button", { name: /A tracker is heard/ }));
    expect(await screen.findByRole("option", { name: "couldn't load your trackers" })).toBeTruthy();
    cleanup();
    stub([], []);
    render(<RemoteEngage />);
    fireEvent.click(await screen.findByRole("tab", { name: "Agents" }));
    fireEvent.click(await screen.findByRole("button", { name: /New agent/ }));
    fireEvent.click(screen.getByRole("button", { name: /A tracker is heard/ }));
    expect(await screen.findByRole("option", { name: "no trackers yet — add one under Trackers" })).toBeTruthy();
  });
  it("while the team, stages and flows are still loading, the editor says loading, never couldn't load or none yet", async () => {
    stub([], []);
    const inner = globalThis.fetch;
    const pending = new Promise<Response>(() => {});
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      const u = String(url);
      return u.includes("/deal-stages") || u.includes("/api/team") || u.includes("/engage/flows") ? pending : inner(url, init);
    }));
    render(<RemoteEngage />);
    fireEvent.click(await screen.findByRole("tab", { name: "Agents" }));
    fireEvent.click(await screen.findByRole("button", { name: /New agent/ }));
    expect(await screen.findByText("loading your team…")).toBeTruthy();
    expect(screen.getByText("loading your stages…")).toBeTruthy();
    expect(screen.getByRole("option", { name: "loading flows…" })).toBeTruthy();
    expect(screen.queryByText(/couldn.t load your (team|stages)|no stages set up yet|no teammates yet/)).toBeNull();
    expect(screen.queryByRole("option", { name: /couldn't load flows|no flows yet/ })).toBeNull();
  });
});
