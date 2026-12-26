// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { MeetingDebrief } from "../MeetingDebrief";
import { claimStaleMs, LOST_MARGIN_MS } from "@/lib/http/lostAnswer";

/** Action Mode edits (2026-12-15): the rep writes how the meeting went, presses Enter, and reads the coach's feedback. */
const json = (body: unknown, status = 200) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body), text: () => Promise.resolve(JSON.stringify(body)) });
afterEach(() => {
  // Holds are kept in this tab's sessionStorage (review round 50): each test starts with none.
  window.sessionStorage.clear();
  cleanup();
  vi.unstubAllGlobals();
});
const FEEDBACK = { agree: [{ point: "The price lock landed.", quote: "Okay, that sounds good." }], add: [{ point: "Ask about channels.", quote: null }], nextTime: "Ask what they watch first." };

describe("MeetingDebrief", () => {
  it("Enter sends the rep's words; the feedback shows, green first, with the next step", async () => {
    const posts: unknown[] = [];
    vi.stubGlobal("fetch", vi.fn((_u: string, init?: { method?: string; body?: string }) => {
      if (init?.method === "POST") {
        posts.push(JSON.parse(init.body!));
        return json({ debrief: "They liked the price lock a lot.", feedback: FEEDBACK, isOwner: true });
      }
      return json({ debrief: null, feedback: null, isOwner: true });
    }));
    render(<MeetingDebrief sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Expand Meeting Debrief" }));
    const box = await screen.findByLabelText("Your debrief");
    fireEvent.change(box, { target: { value: "They liked the price lock a lot." } });
    // Shift + Enter is a new line, not a send.
    fireEvent.keyDown(box, { key: "Enter", shiftKey: true });
    expect(posts).toEqual([]);
    fireEvent.keyDown(box, { key: "Enter" });
    expect(await screen.findByText("The price lock landed.")).toBeTruthy();
    expect(posts).toEqual([{ text: "They liked the price lock a lot." }]);
    expect(screen.getByText("Where you read it right")).toBeTruthy();
    expect(screen.getByText("Ask what they watch first.")).toBeTruthy();
    expect(screen.getByText("Your debrief")).toBeTruthy();
  });

  it("a saved debrief with failed feedback keeps the words and says so", async () => {
    vi.stubGlobal("fetch", vi.fn((_u: string, init?: { method?: string }) =>
      init?.method === "POST" ? json({ debrief: "Went well, they want a quote.", feedback: null, error: "Your debrief is saved, but the feedback didn't come through. Try again." }, 502) : json({ debrief: null, feedback: null, isOwner: true }),
    ));
    render(<MeetingDebrief sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Expand Meeting Debrief" }));
    const box = await screen.findByLabelText("Your debrief");
    fireEvent.change(box, { target: { value: "Went well, they want a quote." } });
    fireEvent.click(screen.getByRole("button", { name: "Get feedback" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/saved, but the feedback/);
    expect((screen.getByLabelText("Your debrief") as HTMLTextAreaElement).value).toBe("Went well, they want a quote.");
  });

  it("a manager reads the rep's debrief and cannot write one", async () => {
    vi.stubGlobal("fetch", vi.fn(() => json({ debrief: "Rough call.", feedback: FEEDBACK, isOwner: false })));
    render(<MeetingDebrief sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Expand Meeting Debrief" }));
    expect(await screen.findByText("The rep's debrief")).toBeTruthy();
    expect(screen.queryByLabelText("Your debrief")).toBeNull();
    expect(screen.queryByRole("button", { name: /Write a new debrief/ })).toBeNull();
  });

  it("not shown where the route refuses the call; a failed read says so", async () => {
    vi.stubGlobal("fetch", vi.fn(() => json({ error: "Call not found." }, 404)));
    const { container } = render(<MeetingDebrief sessionId="s1" />);
    await new Promise((r) => setTimeout(r, 0));
    expect(container.textContent).toBe("");
    cleanup();
    const f = vi.fn(() => json({ error: "boom" }, 500));
    vi.stubGlobal("fetch", f);
    render(<MeetingDebrief sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Expand Meeting Debrief" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/Couldn.t load the debrief/);
    // Try again reads the debrief again (2026-12-24 sweep).
    const before = f.mock.calls.length;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(f.mock.calls.length).toBe(before + 1));
  });

  it("starts minimized with its title and an expand button at the top right; minimizes again", async () => {
    vi.stubGlobal("fetch", vi.fn(() => json({ debrief: "It went well.", feedback: FEEDBACK, isOwner: true })));
    render(<MeetingDebrief sessionId="s1" />);
    expect(screen.getByText("Meeting Debrief")).toBeTruthy();
    const btn = screen.getByRole("button", { name: "Expand Meeting Debrief" });
    expect(btn.getAttribute("aria-expanded")).toBe("false");
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByText("The price lock landed.")).toBeNull();
    fireEvent.click(btn);
    expect(await screen.findByText("The price lock landed.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Minimize Meeting Debrief" }));
    expect(screen.queryByText("The price lock landed.")).toBeNull();
  });
});

describe("MeetingDebrief — a send whose answer was lost (sweep 2026-12-26)", () => {
  const WORDS = "They liked the price lock a lot.";
  const STOPPED = /^Getting feedback stopped before it finished, so Get feedback stays off until the server has let go of that run, and nothing is paid for twice\. It comes back /;
  // read: what each debrief read after the first gives (null → the read fails).
  function serve(post: () => Promise<unknown>, read: () => unknown | null) {
    const calls = { posts: 0, reads: 0 };
    vi.stubGlobal("fetch", vi.fn((_u: string, init?: { method?: string }) => {
      if (init?.method === "POST") {
        calls.posts += 1;
        return post();
      }
      calls.reads += 1;
      if (calls.reads === 1) return json({ debrief: null, feedback: null, isOwner: true });
      const b = read();
      return b === null ? json({ error: "x" }, 500) : json(b);
    }));
    return calls;
  }
  async function write() {
    render(<MeetingDebrief sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Expand Meeting Debrief" }));
    fireEvent.change(await screen.findByLabelText("Your debrief"), { target: { value: WORDS } });
    fireEvent.click(screen.getByRole("button", { name: "Get feedback" }));
    await new Promise((r) => setTimeout(r, 30));
  }

  it("the read shows feedback on these words: it is shown and nothing is sent again", async () => {
    const calls = serve(() => Promise.reject(new TypeError("Failed to fetch")), () => ({ debrief: WORDS, feedback: FEEDBACK, isOwner: true }));
    await write();
    expect(await screen.findByText("The price lock landed.")).toBeTruthy();
    expect(calls.posts).toBe(1);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  // The debrief route takes a run claim (review round 49), so a 504 holds the button until the claim goes stale.
  it("a gateway timeout and no feedback saved: held until the run claim goes stale, then Get feedback again anyway sends once", async () => {
    let now = 1_000_000_000;
    const clock = vi.spyOn(Date, "now").mockImplementation(() => now);
    try {
      const calls = serve(() => json({}, 504), () => ({ debrief: null, feedback: null, isOwner: true }));
      await write();
      // The platform stopped it (review round 50): the stopped line, with when the button comes back.
      await screen.findByText(STOPPED);
      expect(screen.queryByText(/may still be on its way/)).toBeNull();
      expect((screen.getByRole("button", { name: "Get feedback" }) as HTMLButtonElement).disabled).toBe(true);
      // Past the route's own time and margin, but not the claim's: still held.
      now += 60_000 + LOST_MARGIN_MS + 1_000;
      fireEvent.click(screen.getByRole("button", { name: "Check again" }));
      await new Promise((r) => setTimeout(r, 30));
      expect(screen.getByText(STOPPED)).toBeTruthy();
      now += claimStaleMs(60) - 60_000;
      fireEvent.click(screen.getByRole("button", { name: "Check again" }));
      expect((await screen.findByRole("alert")).textContent).toBe(
        "The server did not answer, and no feedback on this debrief has been saved, so it probably did not go through. Press Get feedback again anyway to send it.",
      );
      expect((screen.getByLabelText("Your debrief") as HTMLTextAreaElement).value).toBe(WORDS);
      fireEvent.click(screen.getByRole("button", { name: "Get feedback again anyway" }));
      await new Promise((r) => setTimeout(r, 30));
      expect(calls.posts).toBe(2);
    } finally {
      clock.mockRestore();
    }
  });

  // Another press's run holds the claim (fixer 34 follow-up, review round 50): nothing was paid, so the button is held.
  it("a 409 building: held with the route's sentence, the read only reads, then freed with nothing run twice", async () => {
    let now = 1_000_000_000;
    const clock = vi.spyOn(Date, "now").mockImplementation(() => now);
    try {
      const calls = serve(() => json({ error: "This is still being worked on. Check again in a minute.", building: true }, 409), () => ({ debrief: null, feedback: null, isOwner: true }));
      await write();
      const line = await screen.findByText("This is still being worked on. Check again in a minute.");
      expect(line.closest("[role=status]")).toBeTruthy();
      expect((screen.getByRole("button", { name: "Get feedback" }) as HTMLButtonElement).disabled).toBe(true);
      expect(screen.queryByText(/The server did not answer/)).toBeNull();
      now += 60_000 + LOST_MARGIN_MS + 1_000;
      fireEvent.click(screen.getByRole("button", { name: "Check again" }));
      expect((await screen.findByRole("alert")).textContent).toBe(
        "Nothing new has been saved yet. You can run it again; if the earlier run is still going, you will be told, and nothing is run twice.",
      );
      expect(calls.posts).toBe(1);
      expect((screen.getByRole("button", { name: "Get feedback again anyway" }) as HTMLButtonElement).disabled).toBe(false);
    } finally {
      clock.mockRestore();
    }
  });

  it("a 409 building whose read fails: held behind Try again with the busy sentence", async () => {
    serve(() => json({ error: "This is still being worked on. Check again in a minute.", building: true }, 409), () => null);
    await write();
    expect(await screen.findByText(/Couldn't check whether the run already going has saved anything/)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Get feedback" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("no answer and no feedback yet: it may still be on its way, the button waits, and Check again only reads", async () => {
    const calls = serve(() => Promise.reject(new TypeError("Failed to fetch")), () => ({ debrief: null, feedback: null, isOwner: true }));
    await write();
    const line = await screen.findByText(/may still be on its way/);
    expect(line.closest("[role=status]")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Get feedback" }) as HTMLButtonElement).disabled).toBe(true);
    const reads = calls.reads;
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    await new Promise((r) => setTimeout(r, 30));
    expect(calls.reads).toBe(reads + 1);
    expect(calls.posts).toBe(1);
  });

  it("the read fails: the button waits, Try again only reads, and a second failure says it still did not load", async () => {
    const calls = serve(() => Promise.reject(new TypeError("Failed to fetch")), () => null);
    await write();
    const line = await screen.findByRole("alert");
    expect(line.textContent).toContain("it could not be read. Use Try again to read it before sending again, so it is not run twice.");
    expect((screen.getByRole("button", { name: "Get feedback" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByLabelText("Your debrief") as HTMLTextAreaElement).value).toBe(WORDS);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await new Promise((r) => setTimeout(r, 30));
    expect(calls.posts).toBe(1);
    expect(screen.getByRole("alert").textContent).toContain("It still did not load.");
  });

  // Review round 50: a held send is kept in this tab, so a reload inside the hold keeps Get feedback off with its line.
  describe("a reload inside the hold", () => {
    async function reopen() {
      cleanup();
      render(<MeetingDebrief sessionId="s1" />);
      fireEvent.click(screen.getByRole("button", { name: "Expand Meeting Debrief" }));
      await new Promise((r) => setTimeout(r, 30));
    }
    it("a stopped send is held again for its words, with the stopped line, and nothing is sent", async () => {
      const calls = serve(() => json({}, 504), () => ({ debrief: null, feedback: null, isOwner: true }));
      await write();
      await screen.findByText(STOPPED);
      // The reload's first read is the page's own read of the debrief, which shows no feedback yet.
      calls.reads = 1;
      await reopen();
      expect(await screen.findByText(STOPPED)).toBeTruthy();
      expect((screen.getByLabelText("Your debrief") as HTMLTextAreaElement).value).toBe(WORDS);
      expect((screen.getByRole("button", { name: "Get feedback" }) as HTMLButtonElement).disabled).toBe(true);
      expect(calls.posts).toBe(1);
    });
    it("a stopped send whose feedback landed before the reload is not held", async () => {
      let landed = false;
      vi.stubGlobal("fetch", vi.fn((_u: string, init?: { method?: string }) =>
        init?.method === "POST" ? json({}, 504) : json(landed ? { debrief: WORDS, feedback: FEEDBACK, isOwner: true } : { debrief: null, feedback: null, isOwner: true })));
      await write();
      await screen.findByText(STOPPED);
      landed = true;
      await reopen();
      expect(await screen.findByText("The price lock landed.")).toBeTruthy();
      expect(screen.queryByText(STOPPED)).toBeNull();
      expect(window.sessionStorage.length).toBe(0);
    });
    it("a busy send is held again with the busy line, not as one that did not answer", async () => {
      const BUSY = "This is still being worked on. Check again in a minute.";
      const calls = serve(() => json({ error: BUSY, building: true }, 409), () => ({ debrief: null, feedback: null, isOwner: true }));
      await write();
      await screen.findByText(BUSY);
      calls.reads = 1;
      await reopen();
      expect(await screen.findByText(BUSY)).toBeTruthy();
      expect(screen.queryByText(/may still be on its way/)).toBeNull();
      expect((screen.getByRole("button", { name: "Get feedback" }) as HTMLButtonElement).disabled).toBe(true);
      expect(calls.posts).toBe(1);
    });
  });
});
