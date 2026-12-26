// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, within, waitFor, act } from "@testing-library/react";
import { SessionCoachTools } from "../SessionCoachTools";
import { CALL_QUICK_START, promptGroups } from "@/lib/coach/remote/promptLibrary";

/**
 * Review round 41. A paid run whose answer was lost (the connection dropped, or a 502/503 with no sentence) is usually
 * still running on the server: the dissect, summarize and ask-coach routes stop only at their maxDuration (60 s). A read
 * straight away that shows nothing new used to say "no new … was saved" and free the paid button, so pressing paid
 * twice. It now says the run may still be going and holds the button behind a read-only Check again until a read shows
 * the new copy, or shows nothing once the route's time is up. A 504 is read at once. The stored copy comes back from
 * jsonb with its keys reordered, which must not make an old copy look new. Ask coach keeps each lost question's hold,
 * finds a saved answer by its question-and-answer pair rather than by counting turns, and its chips never wipe typing.
 */
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-25T10:00:00Z"));
});
afterEach(() => {
  // Holds are kept in this tab's sessionStorage (review round 49): each test starts with none.
  window.sessionStorage.clear();
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
const ok = (body: unknown) => new Response(JSON.stringify(body));
const gateway = () => new Response("<html>504 Gateway Timeout</html>", { status: 504 });
// A 2xx whose body was cut off: the function answered and released its claim, so a read is trusted at once. Tests that used
// a 504 for "it stopped" use this since review round 48, which holds a 504 until its run claim goes stale.
const cutOff = () => new Response("", { status: 200 });
const badGateway = () => new Response("<html>502 Bad Gateway</html>", { status: 502 });
const bad = () => new Response("{}", { status: 503 });
const pastRouteTime = () => vi.setSystemTime(Date.now() + 80_000);
// After pastRouteTime: past SESSION_RUN_HOLDER_MAX_S (300 s) plus the margin from the press (review round 46).
const pastHolderTime = () => vi.setSystemTime(Date.now() + 240_000);
const posts = (f: ReturnType<typeof vi.fn>, part: string) =>
  f.mock.calls.filter((c) => String(c[0]).includes(part) && (c[1] as RequestInit | undefined)?.method === "POST").length;
const statusLine = async (re: RegExp) => (await screen.findByText(re)).closest('[role="status"]') as HTMLElement;
const alertLine = async (re: RegExp) => (await screen.findByText(re)).closest('[role="alert"]') as HTMLElement;
const runButton = () => {
  const all = screen.getAllByRole("button", { name: /^(Dissect|Re-run)$/ });
  return all[all.length - 1] as HTMLButtonElement;
};

describe("Dissect: a lost run that may still be going", () => {
  it("too soon: held behind Check again; a later read shows the stored dissect, with one run", async () => {
    let stored: unknown = null;
    const f = vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).includes("/dissect") && init?.method === "POST") throw new TypeError("Failed to fetch");
      if (String(url).includes("/dissect")) return ok({ dissect: stored });
      return ok({ available: true, chats: [] });
    });
    vi.stubGlobal("fetch", f);
    render(<SessionCoachTools sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Dissect" }));
    await screen.findByText(/Run a dissect once the conversation/);
    fireEvent.click(runButton());
    const line = await statusLine(/the dissect may still be running\. Use Check again/);
    expect(screen.queryByText(/no new dissect was saved/)).toBeNull();
    expect(runButton().disabled).toBe(true);
    fireEvent.click(within(line).getByRole("button", { name: "Check again" }));
    await within(line).findByText(/Nothing new yet\./);
    expect(runButton().disabled).toBe(true);
    stored = { hasSignal: true, strengths: [], growthAreas: [], standoutStrategy: null, overall: "Landed later." };
    fireEvent.click(within(line).getByRole("button", { name: "Check again" }));
    expect(await screen.findByText(/Landed later\./)).toBeTruthy();
    expect(screen.queryByText(/may still be running/)).toBeNull();
    expect(posts(f, "/dissect")).toBe(1);
  });

  it("once the route's time is up, a read that shows nothing says nothing was saved and frees the button", async () => {
    const f = vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).includes("/dissect") && init?.method === "POST") return badGateway();
      if (String(url).includes("/dissect")) return ok({ dissect: null });
      return ok({ available: true, chats: [] });
    });
    vi.stubGlobal("fetch", f);
    render(<SessionCoachTools sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Dissect" }));
    await screen.findByText(/Run a dissect once the conversation/);
    fireEvent.click(runButton());
    const line = await statusLine(/the dissect may still be running/);
    pastRouteTime();
    fireEvent.click(within(line).getByRole("button", { name: "Check again" }));
    expect(await screen.findByText(/no new dissect was saved\. Run it again/)).toBeTruthy();
    await waitFor(() => expect(runButton().disabled).toBe(false));
  });

  it("a re-run whose answer was lost: the stored copy with its keys reordered is not taken as new", async () => {
    const shown = {
      hasSignal: true,
      strengths: [{ point: "You named the street.", example: "On Maple.", why: "It placed you." }],
      growthAreas: [{ opportunity: "Ask sooner.", nextStep: "Lead with it.", why: "Time." }],
      standoutStrategy: { name: "Local proof", example: "Your neighbour.", why: "Trust." },
      overall: "A good door.",
    };
    // As jsonb gives it back: keys in another order at every depth.
    const storedBack = {
      overall: "A good door.",
      standoutStrategy: { why: "Trust.", name: "Local proof", example: "Your neighbour." },
      growthAreas: [{ why: "Time.", nextStep: "Lead with it.", opportunity: "Ask sooner." }],
      strengths: [{ why: "It placed you.", example: "On Maple.", point: "You named the street." }],
      hasSignal: true,
    };
    let postN = 0;
    const f = vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).includes("/dissect") && init?.method === "POST") {
        postN += 1;
        return postN === 1 ? ok({ dissect: shown }) : cutOff();
      }
      if (String(url).includes("/dissect")) return ok({ dissect: postN === 0 ? null : storedBack });
      return ok({ available: true, chats: [] });
    });
    vi.stubGlobal("fetch", f);
    render(<SessionCoachTools sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Dissect" }));
    await screen.findByText(/Run a dissect once the conversation/);
    fireEvent.click(runButton());
    await screen.findByText(/A good door\./);
    fireEvent.click(screen.getByRole("button", { name: "Re-run" }));
    expect(await screen.findByText(/no new dissect was saved/)).toBeTruthy();
  });

  it("a 2xx whose body was cut off is read back at once (the run finished), with no error thrown and no second run", async () => {
    let stored: unknown = null;
    const f = vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).includes("/dissect") && init?.method === "POST") {
        stored = { hasSignal: true, strengths: [], growthAreas: [], standoutStrategy: null, overall: "Cut off but stored." };
        return new Response('{"dissect":{"hasSig', { status: 200 });
      }
      if (String(url).includes("/dissect")) return ok({ dissect: stored });
      return ok({ available: true, chats: [] });
    });
    vi.stubGlobal("fetch", f);
    render(<SessionCoachTools sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Dissect" }));
    await screen.findByText(/Run a dissect once the conversation/);
    fireEvent.click(runButton());
    expect(await screen.findByText(/Cut off but stored\./)).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(posts(f, "/dissect")).toBe(1);
  });

  it("a 2xx cut off with nothing stored says nothing new was saved at once, not that it may still be running", async () => {
    const f = vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).includes("/dissect") && init?.method === "POST") return new Response("{}", { status: 200 });
      if (String(url).includes("/dissect")) return ok({ dissect: null });
      return ok({ available: true, chats: [] });
    });
    vi.stubGlobal("fetch", f);
    render(<SessionCoachTools sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Dissect" }));
    await screen.findByText(/Run a dissect once the conversation/);
    fireEvent.click(runButton());
    expect(await screen.findByText(/no new dissect was saved/)).toBeTruthy();
    expect(screen.queryByText(/may still be running/)).toBeNull();
  });
});

