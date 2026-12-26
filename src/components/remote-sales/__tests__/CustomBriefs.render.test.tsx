// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/** Brief templates (F13.2, 0364): run a template on a call; cited answers play from their moment; managers write templates. */
import { CustomBriefs } from "../CustomBriefs";
import { BriefTemplatesManager } from "../BriefTemplatesManager";
import { claimStaleMs, LOST_MARGIN_MS } from "@/lib/http/lostAnswer";

const ok = (body: unknown, status = 200) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) });
afterEach(() => {
  // Holds are kept in this tab's sessionStorage (review round 50): each test starts with none.
  window.sessionStorage.clear();
  cleanup();
  vi.unstubAllGlobals();
});
const T = { id: "22222222-2222-4222-8222-222222222222", name: "Discovery", sections: [{ question: "Budget?", instructions: "" }, { question: "Start date?", instructions: "" }] };

describe("CustomBriefs", () => {
  it("runs a template; a cited answer plays from its moment; an uncited one says not discussed", async () => {
    const seek = vi.fn();
    vi.stubGlobal("fetch", vi.fn((u: string, init?: { method?: string }) => {
      if (u.startsWith("/api/coach/remote/brief-templates")) return ok({ available: true, templates: [T] });
      if (init?.method === "POST")
        return ok({ brief: { answers: [{ question: "Budget?", answer: "About ten thousand.", seqs: [3], atMs: [65_000] }, { question: "Start date?", answer: "Not discussed on this call.", seqs: [] }] } });
      return ok({ available: true, brief: null });
    }));
    render(<CustomBriefs sessionId="s1" onSeek={seek} />);
    fireEvent.click(await screen.findByRole("button", { name: "Answer from this call" }));
    expect(await screen.findByText("About ten thousand.")).toBeTruthy();
    expect(screen.getByText("Not discussed on this call.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "1:05" }));
    expect(seek).toHaveBeenCalledWith(65);
  });
  it("no templates renders nothing", async () => {
    vi.stubGlobal("fetch", vi.fn(() => ok({ available: true, templates: [] })));
    const { container } = render(<CustomBriefs sessionId="s1" />);
    await waitFor(() => expect(container.innerHTML).toBe(""));
  });
});

describe("CustomBriefs — a late stored-answers read", () => {
  it("doesn't overwrite a run's answers (review 2026-11-26)", async () => {
    let releaseGet: (v: unknown) => void = () => {};
    vi.stubGlobal("fetch", vi.fn((u: string, init?: { method?: string }) => {
      if (u.startsWith("/api/coach/remote/brief-templates")) return ok({ available: true, templates: [T] });
      if (init?.method === "POST") return ok({ brief: { answers: [{ question: "Budget?", answer: "About ten thousand.", seqs: [3], atMs: [65_000] }] } });
      return new Promise((res) => (releaseGet = () => res({ ok: true, status: 200, json: () => Promise.resolve({ available: true, brief: null }) })));
    }));
    render(<CustomBriefs sessionId="s1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Answer from this call" }));
    expect(await screen.findByText("About ten thousand.")).toBeTruthy();
    releaseGet(null);
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.getByText("About ten thousand.")).toBeTruthy();
  });
});

describe("CustomBriefs — a read that starts after the run", () => {
  it("still can't overwrite the run's answers", async () => {
    // Held by kind, not by arrival order: under load the read and the run can reach fetch in either order (a test that
    // released by index failed in the full suite when they swapped).
    const held: { run?: () => void; reads: Array<() => void> } = { reads: [] };
    vi.stubGlobal("fetch", vi.fn((u: string, init?: { method?: string }) => {
      if (u.startsWith("/api/coach/remote/brief-templates")) return ok({ available: true, templates: [T] });
      if (init?.method === "POST") return new Promise((res) => (held.run = () => res({ ok: true, status: 200, json: () => Promise.resolve({ brief: { answers: [{ question: "Budget?", answer: "Ten.", seqs: [1] }] } }) })));
      return new Promise((res) => held.reads.push(() => res({ ok: true, status: 200, json: () => Promise.resolve({ available: true, brief: null }) })));
    }));
    render(<CustomBriefs sessionId="s1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Answer from this call" }));
    await waitFor(() => expect(held.run && held.reads.length > 0).toBe(true));
    held.run!(); // the run answers first …
    await screen.findByText("Ten.");
    held.reads.forEach((r) => r()); // … then the older read lands
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.getByText("Ten.")).toBeTruthy();
  });
});

