// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * Engage → Agents (0379/0380/0382). Pinned: a manager can save a "close date is near" agent (no tracker needed — the
 * Save button once required one for every non-stage trigger), and it posts the trigger with its days.
 */
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => true }));
import { RemoteEngage } from "../RemoteEngage";
// The Call panel on call steps reads the app router, which every real page has.
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Engage → Agents", () => {
  // 0451: an agent set on "Proposal" keeps firing after the stage is renamed (0450); the list names it as it is now.
  it("names a stage trigger by the stage's name today, else as written", async () => {
    const agents = [
      { id: "a1", name: "Renamed", trigger: { kind: "deal_stage", label: "Proposal" }, actions: [{ kind: "notify", to: "rep" }], enabled: true, trigger_stage_label_now: "Offer" },
      { id: "a2", name: "Plain", trigger: { kind: "deal_stage", label: "Demo" }, actions: [{ kind: "notify", to: "rep" }], enabled: true },
    ];
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      const u = String(url);
      if (u.includes("/on-demand-agents")) return new Response(JSON.stringify({ agents: [] }));
      if (u.includes("/agents")) return new Response(JSON.stringify({ agents, runs: [] }));
      if (u.includes("/trackers")) return new Response(JSON.stringify({ trackers: [] }));
      if (u.includes("/prospects")) return new Response(JSON.stringify({ prospects: [] }));
      return new Response(JSON.stringify({ items: [], outcomes: [], flows: [], viewerId: "me" }));
    }));
    render(<RemoteEngage />);
    fireEvent.click(await screen.findByRole("tab", { name: "Agents" }));
    expect(await screen.findByText(/When a deal reaches “Offer”/)).toBeTruthy();
    expect(screen.queryByText(/reaches “Proposal”/)).toBeNull();
    expect(screen.getByText(/When a deal reaches “Demo”/)).toBeTruthy();
  });
  it("saves a close-date agent with its days", async () => {
    const posts: Array<Record<string, unknown>> = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        posts.push(JSON.parse(String(init.body)));
        return new Response(JSON.stringify({ id: "a1" }));
      }
      const u = String(url);
      if (u.includes("/on-demand-agents")) return new Response(JSON.stringify({ agents: [] }));
      if (u.includes("/agents")) return new Response(JSON.stringify({ agents: [], runs: [] }));
      if (u.includes("/trackers")) return new Response(JSON.stringify({ trackers: [] }));
      if (u.includes("/prospects")) return new Response(JSON.stringify({ prospects: [] }));
      return new Response(JSON.stringify({ items: [], outcomes: [], flows: [], viewerId: "me" }));
    }));
    render(<RemoteEngage />);
    fireEvent.click(await screen.findByRole("tab", { name: "Agents" }));
    fireEvent.click(await screen.findByRole("button", { name: /New agent/ }));
    fireEvent.change(screen.getByLabelText("Agent name"), { target: { value: "Close soon" } });
    fireEvent.click(screen.getByRole("button", { name: "A close date is near" }));
    fireEvent.change(screen.getByLabelText("Days before the close date"), { target: { value: "5" } });
    const save = screen.getByRole("button", { name: "Save agent" }) as HTMLButtonElement;
    expect(save.disabled).toBe(false);
    fireEvent.click(save);
    await waitFor(() => expect(posts.at(-1)).toMatchObject({ name: "Close soon", trigger: { kind: "close_date_near", days: 5 } }));
  });
  it("a template (E8) fills the editor and saves nothing until Save; what's saved is what was shown", async () => {
    const posts: Array<Record<string, unknown>> = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        posts.push(JSON.parse(String(init.body)));
        return new Response(JSON.stringify({ id: "a1" }));
      }
      const u = String(url);
      if (u.includes("/on-demand-agents")) return new Response(JSON.stringify({ agents: [] }));
      if (u.includes("/agents")) return new Response(JSON.stringify({ agents: [{ id: "q1", name: "Quiet", trigger: { kind: "deal_gone_quiet" }, actions: [{ kind: "notify", to: "rep" }], enabled: true }], runs: [] }));
      if (u.includes("/trackers")) return new Response(JSON.stringify({ trackers: [] }));
      if (u.includes("/prospects")) return new Response(JSON.stringify({ prospects: [] }));
      return new Response(JSON.stringify({ items: [], outcomes: [], flows: [], viewerId: "me" }));
    }));
    render(<RemoteEngage />);
    fireEvent.click(await screen.findByRole("tab", { name: "Agents" }));
    expect(await screen.findByText(/When an open deal goes quiet — no call or reply within your company.s gone-quiet limit \(21 days unless changed/)).toBeTruthy();
    fireEvent.click(await screen.findByRole("button", { name: "Gone quiet" }));
    expect((screen.getByLabelText("Agent name") as HTMLInputElement).value).toBe("Gone quiet");
    expect(screen.getByRole("button", { name: "A deal goes quiet" }).getAttribute("aria-pressed")).toBe("true");
    expect(posts).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Save agent" }));
    await waitFor(() => expect(posts.at(-1)).toMatchObject({ name: "Gone quiet", trigger: { kind: "deal_gone_quiet" }, actions: [{ kind: "notify", to: "rep" }, { kind: "todo", due_days: 1 }] }));
  });
  it("on-demand agents (E9): a manager adds one; retiring asks first", async () => {
    const posts: Array<Record<string, unknown>> = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        posts.push(JSON.parse(String(init.body)));
        return new Response(JSON.stringify({ id: "n1", ok: true }));
      }
      const u = String(url);
      if (u.includes("/on-demand-agents")) return new Response(JSON.stringify({ agents: [{ id: "o1", name: "Risks raised", instruction: "List every risk the customer raised." }] }));
      if (u.includes("/agents")) return new Response(JSON.stringify({ agents: [], runs: [] }));
      if (u.includes("/trackers")) return new Response(JSON.stringify({ trackers: [] }));
      if (u.includes("/prospects")) return new Response(JSON.stringify({ prospects: [] }));
      return new Response(JSON.stringify({ items: [], outcomes: [], flows: [], viewerId: "me" }));
    }));
    render(<RemoteEngage />);
    fireEvent.click(await screen.findByRole("tab", { name: "Agents" }));
    expect(await screen.findByText("Risks raised")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("On-demand agent name"), { target: { value: "Next steps" } });
    fireEvent.change(screen.getByLabelText("Instruction"), { target: { value: "List what each side agreed to do next." } });
    fireEvent.click(screen.getByRole("button", { name: "Add on-demand agent" }));
    await waitFor(() => expect(posts.at(-1)).toEqual({ name: "Next steps", instruction: "List what each side agreed to do next." }));
    fireEvent.change(screen.getByLabelText("On-demand agent name"), { target: { value: "Draft" } });
    fireEvent.click(screen.getByRole("button", { name: "Retire…" }));
    const n = posts.length;
    fireEvent.click(screen.getByRole("button", { name: "Keep it" }));
    expect(posts.length).toBe(n);
    fireEvent.click(screen.getByRole("button", { name: "Retire…" }));
    fireEvent.click(screen.getByRole("button", { name: "Retire" }));
    await waitFor(() => expect(posts.at(-1)).toEqual({ retire: "o1" }));
    // retiring keeps the draft being typed
    await waitFor(() => expect((screen.getByLabelText("On-demand agent name") as HTMLInputElement).value).toBe("Draft"));
  });
  it("C-AI-25: an on-demand agent can carry a document — whole or not at all — and the list names what it reads", async () => {
    const posts: Array<Record<string, unknown>> = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        posts.push(JSON.parse(String(init.body)));
        return new Response(JSON.stringify({ id: "n1" }));
      }
      const u = String(url);
      if (u.includes("/on-demand-agents")) return new Response(JSON.stringify({ agents: [{ id: "o1", name: "Price check", instruction: "Check each price.", reference: { name: "Price sheet", chars: 1234 } }] }));
      if (u.includes("/agents")) return new Response(JSON.stringify({ agents: [], runs: [] }));
      if (u.includes("/trackers")) return new Response(JSON.stringify({ trackers: [] }));
      if (u.includes("/prospects")) return new Response(JSON.stringify({ prospects: [] }));
      return new Response(JSON.stringify({ items: [], outcomes: [], flows: [], viewerId: "me" }));
    }));
    render(<RemoteEngage />);
    fireEvent.click(await screen.findByRole("tab", { name: "Agents" }));
    expect(await screen.findByText("Reads: Price sheet (1,234 characters)")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("On-demand agent name"), { target: { value: "Discount check" } });
    fireEvent.change(screen.getByLabelText("Instruction"), { target: { value: "Check each discount the rep offered against the sheet." } });
    const add = screen.getByRole("button", { name: "Add on-demand agent" }) as HTMLButtonElement;
    fireEvent.change(screen.getByLabelText("Document name"), { target: { value: "Discounts" } });
    expect(add.disabled).toBe(true);
    expect(screen.getByText(/Add the document's text/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Document text"), { target: { value: "Up to 10 percent without approval; more needs the VP." } });
    expect(add.disabled).toBe(false);
    fireEvent.click(add);
    await waitFor(() => expect(posts.at(-1)).toEqual({ name: "Discount check", instruction: "Check each discount the rep offered against the sheet.", reference: { name: "Discounts", text: "Up to 10 percent without approval; more needs the VP." } }));
    await waitFor(() => expect((screen.getByLabelText("Document text") as HTMLTextAreaElement).value).toBe(""));
    // A text file fills the document and, when unnamed, its name; one over the limit is refused with its size.
    const file = (body: string, name: string) => Object.assign(new File([body], name, { type: "text/plain" }), { text: async () => body });
    fireEvent.change(screen.getByLabelText("Load a text file"), { target: { files: [file("Pack of ten seats: 900. Floor: 765.", "price-sheet.md")] } });
    await waitFor(() => expect((screen.getByLabelText("Document text") as HTMLTextAreaElement).value).toBe("Pack of ten seats: 900. Floor: 765."));
    expect((screen.getByLabelText("Document name") as HTMLInputElement).value).toBe("price-sheet");
    fireEvent.change(screen.getByLabelText("Load a text file"), { target: { files: [file("x".repeat(20_001), "big.txt")] } });
    expect(await screen.findByText(/20,001 characters; a document holds up to 20,000/)).toBeTruthy();
    expect((screen.getByLabelText("Document text") as HTMLTextAreaElement).value).toBe("Pack of ten seats: 900. Floor: 765.");
  });
  it("the Meeting prep template (E11) saves a next-call-tomorrow agent that writes the brief and tells the rep", async () => {
    const posts: Array<Record<string, unknown>> = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        posts.push(JSON.parse(String(init.body)));
        return new Response(JSON.stringify({ id: "a1" }));
      }
      const u = String(url);
      if (u.includes("/on-demand-agents")) return new Response(JSON.stringify({ agents: [] }));
      if (u.includes("/agents")) return new Response(JSON.stringify({ agents: [{ id: "p1", name: "Prep", trigger: { kind: "next_call_tomorrow" }, actions: [{ kind: "brief" }], enabled: true }], runs: [] }));
      if (u.includes("/trackers")) return new Response(JSON.stringify({ trackers: [] }));
      if (u.includes("/prospects")) return new Response(JSON.stringify({ prospects: [] }));
      return new Response(JSON.stringify({ items: [], outcomes: [], flows: [], viewerId: "me" }));
    }));
    render(<RemoteEngage />);
    fireEvent.click(await screen.findByRole("tab", { name: "Agents" }));
    expect(await screen.findByText(/The day before an open deal.s booked call, or that morning/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Meeting prep" }));
    expect(screen.getByRole("button", { name: "A deal's next call is tomorrow" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Save agent" }));
    await waitFor(() => expect(posts.at(-1)).toEqual({ name: "Meeting prep", trigger: { kind: "next_call_tomorrow" }, actions: [{ kind: "brief" }, { kind: "notify", to: "rep" }] }));
  });
  it("the Fill-the-playbook template (E12) saves a call-linked agent that reads the playbook and tells the rep", async () => {
    const posts: Array<Record<string, unknown>> = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        posts.push(JSON.parse(String(init.body)));
        return new Response(JSON.stringify({ id: "a1" }));
      }
      const u = String(url);
      if (u.includes("/on-demand-agents")) return new Response(JSON.stringify({ agents: [] }));
      if (u.includes("/agents")) return new Response(JSON.stringify({ agents: [{ id: "c1", name: "Fill", trigger: { kind: "call_linked" }, actions: [{ kind: "playbook" }] }], runs: [] }));
      if (u.includes("/trackers")) return new Response(JSON.stringify({ trackers: [] }));
      if (u.includes("/prospects")) return new Response(JSON.stringify({ prospects: [] }));
      return new Response(JSON.stringify({ items: [], outcomes: [], flows: [], viewerId: "me" }));
    }));
    render(<RemoteEngage />);
    fireEvent.click(await screen.findByRole("tab", { name: "Agents" }));
    expect(await screen.findByText(/When a call is added to a deal: read the playbook from the deal.s calls/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Fill the playbook from each call" }));
    expect(screen.getByRole("button", { name: "A call is added to a deal" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Save agent" }));
    await waitFor(() => expect(posts.at(-1)).toEqual({ name: "Fill the playbook from each call", trigger: { kind: "call_linked" }, actions: [{ kind: "playbook" }, { kind: "notify", to: "rep" }] }));
  });
});
