// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within, act } from "@testing-library/react";
import { PERSONA_FREED, PERSONA_READ_FAILED, PERSONA_SCAN_FAILED, PERSONA_SOURCES, PersonaResearch } from "../PersonaResearch";

/**
 * Research before you reach out (C-ACCT-12): a free read on open and nothing paid until pressed; says it reads only the
 * company's own calls and record; cited, counted points; a lost answer holds Run research until the route's time is up
 * since the press, saying when it comes back and offering no Check again (nothing is saved), then frees it with one
 * alert; a failed title scan still shows the record (review round 46).
 */
afterEach(() => {
  // Holds are kept in this tab's sessionStorage (review round 49): each test starts with none.
  window.sessionStorage.clear();
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
});
const INFO = {
  title: "VP of Operations",
  noTitle: false,
  rule: 'Same job title words: case, word order, punctuation and "of", "and", "the", "for" don\'t count; "Vice President" reads as "VP".',
  people: 2,
  calls: 3,
  record: { contact: "Contact: Dana; title VP of Operations; account Acme.\n\nDeals they are on that you can see (1):\n- Roof: their role Champion", contactLeftOut: false, account: "Account: Acme.\n- Roof: stage Demo", accountLeftOut: false },
};
const RESEARCH = {
  research: {
    priorities: [{ text: "People in this role asked about uptime.", cites: [{ sessionId: "s1", seq: 1, atMs: 61000 }], calls: 2, people: 2 }],
    pains: [{ text: "Reporting takes days.", cites: [{ sessionId: "s2", seq: 4, atMs: null }], calls: 1, people: 1 }],
    read: { calls: 3, people: 2 },
  },
  title: "VP of Operations",
  writtenAt: "2026-12-26T10:00:00Z",
};
type Mode = { get?: "ok" | "fail"; post?: "ok" | "drop" | "busy" | "504" | "llm502" | "refused" };
function stub(mode: Mode, info: unknown = INFO) {
  const calls: Array<{ url: string; method: string }> = [];
  const f = vi.fn(async (u: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    calls.push({ url: String(u), method });
    if (method === "GET") return mode.get === "fail" ? new Response("{}", { status: 500 }) : new Response(JSON.stringify(info));
    switch (mode.post) {
      case "drop":
        throw new TypeError("Failed to fetch");
      case "busy":
        return new Response(JSON.stringify({ error: "This is still being worked on. Check again in a minute.", building: true }), { status: 409 });
      case "504":
        return new Response("<html>timeout</html>", { status: 504 });
      case "llm502":
        return new Response(JSON.stringify({ error: "The AI took too long to respond. Please try again.", kind: "timeout" }), { status: 502 });
      case "refused":
        return new Response(JSON.stringify({ error: "There are no calls you can open with people who hold this title yet." }), { status: 409 });
      default:
        return new Response(JSON.stringify(RESEARCH));
    }
  });
  vi.stubGlobal("fetch", f);
  return { f, calls, mode };
}
const runButton = () => screen.getByRole("button", { name: /Run research|Run it again/ });