describe("Summarize: a lost run that may still be going", () => {
  it("too soon: Re-summarize is held behind Check again; after the route's time a read showing nothing frees it", async () => {
    const first = { summary: "The first summary.", moments: [{ t: 1, label: "Open", kind: "x" }], pivot: { at: 2, why: "Price" }, intel: null };
    // The same summary as jsonb gives it back.
    const back = { intel: null, pivot: { why: "Price", at: 2 }, moments: [{ kind: "x", label: "Open", t: 1 }], summary: "The first summary." };
    let postN = 0;
    const f = vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).includes("/summarize") && init?.method === "POST") {
        postN += 1;
        if (postN === 1) return ok(first);
        throw new TypeError("Failed to fetch");
      }
      if (String(url).includes("/summarize")) return ok(postN === 0 ? { summary: null, moments: [], pivot: null, intel: null } : back);
      return ok({});
    });
    vi.stubGlobal("fetch", f);
    render(<SessionCoachTools sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Summarize" }));
    await screen.findByText(/The first summary\./);
    fireEvent.click(screen.getByRole("button", { name: "Re-summarize" }));
    const line = await statusLine(/the summary may still be being written\. Use Check again/);
    expect((screen.getByRole("button", { name: "Re-summarize" }) as HTMLButtonElement).disabled).toBe(true);
    pastRouteTime();
    fireEvent.click(within(line).getByRole("button", { name: "Check again" }));
    expect(await screen.findByText(/no new summary was saved/)).toBeTruthy();
    await waitFor(() => expect((screen.getByRole("button", { name: "Re-summarize" }) as HTMLButtonElement).disabled).toBe(false));
    expect(posts(f, "/summarize")).toBe(2);
  });
});