describe("CustomBriefs — a retired template's answers", () => {
  it("stay viewable on the call, marked retired, with no run button", async () => {
    vi.stubGlobal("fetch", vi.fn((u: string) => {
      if (u.startsWith("/api/coach/remote/brief-templates")) return ok({ available: true, templates: [{ ...T, retired: true }] });
      return ok({ available: true, brief: { answers: [{ question: "Budget?", answer: "Ten.", seqs: [1] }] } });
    }));
    render(<CustomBriefs sessionId="s1" />);
    expect(await screen.findByText("Ten.")).toBeTruthy();
    expect(screen.getByRole("option", { name: "Discovery (retired)" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Answer from this call" })).toBeNull();
  });
});

describe("BriefTemplatesManager", () => {
  it("a manager writes a template; a rep sees nothing", async () => {
    const posts: unknown[] = [];
    vi.stubGlobal("fetch", vi.fn((_u: string, init?: { method?: string; body?: string }) => {
      if (init?.method === "POST") {
        posts.push(JSON.parse(init.body!));
        return ok({ id: "t-new" });
      }
      return ok({ available: true, canManage: true, templates: [] });
    }));
    render(<BriefTemplatesManager />);
    fireEvent.click(await screen.findByRole("button", { name: "New template" }));
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Discovery" } });
    fireEvent.change(screen.getByLabelText("Question 1"), { target: { value: "Budget?" } });
    fireEvent.click(screen.getByRole("button", { name: "Save template" }));
    await waitFor(() => expect(posts).toEqual([{ name: "Discovery", sections: [{ question: "Budget?", instructions: "" }] }]));
    cleanup();
    vi.stubGlobal("fetch", vi.fn(() => ok({ available: true, canManage: false, templates: [T] })));
    const { container } = render(<BriefTemplatesManager />);
    await waitFor(() => expect(container.innerHTML).toBe(""));
  });
});

describe("CustomBriefs — a run whose answer was lost (sweep 2026-12-26)", () => {
  const ANSWERS = { answers: [{ question: "Budget?", answer: "Ten.", seqs: [1] }] };
  const STOPPED = /^This brief stopped before it finished, so Answer from this call stays off until the server has let go of that run, and nothing is paid for twice\. It comes back /;
  // read: what the stored-answers read gives each time (null → the read fails).
  function serve(post: () => Promise<unknown>, read: () => unknown | null) {
    const calls = { posts: 0, reads: 0 };
    vi.stubGlobal("fetch", vi.fn((u: string, init?: { method?: string }) => {
      if (u.startsWith("/api/coach/remote/brief-templates")) return ok({ available: true, templates: [T] });
      if (init?.method === "POST") {
        calls.posts += 1;
        return post();
      }
      calls.reads += 1;
      // The first read is the panel's own stored-answers read on open: nothing stored yet.
      if (calls.reads === 1) return ok({ available: true, brief: null });
      const b = read();
      return b === null ? ok({ error: "x" }, 500) : ok({ available: true, brief: b });
    }));
    return calls;
  }
  const press = async () => {
    fireEvent.click(await screen.findByRole("button", { name: /Answer (from this call|again anyway)/ }));
    await new Promise((r) => setTimeout(r, 30));
  };

  it("the read shows the stored answers: they are shown and nothing is run again", async () => {
    const calls = serve(() => Promise.reject(new TypeError("Failed to fetch")), () => ANSWERS);
    render(<CustomBriefs sessionId="s1" />);
    await press();
    expect(await screen.findByText("Ten.")).toBeTruthy();
    expect(calls.posts).toBe(1);
  });

  // The custom-brief route takes a run claim (review round 49), so a 504 holds the button until the claim goes stale.
  it("a gateway timeout and nothing stored: held until the run claim goes stale, then Answer again anyway runs it once", async () => {
    let now = 1_000_000_000;
    const clock = vi.spyOn(Date, "now").mockImplementation(() => now);
    try {
      const calls = serve(() => ok({}, 504), () => undefined);
      render(<CustomBriefs sessionId="s1" />);
      await press();
      // The platform stopped it (review round 50): the stopped line, with when the button comes back.
      await screen.findByText(STOPPED);
      expect(screen.queryByText(/may still be running/)).toBeNull();
      expect((screen.getByRole("button", { name: "Answer from this call" }) as HTMLButtonElement).disabled).toBe(true);
      // Past the route's own time and margin, but not the claim's: still held.
      now += 60_000 + LOST_MARGIN_MS + 1_000;
      fireEvent.click(screen.getByRole("button", { name: "Check again" }));
      await new Promise((r) => setTimeout(r, 30));
      expect(screen.getByText(STOPPED)).toBeTruthy();
      now += claimStaleMs(60) - 60_000;
      fireEvent.click(screen.getByRole("button", { name: "Check again" }));
      expect((await screen.findByText(/so it probably did not run/)).textContent).toBe(
        "The server did not answer, and no answers were saved for this brief, so it probably did not run. Press Answer again anyway to run it.",
      );
      const again = screen.getByRole("button", { name: "Answer again anyway" }) as HTMLButtonElement;
      expect(again.disabled).toBe(false);
      await press();
      expect(calls.posts).toBe(2);
    } finally {
      clock.mockRestore();
    }
  });

  // Another press's run holds the claim (fixer 34 follow-up, review round 50): nothing was paid, so the button is held.
  it("a 409 building: held with the route's sentence, then freed with nothing run twice", async () => {
    let now = 1_000_000_000;
    const clock = vi.spyOn(Date, "now").mockImplementation(() => now);
    try {
      const calls = serve(() => ok({ error: "This is still being worked on. Check again in a minute.", building: true }, 409), () => undefined);
      render(<CustomBriefs sessionId="s1" />);
      await press();
      const line = await screen.findByText("This is still being worked on. Check again in a minute.");
      expect(line.closest("[role=status]")).toBeTruthy();
      expect((screen.getByRole("button", { name: "Answer from this call" }) as HTMLButtonElement).disabled).toBe(true);
      now += 60_000 + LOST_MARGIN_MS + 1_000;
      fireEvent.click(screen.getByRole("button", { name: "Check again" }));
      expect(await screen.findByText("Nothing new has been saved yet. You can run it again; if the earlier run is still going, you will be told, and nothing is run twice.")).toBeTruthy();
      expect(screen.queryByText(/The server did not answer/)).toBeNull();
      expect(calls.posts).toBe(1);
      expect((screen.getByRole("button", { name: "Answer again anyway" }) as HTMLButtonElement).disabled).toBe(false);
    } finally {
      clock.mockRestore();
    }
  });

  it("a 409 building whose read fails: held behind Try again with the busy sentence", async () => {
    serve(() => ok({ error: "This is still being worked on. Check again in a minute.", building: true }, 409), () => null);
    render(<CustomBriefs sessionId="s1" />);
    await press();
    expect(await screen.findByText(/Couldn't check whether the run already going has saved anything/)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Answer from this call" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("no answer and nothing stored yet: it may still be running, the button waits, and Check again only reads", async () => {
    const calls = serve(() => Promise.reject(new TypeError("Failed to fetch")), () => undefined);
    render(<CustomBriefs sessionId="s1" />);
    await press();
    const line = await screen.findByText(/may still be running/);
    expect(line.closest("[role=status]")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Answer from this call" }) as HTMLButtonElement).disabled).toBe(true);
    const reads = calls.reads;
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    await new Promise((r) => setTimeout(r, 30));
    expect(calls.reads).toBe(reads + 1);
    expect(calls.posts).toBe(1);
  });

  it("the read fails: the button waits, Try again only reads, and a second failure says it still did not load", async () => {
    const calls = serve(() => Promise.reject(new TypeError("Failed to fetch")), () => null);
    render(<CustomBriefs sessionId="s1" />);
    await press();
    const line = await screen.findByRole("alert");
    expect(line.textContent).toContain("could not be read. Use Try again to read them before running it again, so it is not run twice.");
    expect((screen.getByRole("button", { name: "Answer from this call" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await new Promise((r) => setTimeout(r, 30));
    expect(calls.posts).toBe(1);
    expect(screen.getByRole("alert").textContent).toContain("It still did not load.");
  });

  // Review round 50: a held run is kept in this tab per call and template, so a reload inside the hold keeps the button
  // off with its line.
  describe("a reload inside the hold", () => {
    it("a stopped run is held again with the stopped line, and nothing is run", async () => {
      const calls = serve(() => ok({}, 504), () => undefined);
      render(<CustomBriefs sessionId="s1" />);
      await press();
      await screen.findByText(STOPPED);
      cleanup();
      calls.reads = 0; // the reload's own stored-answers read shows nothing stored
      render(<CustomBriefs sessionId="s1" />);
      expect(await screen.findByText(STOPPED)).toBeTruthy();
      expect((screen.getByRole("button", { name: "Answer from this call" }) as HTMLButtonElement).disabled).toBe(true);
      expect(calls.posts).toBe(1);
    });
    it("a stopped run whose answers are stored by the reload shows them and is not held", async () => {
      serve(() => ok({}, 504), () => undefined);
      render(<CustomBriefs sessionId="s1" />);
      await press();
      await screen.findByText(STOPPED);
      cleanup();
      // The reload's own stored-answers read shows the answers the stopped run stored.
      const stored = serve(() => ok({}, 504), () => ANSWERS);
      stored.reads = 1;
      render(<CustomBriefs sessionId="s1" />);
      expect(await screen.findByText("Ten.")).toBeTruthy();
      expect(screen.queryByText(STOPPED)).toBeNull();
      expect(window.sessionStorage.length).toBe(0);
    });
    it("a busy run is held again with the busy line, not as one that did not answer", async () => {
      const BUSY = "This is still being worked on. Check again in a minute.";
      const calls = serve(() => ok({ error: BUSY, building: true }, 409), () => undefined);
      render(<CustomBriefs sessionId="s1" />);
      await press();
      await screen.findByText(BUSY);
      cleanup();
      calls.reads = 0;
      render(<CustomBriefs sessionId="s1" />);
      expect(await screen.findByText(BUSY)).toBeTruthy();
      expect(screen.queryByText(/may still be running/)).toBeNull();
      expect((screen.getByRole("button", { name: "Answer from this call" }) as HTMLButtonElement).disabled).toBe(true);
      expect(calls.posts).toBe(1);
    });
  });
});