describe("PersonaResearch", () => {
  it("on open: a free read only, nothing paid; says it reads only your own calls and record; shows the match and the record", async () => {
    const { calls } = stub({});
    render(<PersonaResearch contactId="c1" name="Dana" account="Acme" />);
    expect(await screen.findByText(/2 people match; 3 calls with them you can open/)).toBeTruthy();
    expect(calls).toEqual([{ url: "/api/coach/remote/contacts/c1/research", method: "GET" }]);
    // Literal on purpose: the words promise no outside source, so the test pins the words, not the constant.
    expect(PERSONA_SOURCES).toBe("Reads only your company's own calls and record. Nothing from the web or any outside source.");
    expect(screen.getByText(/^Reads only your company's own calls and record\. Nothing from the web or any outside source\./)).toBeTruthy();
    expect(screen.getByText(/It is not a prediction about Dana/)).toBeTruthy();
    expect(screen.getByText("VP of Operations")).toBeTruthy();
    expect(screen.getByText(/Same job title words/)).toBeTruthy();
    expect(screen.getByText("What your record holds on Dana")).toBeTruthy();
    expect(screen.getByText("Roof: their role Champion")).toBeTruthy();
    expect(screen.getByText("What your record holds on Acme")).toBeTruthy();
    expect((runButton() as HTMLButtonElement).disabled).toBe(false);
  });
  it("a press shows cited points with the calls and people each was drawn from, and the totals", async () => {
    const { calls } = stub({});
    render(<PersonaResearch contactId="c1" name="Dana" account={null} />);
    await screen.findByText(/2 people match/);
    fireEvent.click(runButton());
    expect(await screen.findByText("People in this role asked about uptime.")).toBeTruthy();
    expect(calls.filter((c) => c.method === "POST")).toEqual([{ url: "/api/coach/remote/contacts/c1/research", method: "POST" }]);
    expect(screen.getByText("(2 calls, 2 people)")).toBeTruthy();
    expect(screen.getByText("(1 call, 1 person)")).toBeTruthy();
    expect(screen.getByText(/Drawn from 3 calls with 2 people titled like Dana, on your own calls/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "[1:01]" }).getAttribute("href")).toBe("/dashboard/remote-sales/calls/s1?t=61");
    expect(screen.getByRole("link", { name: "[line 4]" })).toBeTruthy();
    expect(screen.getByText(/not saved — it.s gone when you leave this page/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Run it again" })).toBeTruthy();
  });
  const HELD = /^The research has not come back and is not saved, so Run research stays off in case it is still running, and comes back (by .+|in about a minute)\.$/;
  it("a lost answer holds Run research with a status line saying when it comes back, and no Check again (review round 46)", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    const s = stub({ post: "drop" });
    render(<PersonaResearch contactId="c1" name="Dana" account={null} />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });
    fireEvent.click(runButton());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });
    const line = screen.getByText(HELD);
    expect(line.getAttribute("role")).toBe("status");
    expect(line.textContent).toMatch(/comes back by /);
    expect(screen.queryByRole("button", { name: "Check again" })).toBeNull();
    expect((runButton() as HTMLButtonElement).disabled).toBe(true);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(90_000);
    });
    expect((runButton() as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByText(PERSONA_FREED)).toBeNull();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15_500);
    });
    const freed = screen.getByText(PERSONA_FREED);
    expect(freed.getAttribute("role")).toBe("alert");
    expect((runButton() as HTMLButtonElement).disabled).toBe(false);
    expect(screen.queryByText(HELD)).toBeNull();
    expect(s.calls.filter((c) => c.method === "POST")).toHaveLength(1);
  });
  it("another press's run still going (409 building) holds the button with the busy line and no Check again", async () => {
    stub({ post: "busy" });
    render(<PersonaResearch contactId="c1" name="Dana" account={null} />);
    await screen.findByText(/2 people match/);
    fireEvent.click(runButton());
    const line = await screen.findByText(/^The research is already running and is not saved, so Run research stays off until that run has had time to finish, and comes back /);
    expect(line.getAttribute("role")).toBe("status");
    expect(screen.queryByRole("button", { name: "Check again" })).toBeNull();
    expect((runButton() as HTMLButtonElement).disabled).toBe(true);
  });
  // Review round 47: a 504 is the platform stopping the function before the claim's release, so the claim stays until its
  // stale window ((90 + 60) s from the press). Freed at once, the next press got "already running", which was false.
  it("a gateway timeout says the run stopped and holds the button until the server lets go of that run", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    const s = stub({ post: "504" });
    render(<PersonaResearch contactId="c1" name="Dana" account={null} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    fireEvent.click(runButton());
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    const line = screen.getByText(/^The research stopped before it finished and is not saved, so Run research stays off until the server has let go of that run, and comes back by /);
    expect(line.getAttribute("role")).toBe("status");
    expect((runButton() as HTMLButtonElement).disabled).toBe(true);
    await act(async () => { await vi.advanceTimersByTimeAsync(110_000); });
    expect((runButton() as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByText(PERSONA_FREED)).toBeNull();
    await act(async () => { await vi.advanceTimersByTimeAsync(56_000); });
    expect(screen.getByText(PERSONA_FREED).getAttribute("role")).toBe("alert");
    expect((runButton() as HTMLButtonElement).disabled).toBe(false);
    expect(s.calls.filter((c) => c.method === "POST")).toHaveLength(1);
  });
  // Review round 47: a model call that threw now answers a sentence (502), which is a refusal: said, and freed.
  it("a run that failed with a sentence says it as an alert, and the button is free again", async () => {
    stub({ post: "llm502" });
    render(<PersonaResearch contactId="c1" name="Dana" account={null} />);
    await screen.findByText(/2 people match/);
    fireEvent.click(runButton());
    const said = await screen.findByText("The AI took too long to respond. Please try again.");
    expect(said.closest("[role=alert]")).toBeTruthy();
    expect((runButton() as HTMLButtonElement).disabled).toBe(false);
  });
  it("a title scan that failed still shows the record; the scan says so on its own line and Try again reads it (review round 46)", async () => {
    const s = stub({}, { ...INFO, scanFailed: true, people: null, calls: null });
    render(<PersonaResearch contactId="c1" name="Dana" account="Acme" />);
    const line = await screen.findByText(PERSONA_SCAN_FAILED);
    expect(line.closest("[role=alert]")).toBeTruthy();
    expect(screen.getByText("What your record holds on Dana")).toBeTruthy();
    expect(screen.getByText("Roof: their role Champion")).toBeTruthy();
    expect(screen.getByText("What your record holds on Acme")).toBeTruthy();
    expect(screen.queryByText(/people match/)).toBeNull();
    expect((runButton() as HTMLButtonElement).disabled).toBe(true);
    s.f.mockImplementation(async () => new Response(JSON.stringify(INFO)));
    fireEvent.click(within(line.closest("[role=alert]") as HTMLElement).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/2 people match/)).toBeTruthy();
    expect(screen.queryByText(PERSONA_SCAN_FAILED)).toBeNull();
    await waitFor(() => expect((runButton() as HTMLButtonElement).disabled).toBe(false));
  });
  it("a failed first read says so and holds the button; Try again reads it", async () => {
    const s = stub({ get: "fail" });
    render(<PersonaResearch contactId="c1" name="Dana" account={null} />);
    const line = await screen.findByText(PERSONA_READ_FAILED);
    expect(line.closest("[role=alert]")).toBeTruthy();
    expect((runButton() as HTMLButtonElement).disabled).toBe(true);
    s.mode.get = "ok";
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/2 people match/)).toBeTruthy();
    await waitFor(() => expect((runButton() as HTMLButtonElement).disabled).toBe(false));
  });
  it("a refusal says the route's sentence as an alert, and the button is free again", async () => {
    stub({ post: "refused" });
    render(<PersonaResearch contactId="c1" name="Dana" account={null} />);
    await screen.findByText(/2 people match/);
    fireEvent.click(runButton());
    const msg = await screen.findByText(/no calls you can open with people who hold this title/);
    expect(msg.getAttribute("role")).toBe("alert");
    expect((runButton() as HTMLButtonElement).disabled).toBe(false);
  });
  it("no title, or no calls with matched people, keeps the button off and says why; a record not open is left out and said", async () => {
    stub({}, { ...INFO, noTitle: true, people: 0, calls: 0, record: { contact: null, contactLeftOut: true, account: null, accountLeftOut: false } });
    render(<PersonaResearch contactId="c1" name="Dana" account="Acme" />);
    expect(await screen.findByText(/Add Dana.s job title above/)).toBeTruthy();
    expect((runButton() as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/Dana.s record isn.t open to you, so it is left out/)).toBeTruthy();
    expect(screen.queryByText("What your record holds on Acme")).toBeNull();
    cleanup();
    stub({}, { ...INFO, calls: 0 });
    render(<PersonaResearch contactId="c1" name="Dana" account={null} />);
    expect(await screen.findByText(/no calls with them you can open yet/)).toBeTruthy();
    expect((runButton() as HTMLButtonElement).disabled).toBe(true);
  });
});
