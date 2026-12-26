// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, within, waitFor, act } from "@testing-library/react";
import { SessionCoachTools } from "../SessionCoachTools";

/**
 * Sweep 2026-12-25: a dissect, a summary or a coach answer is a paid AI run that is stored. When its answer was lost
 * (no answer, a gateway page, a body cut off) the panel used to say "Couldn't run the dissect." or "HTTP 504" and invite
 * a second paid run over one that may already be saved. It now reads the stored copy first: a new one is shown; a read
 * that works and shows nothing new says so and lets you run it again; a read that fails holds the run behind Try again.
 */
afterEach(() => {
  // Holds are kept in this tab's sessionStorage (review round 49): each test starts with none.
  window.sessionStorage.clear();
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
/** The connection dropped after the route's whole time had passed (review round 41): a read then can say nothing was saved. */
const afterRouteTime = () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(Date.now() + 10 * 60_000);
};
const ok = (body: unknown) => new Response(JSON.stringify(body));
const gateway = () => new Response("<html>504 Gateway Timeout</html>", { status: 504 });
// A 2xx whose body was cut off: the function answered and released its claim, so a read is trusted at once. Tests that used
// a 504 for "it stopped" use this since review round 48, which holds a 504 until its run claim goes stale.
const cutOff = () => new Response("", { status: 200 });
const bad = () => new Response("{}", { status: 503 });
const view = (overall: string) => ({ hasSignal: true, strengths: [], growthAreas: [], standoutStrategy: null, overall });
const posts = (f: ReturnType<typeof vi.fn>, part: string) =>
  f.mock.calls.filter((c) => String(c[0]).includes(part) && (c[1] as RequestInit | undefined)?.method === "POST").length;
const lineOf = async (re: RegExp) => (await screen.findByText(re)).closest('[role="alert"]') as HTMLElement;
const runButton = () => {
  const all = screen.getAllByRole("button", { name: "Dissect" });
  return all[all.length - 1] as HTMLButtonElement;
};

describe("Dissect after a lost answer", () => {
  it("shows the dissect the lost run stored, without a second run", async () => {
    let stored: unknown = null;
    const f = vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).includes("/dissect") && init?.method === "POST") {
        stored = view("Stored by the lost run.");
        return gateway();
      }
      if (String(url).includes("/dissect")) return ok({ dissect: stored });
      return ok({ available: true, chats: [] });
    });
    vi.stubGlobal("fetch", f);
    render(<SessionCoachTools sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Dissect" }));
    await screen.findByText(/Run a dissect once the conversation/);
    fireEvent.click(runButton());
    expect(await screen.findByText(/Stored by the lost run\./)).toBeTruthy();
    expect(posts(f, "/dissect")).toBe(1);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("a read that works and shows nothing new says so and lets you run it again", async () => {
    const f = vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).includes("/dissect") && init?.method === "POST") {
        afterRouteTime();
        throw new TypeError("Failed to fetch");
      }
      if (String(url).includes("/dissect")) return ok({ dissect: null });
      return ok({ available: true, chats: [] });
    });
    vi.stubGlobal("fetch", f);
    render(<SessionCoachTools sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Dissect" }));
    await screen.findByText(/Run a dissect once the conversation/);
    fireEvent.click(runButton());
    expect(await screen.findByText(/no new dissect was saved\. Run it again/)).toBeTruthy();
    await waitFor(() => expect(runButton().disabled).toBe(false));
  });

  it("a re-run whose answer was lost does not take the old dissect as the new one", async () => {
    const f = vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).includes("/dissect") && init?.method === "POST") return cutOff();
      if (String(url).includes("/dissect")) return ok({ dissect: view("The old one.") });
      return ok({ available: true, chats: [] });
    });
    vi.stubGlobal("fetch", f);
    render(<SessionCoachTools sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Dissect" }));
    await screen.findByText(/The old one\./);
    fireEvent.click(screen.getByRole("button", { name: "Re-run" }));
    expect(await screen.findByText(/no new dissect was saved/)).toBeTruthy();
  });

  it("a read-back that fails holds the run; Try again reads (no run) and shows what was stored", async () => {
    let readOk = true;
    let stored: unknown = null;
    const f = vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).includes("/dissect") && init?.method === "POST") {
        readOk = false;
        stored = view("Saved while unreadable.");
        return gateway();
      }
      if (String(url).includes("/dissect")) return readOk ? ok({ dissect: stored }) : bad();
      return ok({ available: true, chats: [] });
    });
    vi.stubGlobal("fetch", f);
    render(<SessionCoachTools sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Dissect" }));
    await screen.findByText(/Run a dissect once the conversation/);
    fireEvent.click(runButton());
    const line = await lineOf(/the dissect may have been run\. Use Try again to read it/);
    expect(runButton().disabled).toBe(true);
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    await within(line).findByText(/It still did not load\./);
    expect(runButton().disabled).toBe(true);
    readOk = true;
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/Saved while unreadable\./)).toBeTruthy();
    expect(screen.queryByText(/may have been run/)).toBeNull();
    expect(posts(f, "/dissect")).toBe(1);
  });

  it("a refusal with a sentence says it and reads nothing back", async () => {
    let reads = 0;
    const f = vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).includes("/dissect") && init?.method === "POST") {
        return new Response(JSON.stringify({ error: "Too many dissects in a minute. Wait a moment." }), { status: 429 });
      }
      if (String(url).includes("/dissect")) {
        reads += 1;
        return ok({ dissect: null });
      }
      return ok({ available: true, chats: [] });
    });
    vi.stubGlobal("fetch", f);
    render(<SessionCoachTools sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Dissect" }));
    await screen.findByText(/Run a dissect once the conversation/);
    fireEvent.click(runButton());
    expect(await screen.findByText("Too many dissects in a minute. Wait a moment.")).toBeTruthy();
    expect(reads).toBe(1);
  });
});

