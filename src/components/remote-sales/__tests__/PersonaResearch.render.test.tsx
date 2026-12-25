// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within, act } from "@testing-library/react";
import { PERSONA_FREED, PERSONA_READ_FAILED, PERSONA_RUNNING, PERSONA_SOURCES, PERSONA_UNREAD, PersonaResearch } from "../PersonaResearch";

/**
 * Research before you reach out (C-ACCT-12): a free read on open and nothing paid until pressed; says it reads only the
 * company's own calls and record; cited, counted points; a lost answer holds Run research until the route's time is up
 * since the press, then frees it with one sentence; a failed read holds it behind Try again.
 */
afterEach(() => {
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
type Mode = { get?: "ok" | "fail"; post?: "ok" | "drop" | "busy" | "504" | "refused" };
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
  it("a lost answer holds Run research until the route's time is up since the press, then frees it with one sentence", async () => {
    let now = 1_000_000;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    stub({ post: "drop" });
    render(<PersonaResearch contactId="c1" name="Dana" account={null} />);
    await screen.findByText(/2 people match/);
    fireEvent.click(runButton());
    const line = await screen.findByText(PERSONA_RUNNING);
    expect(line.closest("[role=status]")).toBeTruthy();
    expect((runButton() as HTMLButtonElement).disabled).toBe(true);
    // 90 s + 15 s from the press: a check at 100 s keeps it held.
    now += 100_000;
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    expect(await screen.findByText(/Nothing new yet/)).toBeTruthy();
    expect((runButton() as HTMLButtonElement).disabled).toBe(true);
    now += 6_000;
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    const freed = await screen.findByText(PERSONA_FREED);
    expect(freed.getAttribute("role")).toBe("status");
    expect((runButton() as HTMLButtonElement).disabled).toBe(false);
    expect(screen.queryByText(PERSONA_RUNNING)).toBeNull();
    expect(screen.queryByText(/reload/i)).toBeNull();
  });
  it("the hold frees itself when the time is up, with no press", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    stub({ post: "drop" });
    render(<PersonaResearch contactId="c1" name="Dana" account={null} />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });
    fireEvent.click(runButton());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(screen.getByText(PERSONA_RUNNING)).toBeTruthy();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(90_000);
    });
    expect(screen.getByText(PERSONA_RUNNING)).toBeTruthy();
    expect((runButton() as HTMLButtonElement).disabled).toBe(true);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15_100);
    });
    expect(screen.getByText(PERSONA_FREED)).toBeTruthy();
    expect((runButton() as HTMLButtonElement).disabled).toBe(false);
  });
  it("another press's run still going (409 building) says the route's sentence and holds the button", async () => {
    stub({ post: "busy" });
    render(<PersonaResearch contactId="c1" name="Dana" account={null} />);
    await screen.findByText(/2 people match/);
    fireEvent.click(runButton());
    expect(await screen.findByText("This is still being worked on. Check again in a minute.")).toBeTruthy();
    expect((runButton() as HTMLButtonElement).disabled).toBe(true);
  });
  it("a gateway timeout says the run stopped: freed at once with the sentence", async () => {
    stub({ post: "504" });
    render(<PersonaResearch contactId="c1" name="Dana" account={null} />);
    await screen.findByText(/2 people match/);
    fireEvent.click(runButton());
    expect(await screen.findByText(PERSONA_FREED)).toBeTruthy();
    expect((runButton() as HTMLButtonElement).disabled).toBe(false);
  });
  it("a read that fails while held keeps the button behind a Try again that only reads; a second failure says so", async () => {
    const s = stub({ post: "drop" });
    render(<PersonaResearch contactId="c1" name="Dana" account={null} />);
    await screen.findByText(/2 people match/);
    s.mode.get = "fail";
    fireEvent.click(runButton());
    const line = await screen.findByText(PERSONA_UNREAD);
    const alert = line.closest("[role=alert]") as HTMLElement;
    expect(alert).toBeTruthy();
    expect((runButton() as HTMLButtonElement).disabled).toBe(true);
    const before = s.calls.filter((c) => c.method === "POST").length;
    fireEvent.click(within(alert).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/It still did not load\./)).toBeTruthy();
    expect(s.calls.filter((c) => c.method === "POST").length).toBe(before); // Try again only reads
    expect((runButton() as HTMLButtonElement).disabled).toBe(true);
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
