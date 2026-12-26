// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { AskCalls } from "../AskCalls";

/** Ask about a deal or account (revenue Phase 5): at most the 10 newest calls, once each; a starter asks at once; a failure says so. */
afterEach(() => {
  // Holds are kept in this tab's sessionStorage (review round 49): each test starts with none.
  window.sessionStorage.clear();
  cleanup();
  vi.unstubAllGlobals();
});
const calls = Array.from({ length: 12 }, (_, i) => ({ sessionId: `s${i}`, label: `Call ${i}` }));

describe("AskCalls", () => {
  it("asks the 10 newest calls (each once) and says so", async () => {
    const bodies: Array<{ sessionIds: string[]; question: string }> = [];
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => (bodies.push(JSON.parse(String(init!.body))), new Response(JSON.stringify({ answer: "They want March.", citations: [] })))));
    render(<AskCalls title="Ask about this deal" calls={[...calls, calls[0]!]} starters={["What's blocking this deal?"]} />);
    expect(screen.getByText(/the 10 most recent of 12 calls/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "What's blocking this deal?" }));
    expect(await screen.findByText(/They want March/)).toBeTruthy();
    expect(bodies[0]!.sessionIds).toEqual(calls.slice(0, 10).map((c) => c.sessionId));
    expect(bodies[0]!.question).toBe("What's blocking this deal?");
  });
  it("a failed answer is said, not shown as an answer; no calls shows nothing", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "The coach couldn't answer." }), { status: 502 })));
    render(<AskCalls title="Ask" calls={calls.slice(0, 2)} />);
    fireEvent.change(screen.getByPlaceholderText(/budget/), { target: { value: "Who decides?" } });
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/couldn't answer/));
    cleanup();
    const { container } = render(<AskCalls title="Ask" calls={[]} />);
    expect(container.textContent).toBe("");
  });
  it("on-demand agents (E9): a button runs the saved agent by id over the same calls; the answer says it wasn't saved", async () => {
    const posts: Array<{ url: string; body: Record<string, unknown> }> = [];
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
      if (!init?.method) return new Response(JSON.stringify({ agents: [{ id: "a1", name: "Risks raised", instruction: "List every risk." }] }));
      posts.push({ url: String(u), body: JSON.parse(String(init.body)) });
      return new Response(JSON.stringify({ answer: "Price [1].", citations: [] }));
    }));
    render(<AskCalls title="Ask about this deal" calls={calls.slice(0, 3)} onDemand />);
    fireEvent.click(await screen.findByRole("button", { name: "Risks raised" }));
    expect(await screen.findByText(/Risks raised · not saved/)).toBeTruthy();
    expect(posts).toEqual([{ url: "/api/coach/remote/on-demand-agents", body: { run: "a1", sessionIds: ["s0", "s1", "s2"] } }]);
  });
  it("without onDemand, no agents are fetched; a failed list says so and the box still works", async () => {
    const urls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (u: string) => (urls.push(String(u)), new Response("{}", { status: 500 }))));
    render(<AskCalls title="Ask" calls={calls.slice(0, 1)} />);
    expect(urls).toEqual([]);
    cleanup();
    render(<AskCalls title="Ask" calls={calls.slice(0, 1)} onDemand />);
    await waitFor(() => expect(urls).toEqual(["/api/coach/remote/on-demand-agents"]));
    expect(screen.queryByRole("group", { name: "On-demand agents" })).toBeNull();
    expect(await screen.findByText("Couldn't load your team's agents.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Ask" })).toBeTruthy();
    // Try again reads the list again (2026-12-24 sweep: the line said only to refresh the page).
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(urls).toEqual(["/api/coach/remote/on-demand-agents", "/api/coach/remote/on-demand-agents"]));
  });
  it("past 10 calls, deep asks up to 50 of them in one question (E18); off by default", async () => {
    const many = Array.from({ length: 23 }, (_, i) => ({ sessionId: `m${i}`, label: `Call ${i}` }));
    const bodies: Array<Record<string, unknown>> = [];
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => (bodies.push(JSON.parse(String(init!.body))), new Response(JSON.stringify({ answer: "Deep answer.", citations: [] })))));
    render(<AskCalls title="Ask about this account" calls={many} starters={["Who decides?"]} />);
    fireEvent.click(screen.getByRole("button", { name: "Who decides?" }));
    await waitFor(() => expect(bodies[0]).toEqual({ question: "Who decides?", sessionIds: many.slice(0, 10).map((c) => c.sessionId) }));
    fireEvent.click(screen.getByLabelText(/Ask all 23 calls \(deep/));
    fireEvent.click(screen.getByRole("button", { name: "Who decides?" }));
    await waitFor(() => expect(bodies[1]).toEqual({ question: "Who decides?", sessionIds: many.map((c) => c.sessionId), deep: true }));
    expect(screen.getByText(/deep: 23 of 23 calls, read 10 at a time/)).toBeTruthy();
  });
});