describe("Summarize after a lost answer", () => {
  it("the first summary's lost answer shows what was stored, with no second run and no HTTP code", async () => {
    let stored: Record<string, unknown> = { summary: null, moments: [], pivot: null, intel: null };
    const f = vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).includes("/summarize") && init?.method === "POST") {
        stored = { ...stored, summary: "They agreed to a second call." };
        return gateway();
      }
      if (String(url).includes("/summarize")) return ok(stored);
      return ok({});
    });
    vi.stubGlobal("fetch", f);
    render(<SessionCoachTools sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Summarize" }));
    expect(await screen.findByText(/They agreed to a second call\./)).toBeTruthy();
    expect(posts(f, "/summarize")).toBe(1);
    expect(document.body.textContent).not.toMatch(/HTTP \d/);
  });

  it("a re-summarize whose read-back fails holds Re-summarize behind Try again", async () => {
    let readOk = true;
    const f = vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).includes("/summarize") && init?.method === "POST") {
        readOk = false;
        return cutOff();
      }
      if (String(url).includes("/summarize")) return readOk ? ok({ summary: "The first summary.", moments: [], pivot: null, intel: null }) : bad();
      return ok({});
    });
    vi.stubGlobal("fetch", f);
    render(<SessionCoachTools sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Summarize" }));
    await screen.findByText(/The first summary\./);
    fireEvent.click(screen.getByRole("button", { name: "Re-summarize" }));
    const line = await lineOf(/the summary may have been written\. Use Try again to read it/);
    expect((screen.getByRole("button", { name: "Re-summarize" }) as HTMLButtonElement).disabled).toBe(true);
    readOk = true;
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/no new summary was saved/)).toBeTruthy();
    await waitFor(() => expect((screen.getByRole("button", { name: "Re-summarize" }) as HTMLButtonElement).disabled).toBe(false));
    expect(posts(f, "/summarize")).toBe(1);
  });

  it("a refusal with no sentence says a plain one, not an HTTP code", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).includes("/summarize") && init?.method === "POST") return new Response("{}", { status: 400 });
      if (String(url).includes("/summarize")) return ok({ summary: null, moments: [], pivot: null, intel: null });
      return ok({});
    }));
    render(<SessionCoachTools sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Summarize" }));
    expect(await screen.findByText(/The summary couldn.t be written\. Try again in a moment\./)).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/HTTP \d/);
  });
});