/**
 * Review round 43: a run already going for this call answers 409 with building:true. Pressing the paid button again
 * from there paid twice once that run had stored its result. The route's sentence now shows with a read-only Check
 * again; the paid button stays held until a read shows the new copy, or shows nothing once the route's time is up. A run
 * that could not start (503 with its sentence) paid for nothing and is said as an alert.
 */
describe("Dissect and Summarize: a run already going", () => {
  const BUSY = "This is still being worked on. Check again in a minute.";
  it("dissect: the sentence, a Check again that only reads, and the stored dissect once it lands", async () => {
    let stored: unknown = null;
    const f = vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).includes("/dissect") && init?.method === "POST") return new Response(JSON.stringify({ error: BUSY, building: true }), { status: 409 });
      if (String(url).includes("/dissect")) return ok({ dissect: stored });
      return ok({ available: true, chats: [] });
    });
    vi.stubGlobal("fetch", f);
    render(<SessionCoachTools sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Dissect" }));
    await screen.findByText(/Run a dissect once the conversation/);
    fireEvent.click(runButton());
    const line = await statusLine(new RegExp(BUSY.replace(/\./g, "\\.")));
    expect(screen.queryByText(/may still be running|may have been saved|The dissect couldn't be run/)).toBeNull();
    expect(runButton().disabled).toBe(true);
    fireEvent.click(within(line).getByRole("button", { name: "Check again" }));
    await within(line).findByText(/Nothing new yet\./);
    expect(runButton().disabled).toBe(true);
    stored = { hasSignal: true, strengths: [], growthAreas: [], standoutStrategy: null, overall: "Stored by the other run." };
    fireEvent.click(within(line).getByRole("button", { name: "Check again" }));
    expect(await screen.findByText(/Stored by the other run\./)).toBeTruthy();
    expect(screen.queryByText(BUSY)).toBeNull();
    expect(runButton().disabled).toBe(false);
    expect(posts(f, "/dissect")).toBe(1);
  });

  // Review round 46: the run holding the claim may be the server's own post-call run (SESSION_RUN_HOLDER_MAX_S, 300 s),
  // so a busy hold lasts that window plus the margin from the press, not the pressed route's minute.
  it("dissect: past the route's minute a busy hold still holds; once the holder's window is up and nothing new was saved, the button comes back with its own line", async () => {
    const f = vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).includes("/dissect") && init?.method === "POST") return new Response(JSON.stringify({ error: BUSY, building: true }), { status: 409 });
      if (String(url).includes("/dissect")) return ok({ dissect: null });
      return ok({ available: true, chats: [] });
    });
    vi.stubGlobal("fetch", f);
    render(<SessionCoachTools sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Dissect" }));
    await screen.findByText(/Run a dissect once the conversation/);
    fireEvent.click(runButton());
    const line = await statusLine(new RegExp(BUSY.replace(/\./g, "\\.")));
    pastRouteTime();
    fireEvent.click(within(line).getByRole("button", { name: "Check again" }));
    await within(line).findByText(/Nothing new yet\./);
    expect(runButton().disabled).toBe(true);
    pastHolderTime();
    fireEvent.click(within(line).getByRole("button", { name: "Check again" }));
    expect(await alertLine(/^Nothing new has been saved yet\. You can run it again; if the earlier run is still going, you will be told, and nothing is run twice\.$/)).toBeTruthy();
    expect(runButton().disabled).toBe(false);
    expect(posts(f, "/dissect")).toBe(1);
  });

  it("dissect: a check that cannot read holds the button behind its own Try again", async () => {
    let fail = false;
    const f = vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).includes("/dissect") && init?.method === "POST") return new Response(JSON.stringify({ error: BUSY, building: true }), { status: 409 });
      if (String(url).includes("/dissect")) return fail ? bad() : ok({ dissect: null });
      return ok({ available: true, chats: [] });
    });
    vi.stubGlobal("fetch", f);
    render(<SessionCoachTools sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Dissect" }));
    await screen.findByText(/Run a dissect once the conversation/);
    fireEvent.click(runButton());
    const line = await statusLine(new RegExp(BUSY.replace(/\./g, "\\.")));
    fail = true;
    fireEvent.click(within(line).getByRole("button", { name: "Check again" }));
    expect(await alertLine(/Couldn't check whether the run already going has saved anything/)).toBeTruthy();
    expect(runButton().disabled).toBe(true);
    expect(posts(f, "/dissect")).toBe(1);
  });

  it("summarize: opening it while a run is going shows the sentence and Check again, and never posts again", async () => {
    let stored: Record<string, unknown> = { summary: null, moments: [], pivot: null, intel: null };
    const f = vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).includes("/summarize") && init?.method === "POST") return new Response(JSON.stringify({ error: BUSY, building: true }), { status: 409 });
      if (String(url).includes("/summarize")) return ok(stored);
      return ok({});
    });
    vi.stubGlobal("fetch", f);
    render(<SessionCoachTools sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Summarize" }));
    const line = await statusLine(new RegExp(BUSY.replace(/\./g, "\\.")));
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    stored = { summary: "The other run's summary.", moments: [], pivot: null, intel: null };
    fireEvent.click(within(line).getByRole("button", { name: "Check again" }));
    expect(await screen.findByText(/The other run's summary\./)).toBeTruthy();
    expect(screen.queryByText(BUSY)).toBeNull();
    expect(posts(f, "/summarize")).toBe(1);
  });

  // Review round 45 (mutation survivors): the summary's settled busy lines are the busy line's own words.
  it("summarize: a run already going, checked after the holder's window with nothing new, says so in the busy line's words", async () => {
    const f = vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).includes("/summarize") && init?.method === "POST") return new Response(JSON.stringify({ error: BUSY, building: true }), { status: 409 });
      if (String(url).includes("/summarize")) return ok({ summary: null, moments: [], pivot: null, intel: null });
      return ok({});
    });
    vi.stubGlobal("fetch", f);
    render(<SessionCoachTools sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Summarize" }));
    const line = await statusLine(new RegExp(BUSY.replace(/\./g, "\\.")));
    pastRouteTime();
    fireEvent.click(within(line).getByRole("button", { name: "Check again" }));
    await within(line).findByText(/Nothing new yet\./);
    expect(screen.queryByText(/^Nothing new has been saved yet/)).toBeNull();
    pastHolderTime();
    fireEvent.click(within(line).getByRole("button", { name: "Check again" }));
    expect(await alertLine(/^Nothing new has been saved yet\. You can run it again; if the earlier run is still going, you will be told, and nothing is run twice\.$/)).toBeTruthy();
    expect(screen.queryByText(/no new summary was saved/)).toBeNull();
    expect(posts(f, "/summarize")).toBe(1);
  });

  it("summarize: a run already going whose check cannot read holds behind the busy line's own Try again", async () => {
    let fail = false;
    const f = vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).includes("/summarize") && init?.method === "POST") return new Response(JSON.stringify({ error: BUSY, building: true }), { status: 409 });
      if (String(url).includes("/summarize")) return fail ? bad() : ok({ summary: null, moments: [], pivot: null, intel: null });
      return ok({});
    });
    vi.stubGlobal("fetch", f);
    render(<SessionCoachTools sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Summarize" }));
    const line = await statusLine(new RegExp(BUSY.replace(/\./g, "\\.")));
    fail = true;
    fireEvent.click(within(line).getByRole("button", { name: "Check again" }));
    expect(await alertLine(/^Couldn't check whether the run already going has saved anything\./)).toBeTruthy();
    expect(screen.queryByText(/the summary may have been written/)).toBeNull();
    expect(posts(f, "/summarize")).toBe(1);
  });

  it("summarize: a 503 that could not start says so as an alert and is not read back", async () => {
    const SAID = "Couldn't start this right now. Please try again.";
    let reads = 0;
    const f = vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).includes("/summarize") && init?.method === "POST") return new Response(JSON.stringify({ error: SAID }), { status: 503 });
      if (String(url).includes("/summarize")) { reads += 1; return ok({ summary: null, moments: [], pivot: null, intel: null }); }
      return ok({});
    });
    vi.stubGlobal("fetch", f);
    render(<SessionCoachTools sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Summarize" }));
    const line = await screen.findByText(new RegExp(SAID.replace(/[.']/g, ".")));
    expect(line.closest('[role="alert"]')).toBeTruthy();
    expect(reads).toBe(1);
    expect(screen.queryByText(/may still be being written|no new summary was saved/)).toBeNull();
    expect(posts(f, "/summarize")).toBe(1);
  });
});

describe("Ask coach: lost questions", () => {
  const box = () => screen.getByRole("textbox") as HTMLTextAreaElement;
  const askButton = () => screen.getByRole("button", { name: "Ask" }) as HTMLButtonElement;
  const turn = (role: "user" | "coach", content: string) => ({ role, content, citations: [] });
  const listLoaded = async (f: ReturnType<typeof vi.fn>) => {
    await waitFor(() => expect(f.mock.calls.some((c) => String(c[0]).includes("/api/coach/remote/ask"))).toBe(true));
    await act(async () => {});
  };

  it("too soon: the same question is held behind Check again and is not called unsaved", async () => {
    const f = vi.fn(async (url: string) => {
      if (String(url).includes("/ask-coach")) throw new TypeError("Failed to fetch");
      if (String(url).includes("/api/coach/remote/ask")) return ok({ available: true, chats: [] });
      return ok({});
    });
    vi.stubGlobal("fetch", f);
    render(<SessionCoachTools sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Ask coach" }));
    await listLoaded(f);
    fireEvent.change(box(), { target: { value: "Why did they stall?" } });
    fireEvent.click(askButton());
    const line = await statusLine(/may still be on its way\. Use Check again/);
    expect(screen.queryByText(/nothing was saved/)).toBeNull();
    expect(askButton().disabled).toBe(true);
    pastRouteTime();
    fireEvent.click(within(line).getByRole("button", { name: "Check again" }));
    expect(await screen.findByText(/nothing was saved\. Your question is still in the box/)).toBeTruthy();
    expect(askButton().disabled).toBe(false);
    expect(posts(f, "/ask-coach")).toBe(1);
  });

  it("an answer that showed but whose save failed does not hide a later lost answer that was saved", async () => {
    const first = [turn("user", "First question here?"), turn("coach", "First answer.")];
    let chats = [{ id: "c5", title: "First question here?", turns: first }];
    let askN = 0;
    const f = vi.fn(async (url: string) => {
      if (String(url).includes("/ask-coach")) {
        askN += 1;
        // The second question's answer showed, but its save failed: the server still holds only the first pair.
        if (askN === 1) return ok({ answer: "Second answer, never saved.", chatId: "c5", citations: [] });
        chats = [{ id: "c5", title: "First question here?", turns: [...first, turn("user", "Third question?"), turn("coach", "Third answer, saved.")] }];
        return gateway();
      }
      if (String(url).includes("/api/coach/remote/ask")) return ok({ available: true, chats });
      return ok({});
    });
    vi.stubGlobal("fetch", f);
    render(<SessionCoachTools sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Ask coach" }));
    fireEvent.click(await screen.findByRole("button", { name: "First question here?" }));
    fireEvent.change(box(), { target: { value: "Second question?" } });
    fireEvent.click(askButton());
    await screen.findByText(/Second answer, never saved\./);
    fireEvent.change(box(), { target: { value: "Third question?" } });
    fireEvent.click(askButton());
    expect(await screen.findByText(/Third answer, saved\./)).toBeTruthy();
    expect(screen.queryByText(/nothing was saved/)).toBeNull();
    expect(posts(f, "/ask-coach")).toBe(2);
  });

  it("the same question asked again after its shown answer was not saved: the saved new answer is found by its words", async () => {
    const first = [turn("user", "First question here?"), turn("coach", "First answer.")];
    let chats = [{ id: "c5", title: "First question here?", turns: first }];
    let askN = 0;
    const f = vi.fn(async (url: string) => {
      if (String(url).includes("/ask-coach")) {
        askN += 1;
        if (askN === 1) return ok({ answer: "Shown, never saved.", chatId: "c5", citations: [] });
        chats = [{ id: "c5", title: "First question here?", turns: [...first, turn("user", "Again?"), turn("coach", "Saved this time.")] }];
        return gateway();
      }
      if (String(url).includes("/api/coach/remote/ask")) return ok({ available: true, chats });
      return ok({});
    });
    vi.stubGlobal("fetch", f);
    render(<SessionCoachTools sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Ask coach" }));
    fireEvent.click(await screen.findByRole("button", { name: "First question here?" }));
    fireEvent.change(box(), { target: { value: "Again?" } });
    fireEvent.click(askButton());
    await screen.findByText(/Shown, never saved\./);
    fireEvent.change(box(), { target: { value: "Again?" } });
    fireEvent.click(askButton());
    expect(await screen.findByText(/Saved this time\./)).toBeTruthy();
    expect(screen.queryByText(/nothing was saved/)).toBeNull();
  });

  it("a repeated follow-up: the old answer to the same question is not shown as the new one", async () => {
    const turns = [turn("user", "Opening question?"), turn("coach", "Opening answer."), turn("user", "Can you say more?"), turn("coach", "The older answer.")];
    const f = vi.fn(async (url: string) => {
      if (String(url).includes("/ask-coach")) return cutOff();
      if (String(url).includes("/api/coach/remote/ask")) return ok({ available: true, chats: [{ id: "c7", title: "Opening question?", turns }] });
      return ok({});
    });
    vi.stubGlobal("fetch", f);
    render(<SessionCoachTools sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Ask coach" }));
    fireEvent.click(await screen.findByRole("button", { name: "Opening question?" }));
    fireEvent.change(box(), { target: { value: "Can you say more?" } });
    fireEvent.click(askButton());
    expect(await screen.findByText(/nothing was saved\. Your question is still in the box/)).toBeTruthy();
    expect(box().value).toBe("Can you say more?");
  });

  it("asking something else keeps an earlier lost question held, with its own Try again", async () => {
    let readOk = true;
    let askN = 0;
    const f = vi.fn(async (url: string) => {
      if (String(url).includes("/ask-coach")) {
        askN += 1;
        if (askN === 1) {
          readOk = false;
          return gateway();
        }
        return ok({ answer: "An answer to the second.", chatId: "c2", citations: [] });
      }
      if (String(url).includes("/api/coach/remote/ask")) return readOk ? ok({ available: true, chats: [] }) : bad();
      return ok({});
    });
    vi.stubGlobal("fetch", f);
    render(<SessionCoachTools sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Ask coach" }));
    await listLoaded(f);
    fireEvent.change(box(), { target: { value: "The first question?" } });
    fireEvent.click(askButton());
    await alertLine(/did not answer “The first question\?”, so the answer may have been saved/);
    fireEvent.change(box(), { target: { value: "The second question?" } });
    fireEvent.click(askButton());
    await screen.findByText(/An answer to the second\./);
    expect(screen.getByText(/did not answer “The first question\?”/)).toBeTruthy();
    fireEvent.change(box(), { target: { value: "The first question?" } });
    expect(askButton().disabled).toBe(true);
    fireEvent.click(askButton());
    expect(posts(f, "/ask-coach")).toBe(2);
  });

  it("two different questions both lost: each keeps its own line and stays held", async () => {
    let readOk = true;
    const f = vi.fn(async (url: string) => {
      if (String(url).includes("/ask-coach")) {
        readOk = false;
        return gateway();
      }
      if (String(url).includes("/api/coach/remote/ask")) return readOk ? ok({ available: true, chats: [] }) : bad();
      return ok({});
    });
    vi.stubGlobal("fetch", f);
    render(<SessionCoachTools sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Ask coach" }));
    await listLoaded(f);
    fireEvent.change(box(), { target: { value: "The first question?" } });
    fireEvent.click(askButton());
    await alertLine(/did not answer “The first question\?”, so the answer may have been saved/);
    fireEvent.change(box(), { target: { value: "The second question?" } });
    fireEvent.click(askButton());
    await alertLine(/did not answer “The second question\?”, so the answer may have been saved/);
    expect(screen.getByText(/did not answer “The first question\?”/)).toBeTruthy();
    fireEvent.change(box(), { target: { value: "The first question?" } });
    expect(askButton().disabled).toBe(true);
    fireEvent.click(askButton());
    expect(posts(f, "/ask-coach")).toBe(2);
  });

  it("when the saved list had not loaded before the press, an older chat with the same question is said to be unclear", async () => {
    let listN = 0;
    const old = { id: "c1", title: "Same question?", turns: [turn("user", "Same question?"), turn("coach", "An older answer.")] };
    const f = vi.fn(async (url: string) => {
      if (String(url).includes("/ask-coach")) return gateway();
      if (String(url).includes("/api/coach/remote/ask")) {
        listN += 1;
        return listN === 1 ? bad() : ok({ available: true, chats: [old] });
      }
      return ok({});
    });
    vi.stubGlobal("fetch", f);
    render(<SessionCoachTools sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Ask coach" }));
    await screen.findByText(/Couldn.t load your earlier questions on this call/);
    fireEvent.change(box(), { target: { value: "Same question?" } });
    fireEvent.click(askButton());
    const note = await screen.findByText(/it may be from an earlier chat/);
    expect(note.getAttribute("role")).toBe("status");
    expect(box().value).toBe("Same question?");
  });

  it("an unavailable saved list on open shows its failure line, not an empty list", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (String(url).includes("/api/coach/remote/ask")) return ok({ available: false });
      return ok({});
    }));
    render(<SessionCoachTools sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Ask coach" }));
    const line = await alertLine(/Couldn.t load your earlier questions on this call/);
    expect(within(line).getByRole("button", { name: "Try again" })).toBeTruthy();
  });
});

describe("Ask coach: quick-start chips and the prompt library keep what was typed", () => {
  const box = () => screen.getByRole("textbox") as HTMLTextAreaElement;

  it("a chip asks its own question and leaves typed words in the box", async () => {
    const f = vi.fn(async (url: string, _init?: RequestInit) =>
      String(url).includes("/ask-coach") ? ok({ answer: "The chip answer.", chatId: "c1", citations: [] }) : ok({ available: true, chats: [] }),
    );
    vi.stubGlobal("fetch", f);
    render(<SessionCoachTools sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Ask coach" }));
    fireEvent.change(box(), { target: { value: "My own half-typed question" } });
    fireEvent.click(screen.getByRole("button", { name: CALL_QUICK_START[0]!.title }));
    await screen.findByText(/The chip answer\./);
    expect(box().value).toBe("My own half-typed question");
    const call = f.mock.calls.find((c) => String(c[0]).includes("/ask-coach"))!;
    expect(JSON.parse(String((call[1] as RequestInit).body))).toEqual({ question: CALL_QUICK_START[0]!.text });
  });

  it("a chip whose question is waiting on a read is held, and cannot be asked twice", async () => {
    let lost = false;
    const f = vi.fn(async (url: string) => {
      if (String(url).includes("/ask-coach")) {
        lost = true;
        return gateway();
      }
      if (String(url).includes("/api/coach/remote/ask")) return lost ? bad() : ok({ available: true, chats: [] });
      return ok({});
    });
    vi.stubGlobal("fetch", f);
    render(<SessionCoachTools sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Ask coach" }));
    const chip = screen.getByRole("button", { name: CALL_QUICK_START[0]!.title }) as HTMLButtonElement;
    fireEvent.click(chip);
    await alertLine(/so the answer may have been saved, and your questions on this call could not be read/);
    expect((screen.getByRole("button", { name: CALL_QUICK_START[0]!.title }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: CALL_QUICK_START[0]!.title }));
    expect(posts(f, "/ask-coach")).toBe(1);
    expect((screen.getByRole("button", { name: CALL_QUICK_START[1]!.title }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("a prompt picked from the library goes after what is typed, not over it", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) =>
      String(url).includes("/api/coach/remote/ask") ? ok({ available: true, chats: [] }) : ok({ agents: [] })));
    render(<SessionCoachTools sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Ask coach" }));
    fireEvent.change(box(), { target: { value: "Typed first" } });
    fireEvent.click(screen.getByRole("button", { name: /Prompt library/ }));
    const p = promptGroups("call")[0]!.prompts[0]!;
    // The library is under the chips: its button is the last of that name.
    const picks = await screen.findAllByRole("button", { name: p.title });
    fireEvent.click(picks[picks.length - 1]!);
    expect(box().value).toBe(`Typed first\n${p.text}`);
  });
});