describe("AskCalls — deep citations (Phase 22a)", () => {
  it("a deep answer citing a call past the newest 10 names that call, not just 'call'", async () => {
    const many = Array.from({ length: 23 }, (_, i) => ({ sessionId: `m${i}`, label: `Call ${i}` }));
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ answer: "The buyer is the CFO [1].", citations: [{ ref: 1, sessionId: "m17", seq: 3, atMs: 5000 }] }))));
    render(<AskCalls title="Ask about this account" calls={many} starters={["Who decides?"]} />);
    fireEvent.click(screen.getByLabelText(/Ask all 23 calls \(deep/));
    fireEvent.click(screen.getByRole("button", { name: "Who decides?" }));
    expect((await screen.findByRole("link", { name: /Call 17/ })).getAttribute("href")).toMatch(/m17/);
  });
});

describe("AskCalls — save as document (Phase 22b)", () => {
  it("an answer can be saved with its question as the title, the calls asked and the coach's own words", async () => {
    const posts: Array<{ url: string; body: Record<string, unknown> }> = [];
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
      posts.push({ url: String(u), body: JSON.parse(String(init!.body)) });
      if (String(u) === "/api/coach/remote/documents") return new Response(JSON.stringify({ id: "d1" }), { status: 201 });
      return new Response(JSON.stringify({ answer: "They want March [1].", citations: [{ ref: 1, sessionId: "s0", seq: 2, atMs: 1000 }] }));
    }));
    render(<AskCalls title="Ask about this deal" calls={calls.slice(0, 3)} starters={["When do they decide?"]} />);
    fireEvent.click(screen.getByRole("button", { name: "When do they decide?" }));
    fireEvent.click(await screen.findByRole("button", { name: "Save as document" }));
    expect(await screen.findByText(/Saved\./)).toBeTruthy();
    expect(posts[1]).toEqual({ url: "/api/coach/remote/documents", body: { title: "When do they decide?", sessionIds: ["s0", "s1", "s2"], content: "They want March [1].", citations: [{ ref: 1, sessionId: "s0", seq: 2, atMs: 1000 }] } });
  });
  it("'the coach isn't answering' and an agent run offer no save", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ answer: null, suppressed: true }))));
    render(<AskCalls title="Ask" calls={calls.slice(0, 2)} starters={["Who decides?"]} />);
    fireEvent.click(screen.getByRole("button", { name: "Who decides?" }));
    expect(await screen.findByText(/isn't answering/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Save as document" })).toBeNull();
  });
  it("R25a: a deal's box sends the deal and says so; a record the person can't open is said under the answer", async () => {
    const bodies: Array<Record<string, unknown>> = [];
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => (bodies.push(JSON.parse(String(init!.body))), new Response(JSON.stringify({ answer: "Close moved.", citations: [], recordIncluded: false })))));
    render(<AskCalls title="Ask about this deal" calls={calls.slice(0, 2)} dealId="d1" />);
    expect(screen.getByText(/and the deal's record/)).toBeTruthy();
    fireEvent.change(screen.getByPlaceholderText(/budget/), { target: { value: "Why did it slip?" } });
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    expect(await screen.findByText(/From the calls only: this deal.s record isn.t open to you/)).toBeTruthy();
    expect(bodies[0]).toMatchObject({ prospectId: "d1", sessionIds: ["s0", "s1"] });
  });
  it("R25a: included record shows no notice; an account box (no deal) sends no deal", async () => {
    const bodies: Array<Record<string, unknown>> = [];
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => (bodies.push(JSON.parse(String(init!.body))), new Response(JSON.stringify({ answer: "Close moved.", citations: [], recordIncluded: true })))));
    render(<AskCalls title="Ask" calls={calls.slice(0, 2)} dealId="d1" />);
    fireEvent.change(screen.getByPlaceholderText(/budget/), { target: { value: "Why did it slip?" } });
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    expect(await screen.findByText(/Close moved/)).toBeTruthy();
    expect(screen.queryByText(/From the calls only/)).toBeNull();
    cleanup();
    render(<AskCalls title="Ask" calls={calls.slice(0, 2)} />);
    expect(screen.queryByText(/deal's record/)).toBeNull();
    fireEvent.change(screen.getByPlaceholderText(/budget/), { target: { value: "Why did it slip?" } });
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    await waitFor(() => expect(bodies.length).toBe(2));
    expect(bodies[1]!.prospectId).toBeUndefined();
  });
  it("R25b: an account's box sends the account and says so; left out is said as the account's", async () => {
    const bodies: Array<Record<string, unknown>> = [];
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => (bodies.push(JSON.parse(String(init!.body))), new Response(JSON.stringify({ answer: "Uptime.", citations: [], recordIncluded: false })))));
    render(<AskCalls title="Ask about this account" calls={calls.slice(0, 2)} accountId="a1" />);
    expect(screen.getByText(/and the account's record/)).toBeTruthy();
    fireEvent.change(screen.getByPlaceholderText(/budget/), { target: { value: "What matters to them?" } });
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    expect(await screen.findByText(/this account.s record isn.t open to you/)).toBeTruthy();
    expect(bodies[0]).toMatchObject({ accountId: "a1" });
    expect(bodies[0]!.prospectId).toBeUndefined();
  });
  it("C-AI-40: dated calls get a Calls from window that narrows what is asked; an empty window says so and asks nothing", async () => {
    const day = 86_400_000;
    const dated = [
      { sessionId: "new", label: "Recent", at: new Date(Date.now() - 5 * day).toISOString() },
      { sessionId: "old", label: "Old", at: new Date(Date.now() - 200 * day).toISOString() },
      { sessionId: "none", label: "Undated", at: null },
    ];
    const bodies: Array<{ sessionIds: string[] }> = [];
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => (bodies.push(JSON.parse(String(init!.body))), new Response(JSON.stringify({ answer: "Fine.", citations: [] })))));
    render(<AskCalls title="Ask" calls={dated} starters={["Go?"]} />);
    expect(screen.getByText(/\(3 calls\)/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/Calls from/), { target: { value: "30" } });
    expect(screen.getByText(/\(1 call\)/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Go?" }));
    await screen.findByText(/Fine\./);
    expect(bodies[0]!.sessionIds).toEqual(["new"]);
    cleanup();
    render(<AskCalls title="Ask" calls={[dated[1]!]} starters={["Go?"]} />);
    fireEvent.change(screen.getByLabelText(/Calls from/), { target: { value: "30" } });
    expect(screen.getByText(/No calls in that time/)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Go?" }) as HTMLButtonElement).disabled).toBe(true);
  });
  it("C-AI-40: undated calls get no window choice", () => {
    render(<AskCalls title="Ask" calls={calls.slice(0, 2)} />);
    expect(screen.queryByLabelText(/Calls from/)).toBeNull();
  });
  it("C-AI-61: an answer can be copied with its cited calls as labels and times", async () => {
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ answer: "Budget is March [1].", citations: [{ ref: 1, sessionId: "s0", seq: 3, atMs: 65000 }] }))));
    render(<AskCalls title="Ask" calls={calls.slice(0, 2)} starters={["Go?"]} />);
    fireEvent.click(screen.getByRole("button", { name: "Go?" }));
    fireEvent.click(await screen.findByRole("button", { name: "Copy answer" }));
    expect(writeText).toHaveBeenCalledWith("Budget is March (Call 0, 1:05).");
  });
  it("C-AI-29: added notes go with the question and are said; removed notes send none", async () => {
    const bodies: Array<{ notes?: string }> = [];
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => (bodies.push(JSON.parse(String(init!.body))), new Response(JSON.stringify({ answer: "40k.", citations: [] })))));
    render(<AskCalls title="Ask" calls={calls.slice(0, 2)} starters={["Budget?"]} />);
    expect(screen.queryByLabelText("Your notes for this question")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Add notes" }));
    fireEvent.change(screen.getByLabelText("Your notes for this question"), { target: { value: "  CFO email: 40k.  " } });
    expect(screen.getByText(/and your notes/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Budget?" }));
    await screen.findByText(/40k\./);
    expect(bodies[0]!.notes).toBe("CFO email: 40k.");
    fireEvent.click(screen.getByRole("button", { name: "Remove notes" }));
    expect(screen.queryByText(/and your notes/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Budget?" }));
    await waitFor(() => expect(bodies.length).toBe(2));
    expect(bodies[1]!.notes).toBeUndefined();
  });
  it("C-AI-29: a text file is read into the notes; a longer one is cut and said", async () => {
    render(<AskCalls title="Ask" calls={calls.slice(0, 2)} />);
    fireEvent.click(screen.getByRole("button", { name: "Add notes" }));
    const input = screen.getByLabelText("Load a text file") as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File(["Agenda: pricing."], "agenda.txt", { type: "text/plain" })] } });
    expect(await screen.findByText("Read agenda.txt.")).toBeTruthy();
    expect((screen.getByLabelText("Your notes for this question") as HTMLTextAreaElement).value).toBe("Agenda: pricing.");
    fireEvent.change(input, { target: { files: [new File(["y".repeat(9000)], "long.txt", { type: "text/plain" })] } });
    expect(await screen.findByText(/long.txt: only the first 8000 characters were kept/)).toBeTruthy();
    expect((screen.getByLabelText("Your notes for this question") as HTMLTextAreaElement).value.length).toBe(8000);
  });
  it("C-AI-15: the prompt library fills the box with a sales-content prompt and sends nothing", async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ answer: "x", citations: [] })));
    vi.stubGlobal("fetch", f);
    render(<AskCalls title="Ask about these calls" calls={calls.slice(0, 3)} />);
    fireEvent.click(screen.getByRole("button", { name: /Prompt library/ }));
    fireEvent.click(screen.getByRole("button", { name: /Objection-handling guide/ }));
    expect((screen.getByPlaceholderText(/budget/) as HTMLInputElement).value).toMatch(/^From these calls, write an objection-handling guide/);
    expect(f).not.toHaveBeenCalled();
  });
});