describe("Ask coach after a lost answer", () => {
  const box = () => screen.getByRole("textbox") as HTMLTextAreaElement;
  const askButton = () => screen.getByRole("button", { name: "Ask" }) as HTMLButtonElement;
  const Q = "Why did they stall on price?";
  const listLoaded = async (f: ReturnType<typeof vi.fn>) => {
    await waitFor(() => expect(f.mock.calls.some((c) => String(c[0]).includes("/api/coach/remote/ask"))).toBe(true));
    await act(async () => {});
  };

  it("finds the answer the coach saved and shows it, without asking twice", async () => {
    let chats: unknown[] = [];
    const f = vi.fn(async (url: string) => {
      if (String(url).includes("/ask-coach")) {
        chats = [{ id: "c9", title: Q, turns: [{ role: "user", content: Q, citations: [] }, { role: "coach", content: "They wanted a smaller first order.", citations: [] }] }];
        throw new TypeError("Failed to fetch");
      }
      if (String(url).includes("/api/coach/remote/ask")) return ok({ available: true, chats });
      return ok({});
    });
    vi.stubGlobal("fetch", f);
    render(<SessionCoachTools sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Ask coach" }));
    await listLoaded(f);
    fireEvent.change(box(), { target: { value: Q } });
    fireEvent.click(askButton());
    expect(await screen.findByText(/They wanted a smaller first order\./)).toBeTruthy();
    expect(box().value).toBe("");
    expect(posts(f, "/ask-coach")).toBe(1);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("an earlier chat with the same question is not taken as the answer", async () => {
    const old = { id: "c1", title: Q, turns: [{ role: "user", content: Q, citations: [] }, { role: "coach", content: "An answer from last week.", citations: [] }] };
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (String(url).includes("/ask-coach")) return cutOff();
      if (String(url).includes("/api/coach/remote/ask")) return ok({ available: true, chats: [old] });
      return ok({});
    }));
    render(<SessionCoachTools sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Ask coach" }));
    await screen.findByRole("button", { name: Q });
    fireEvent.change(box(), { target: { value: Q } });
    fireEvent.click(askButton());
    expect(await screen.findByText(/nothing was saved\. Your question is still in the box/)).toBeTruthy();
    expect(box().value).toBe(Q);
    expect(askButton().disabled).toBe(false);
  });

  it("a saved-chats read that fails holds the same question; a different one can be asked", async () => {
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
    fireEvent.change(box(), { target: { value: Q } });
    fireEvent.click(askButton());
    await lineOf(/the answer may have been saved, and your questions on this call could not be read/);
    expect(askButton().disabled).toBe(true);
    expect(box().value).toBe(Q);
    fireEvent.change(box(), { target: { value: "What should I say next time?" } });
    expect(askButton().disabled).toBe(false);
    expect(posts(f, "/ask-coach")).toBe(1);
  });

  it("a follow-up in a saved chat whose answer was lost is found in that chat", async () => {
    const first = [{ role: "user", content: "First question here?", citations: [] }, { role: "coach", content: "First answer.", citations: [] }];
    let chats: Array<{ id: string; title: string; turns: unknown[] }> = [{ id: "c5", title: "First question here?", turns: first }];
    const f = vi.fn(async (url: string) => {
      if (String(url).includes("/ask-coach")) {
        chats = [{ id: "c5", title: "First question here?", turns: [...first, { role: "user", content: Q, citations: [] }, { role: "coach", content: "The follow-up answer.", citations: [] }] }];
        return gateway();
      }
      if (String(url).includes("/api/coach/remote/ask")) return ok({ available: true, chats });
      return ok({});
    });
    vi.stubGlobal("fetch", f);
    render(<SessionCoachTools sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Ask coach" }));
    fireEvent.click(await screen.findByRole("button", { name: "First question here?" }));
    await screen.findByText(/First answer\./);
    fireEvent.change(box(), { target: { value: Q } });
    fireEvent.click(askButton());
    expect(await screen.findByText(/The follow-up answer\./)).toBeTruthy();
    expect(screen.queryByText(/nothing was saved/)).toBeNull();
    expect(posts(f, "/ask-coach")).toBe(1);
  });

  it("saved chats that answer unavailable count as a failed read, not as nothing saved", async () => {
    let lost = false;
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (String(url).includes("/ask-coach")) {
        lost = true;
        return gateway();
      }
      if (String(url).includes("/api/coach/remote/ask")) return ok(lost ? { available: false } : { available: true, chats: [] });
      return ok({});
    }));
    render(<SessionCoachTools sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Ask coach" }));
    fireEvent.change(box(), { target: { value: Q } });
    fireEvent.click(askButton());
    await lineOf(/your questions on this call could not be read/);
    expect(screen.queryByText(/nothing was saved/)).toBeNull();
    expect(askButton().disabled).toBe(true);
  });
});
