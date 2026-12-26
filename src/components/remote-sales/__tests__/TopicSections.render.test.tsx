// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within, act } from "@testing-library/react";
import { TopicSections, TOPIC_SECTIONS_MAX_S } from "../TopicSections";
import { claimStaleMs, LOST_MARGIN_MS } from "@/lib/http/lostAnswer";
import { maxDuration as routeMaxDuration } from "@/app/api/coach/remote/[id]/topic-sections/route";

/** Topic sections on the call page: nothing runs until asked; each section plays the call from where it starts. */
afterEach(() => {
  // Holds are kept in this tab's sessionStorage (review round 50): each test starts with none.
  window.sessionStorage.clear();
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
const SECTIONS = [{ label: "Introductions", fromSeq: 1, toSeq: 4, startMs: 0, endMs: 30_000, share: 0.4 }, { label: "Pricing", fromSeq: 5, toSeq: 10, startMs: 95_000, endMs: 200_000, share: 0.6 }];

describe("TopicSections", () => {
  it("asks before the AI read, then shows the sections; a section seeks the call", async () => {
    const posts: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        posts.push("run");
        return new Response(JSON.stringify({ sections: SECTIONS, lines: 10, of: 10 }));
      }
      return new Response(JSON.stringify({ sections: null, hasTranscript: true }));
    }));
    const onSeek = vi.fn();
    render(<TopicSections sessionId="s1" onSeek={onSeek} />);
    fireEvent.click(await screen.findByRole("button", { name: /Show topic sections/ }));
    expect(posts).toEqual(["run"]);
    fireEvent.click(await screen.findByRole("button", { name: /Pricing/ }));
    expect(onSeek).toHaveBeenCalledWith(95);
    expect(screen.getByText("60%")).toBeTruthy();
  });
  it("0484: a renamed topic shows its title and the AI's label; a manager renames it for every call", async () => {
    const posts: unknown[] = [];
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        posts.push([u, JSON.parse(String(init.body))]);
        return new Response(JSON.stringify({ ok: true }));
      }
      return new Response(JSON.stringify({ sections: [{ ...SECTIONS[1], label: "Commercials", aiLabel: "Pricing" }, { ...SECTIONS[0], aiLabel: "Introductions" }], lines: 10, of: 10, hasTranscript: true, canRename: true }));
    }));
    render(<TopicSections sessionId="s1" />);
    expect(await screen.findByText("Commercials")).toBeTruthy();
    expect(screen.getByText("AI: Pricing")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Rename the topic Introductions" }));
    fireEvent.change(screen.getByRole("textbox", { name: "New title for Introductions" }), { target: { value: "Rapport" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(posts).toEqual([["/api/coach/remote/topic-titles", { aiLabel: "Introductions", title: "Rapport" }]]));
  });
  it("someone who isn't a manager sees no Rename", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ sections: [{ ...SECTIONS[0], aiLabel: "Introductions" }], lines: 10, of: 10, hasTranscript: true, canRename: false }))));
    render(<TopicSections sessionId="s1" />);
    expect(await screen.findByText("Introductions")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Rename/ })).toBeNull();
  });
  it("C-CI-16: each section lists its outline points; a section stored before points shows none", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ sections: [{ ...SECTIONS[0], points: ["Asked how renewals work today", "Agreed to a demo"] }, SECTIONS[1]], lines: 10, of: 10, hasTranscript: true, canRename: false }))));
    render(<TopicSections sessionId="s1" />);
    const list = await screen.findByRole("list", { name: "What Introductions covered" });
    expect(list.textContent).toContain("Asked how renewals work today");
    expect(list.textContent).toContain("Agreed to a demo");
    expect(screen.queryByRole("list", { name: "What Pricing covered" })).toBeNull();
  });
  it("no transcript yet: nothing shown", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ sections: null, hasTranscript: false }))));
    const { container } = render(<TopicSections sessionId="s1" />);
    await new Promise((r) => setTimeout(r, 0));
    expect(container.textContent).toBe("");
  });

  // Sweep 2026-12-25: a split is one paid AI read and the route has no guard against a second run, which takes up to its
  // maxDuration. After no answer, Show topic sections waits until a read settles whether the first one ran.
  const lostSplit = (opts: { reads: (n: number) => "none" | "sections" | "fail"; post?: () => Response | never }) => {
    const st = { reads: 0, posts: 0 };
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        st.posts += 1;
        if (opts.post) return opts.post();
        throw new TypeError("Failed to fetch");
      }
      st.reads += 1;
      const r = st.reads === 1 ? "none" : opts.reads(st.reads);
      if (r === "fail") throw new TypeError("Failed to fetch");
      return new Response(JSON.stringify({ sections: r === "sections" ? SECTIONS : null, lines: 10, of: 10, hasTranscript: true }));
    }));
    return st;
  };
  const show = () => screen.getByRole("button", { name: /Show topic sections/ }) as HTMLButtonElement;

  // Review round 43: two presses before the screen redraws still start one split (the ref, not only disabled).
  it("two presses on Show topic sections before a redraw start one split", async () => {
    const st = lostSplit({ reads: () => "sections", post: () => new Response(JSON.stringify({ sections: SECTIONS, lines: 10, of: 10 })) });
    render(<TopicSections sessionId="s1" />);
    const b = await screen.findByRole("button", { name: /Show topic sections/ });
    act(() => {
      b.click();
      b.click();
    });
    expect(await screen.findByText("Pricing")).toBeTruthy();
    expect(st.posts).toBe(1);
  });
  it("a split with no answer whose re-read shows the sections: says it was split and shows them", async () => {
    const st = lostSplit({ reads: () => "sections" });
    render(<TopicSections sessionId="s1" />);
    fireEvent.click(await screen.findByRole("button", { name: /Show topic sections/ }));
    const line = await screen.findByText("The server did not answer, but the call was split: its sections are below.");
    expect(line.getAttribute("role")).toBe("status");
    expect(screen.getByText("Pricing")).toBeTruthy();
    expect(st.posts).toBe(1);
  });

  it("a split with no answer whose re-read shows none yet: Show topic sections waits, and Check again only reads", async () => {
    const st = lostSplit({ reads: () => "none" });
    render(<TopicSections sessionId="s1" />);
    fireEvent.click(await screen.findByRole("button", { name: /Show topic sections/ }));
    const line = (await screen.findByText(/the split may still be running/)).closest("[role]") as HTMLElement;
    expect(line.getAttribute("role")).toBe("status");
    expect(show().disabled).toBe(true);
    expect(show().textContent).not.toMatch(/again anyway/);
    fireEvent.click(show());
    const reads = st.reads;
    fireEvent.click(within(line).getByRole("button", { name: "Check again" }));
    await waitFor(() => expect(line.textContent).toMatch(/Nothing new yet\./));
    expect(st.reads).toBe(reads + 1);
    expect(st.posts).toBe(1);
    expect(show().disabled).toBe(true);
  });

  it("a Check again whose read fails turns the line into a failure with Try again, never \"Nothing new yet\"", async () => {
    let fail = false;
    const st = lostSplit({ reads: () => (fail ? "fail" : "none") });
    render(<TopicSections sessionId="s1" />);
    fireEvent.click(await screen.findByRole("button", { name: /Show topic sections/ }));
    const line = (await screen.findByText(/the split may still be running/)).closest("[role]") as HTMLElement;
    fail = true;
    fireEvent.click(within(line).getByRole("button", { name: "Check again" }));
    const failed = (await screen.findByText(/its sections could not be read again/)).closest("[role]") as HTMLElement;
    expect(failed.getAttribute("role")).toBe("alert");
    expect(screen.queryByText(/Nothing new yet/)).toBeNull();
    expect(show().disabled).toBe(true);
    expect(st.posts).toBe(1);
  });

  it("once the split's time is up, a read that shows none offers Show topic sections again anyway, which splits once more", async () => {
    const st = lostSplit({ reads: () => "none" });
    const t0 = Date.now();
    render(<TopicSections sessionId="s1" />);
    fireEvent.click(await screen.findByRole("button", { name: /Show topic sections/ }));
    const line = (await screen.findByText(/the split may still be running/)).closest("[role]") as HTMLElement;
    vi.spyOn(Date, "now").mockReturnValue(t0 + (TOPIC_SECTIONS_MAX_S * 1000) + LOST_MARGIN_MS + 1000);
    fireEvent.click(within(line).getByRole("button", { name: "Check again" }));
    const again = (await screen.findByRole("button", { name: "Show topic sections again anyway" })) as HTMLButtonElement;
    expect(screen.getByText(/the sections read just now show none, so the split probably did not run/).getAttribute("role")).toBe("status");
    expect(again.disabled).toBe(false);
    fireEvent.click(again);
    fireEvent.click(again);
    await waitFor(() => expect(st.posts).toBe(2));
    await screen.findByText(/the split may still be running|probably did not run/);
    expect(st.posts).toBe(2);
  });

  // Another press's split holds the claim (fixer 34 follow-up, review round 50): nothing was paid, so the button is held.
  const BUSY = () => new Response(JSON.stringify({ error: "This is still being worked on. Check again in a minute.", building: true }), { status: 409 });
  it("a 409 building: held with the route's sentence; when that split's sections arrive they show, and nothing splits twice", async () => {
    const st = lostSplit({ reads: (n) => (n === 2 ? "none" : "sections"), post: BUSY });
    render(<TopicSections sessionId="s1" />);
    fireEvent.click(await screen.findByRole("button", { name: /Show topic sections/ }));
    const line = (await screen.findByText("This is still being worked on. Check again in a minute.")).closest("[role]") as HTMLElement;
    expect(line.getAttribute("role")).toBe("status");
    expect(show().disabled).toBe(true);
    expect(screen.queryByRole("alert")).toBeNull();
    fireEvent.click(within(line).getByRole("button", { name: "Check again" }));
    expect(await screen.findByText("The split that was already running has finished: its sections are below.")).toBeTruthy();
    expect(screen.getByText("Pricing")).toBeTruthy();
    expect(st.posts).toBe(1);
  });
  it("a 409 building with nothing after its time: freed with the busy sentence, not \"the server did not answer\"", async () => {
    lostSplit({ reads: () => "none", post: BUSY });
    const t0 = Date.now();
    render(<TopicSections sessionId="s1" />);
    fireEvent.click(await screen.findByRole("button", { name: /Show topic sections/ }));
    const line = (await screen.findByText("This is still being worked on. Check again in a minute.")).closest("[role]") as HTMLElement;
    vi.spyOn(Date, "now").mockReturnValue(t0 + TOPIC_SECTIONS_MAX_S * 1000 + LOST_MARGIN_MS + 1000);
    fireEvent.click(within(line).getByRole("button", { name: "Check again" }));
    expect(await screen.findByText("Nothing new has been saved yet. You can run it again; if the earlier run is still going, you will be told, and nothing is run twice.")).toBeTruthy();
    expect(screen.queryByText(/The server did not answer/)).toBeNull();
    expect(show().disabled).toBe(false);
  });
  it("a 409 building whose read fails: held behind Try again with the busy sentence", async () => {
    lostSplit({ reads: () => "fail", post: BUSY });
    render(<TopicSections sessionId="s1" />);
    fireEvent.click(await screen.findByRole("button", { name: /Show topic sections/ }));
    expect(await screen.findByText(/Couldn't check whether the run already going has saved anything/)).toBeTruthy();
    expect(show().disabled).toBe(true);
  });

  const STOPPED = /^The split stopped before it finished, so Show topic sections stays off until the server has let go of that run, and nothing is paid for twice\. It comes back /;
  // The topic-sections route takes a run claim (review round 49), so a 504 holds the button until the claim goes stale.
  it("a gateway timeout (the platform stopped the split) and no sections: held until the run claim goes stale, then again anyway", async () => {
    let now = 1_000_000_000;
    const clock = vi.spyOn(Date, "now").mockImplementation(() => now);
    try {
      lostSplit({ reads: () => "none", post: () => new Response("<html>timeout</html>", { status: 504 }) });
      render(<TopicSections sessionId="s1" />);
      fireEvent.click(await screen.findByRole("button", { name: /Show topic sections/ }));
      // The platform stopped it (review round 50): the stopped line, with when the button comes back.
      const line = (await screen.findByText(STOPPED)).closest("[role]") as HTMLElement;
      expect(screen.queryByText(/the split may still be running/)).toBeNull();
      expect(show().disabled).toBe(true);
      // Past the route's own time and margin, but not the claim's: still held.
      now += TOPIC_SECTIONS_MAX_S * 1000 + LOST_MARGIN_MS + 1_000;
      fireEvent.click(within(line).getByRole("button", { name: "Check again" }));
      await waitFor(() => expect(line.textContent).toMatch(/Nothing new yet\./));
      expect(screen.queryByRole("button", { name: "Show topic sections again anyway" })).toBeNull();
      now += claimStaleMs(TOPIC_SECTIONS_MAX_S) - TOPIC_SECTIONS_MAX_S * 1000;
      fireEvent.click(within(line).getByRole("button", { name: "Check again" }));
      expect(await screen.findByRole("button", { name: "Show topic sections again anyway" })).toBeTruthy();
    } finally {
      clock.mockRestore();
    }
  });

  it("a split with no answer whose re-read fails: Show topic sections waits; Try again only reads, says so when it fails again, then settles", async () => {
    let fail = true;
    const st = lostSplit({ reads: () => (fail ? "fail" : "sections") });
    render(<TopicSections sessionId="s1" />);
    fireEvent.click(await screen.findByRole("button", { name: /Show topic sections/ }));
    const line = (await screen.findByText(/its sections could not be read again\. Show topic sections waits until Try again reads them/)).closest("[role]") as HTMLElement;
    expect(line.getAttribute("role")).toBe("alert");
    expect(show().disabled).toBe(true);
    expect(screen.getByText(/Split this call by what was discussed/)).toBeTruthy();
    // One Try again: the refresh notice says the same and stands aside while this line is on screen.
    expect(screen.getAllByRole("button", { name: "Try again" })).toHaveLength(1);
    expect(screen.queryByText(/The last refresh of the topic sections did not finish/)).toBeNull();
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(line.textContent).toMatch(/It still did not load\./));
    expect(st.posts).toBe(1);
    fail = false;
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("The server did not answer, but the call was split: its sections are below.")).toBeTruthy();
    expect(screen.getByText("Pricing")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    expect(st.posts).toBe(1);
  });

  it("a refused split is announced as an alert, and the button stays free", async () => {
    lostSplit({ reads: () => "none", post: () => new Response(JSON.stringify({ error: "This call's transcript is too short to split into topics." }), { status: 409 }) });
    render(<TopicSections sessionId="s1" />);
    fireEvent.click(await screen.findByRole("button", { name: /Show topic sections/ }));
    expect((await screen.findByText("This call's transcript is too short to split into topics.")).getAttribute("role")).toBe("alert");
    expect(show().disabled).toBe(false);
  });

  // Cross-exam round 43, mutant 39: the refresh notice's Try again says so when its read fails again.
  it("the refresh notice's Try again says so when its read fails again", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
      if (init?.method === "POST") return new Response(JSON.stringify({ ok: true }));
      reads += 1;
      if (reads > 1) throw new TypeError("Failed to fetch");
      return new Response(JSON.stringify({ sections: [{ ...SECTIONS[0], aiLabel: "Introductions" }], lines: 10, of: 10, hasTranscript: true, canRename: true }));
    }));
    render(<TopicSections sessionId="s1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Rename the topic Introductions" }));
    fireEvent.change(screen.getByRole("textbox", { name: "New title for Introductions" }), { target: { value: "Rapport" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    const line = (await screen.findByText(/The last refresh of the topic sections did not finish/)).closest("[role]") as HTMLElement;
    expect(line.getAttribute("role")).toBe("alert");
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(line.textContent).toMatch(/It still did not load\./));
    expect(screen.getByText("Introductions")).toBeTruthy();
  });

  // Review round 50 (cross-exam B8): a new press clears the busy sentence of the last one.
  it("a busy press, then after its time a press with no answer, says the split may still be running, not the busy sentence", async () => {
    let n = 0;
    lostSplit({ reads: () => "none", post: () => (++n === 1 ? BUSY() : (() => { throw new TypeError("Failed to fetch"); })()) });
    const t0 = Date.now();
    render(<TopicSections sessionId="s1" />);
    fireEvent.click(await screen.findByRole("button", { name: /Show topic sections/ }));
    const line = (await screen.findByText("This is still being worked on. Check again in a minute.")).closest("[role]") as HTMLElement;
    vi.spyOn(Date, "now").mockReturnValue(t0 + TOPIC_SECTIONS_MAX_S * 1000 + LOST_MARGIN_MS + 1000);
    fireEvent.click(within(line).getByRole("button", { name: "Check again" }));
    fireEvent.click(await screen.findByRole("button", { name: "Show topic sections again anyway" }));
    expect(await screen.findByText(/the split may still be running/)).toBeTruthy();
    expect(screen.queryByText("This is still being worked on. Check again in a minute.")).toBeNull();
    expect(n).toBe(2);
  });

  // Review round 50: a stopped or busy split is kept in this tab, so a reload inside the hold keeps the button off with
  // the same line.
  it("a reload inside a stopped split's hold holds it again with the stopped line, and nothing splits", async () => {
    const st = lostSplit({ reads: () => "none", post: () => new Response("<html>timeout</html>", { status: 504 }) });
    render(<TopicSections sessionId="s1" />);
    fireEvent.click(await screen.findByRole("button", { name: /Show topic sections/ }));
    await screen.findByText(STOPPED);
    cleanup();
    render(<TopicSections sessionId="s1" />);
    expect(await screen.findByText(STOPPED)).toBeTruthy();
    expect(show().disabled).toBe(true);
    expect(st.posts).toBe(1);
  });
  it("a reload after the stopped split's sections landed shows them and holds nothing", async () => {
    let landed = false;
    lostSplit({ reads: () => (landed ? "sections" : "none"), post: () => new Response("<html>timeout</html>", { status: 504 }) });
    render(<TopicSections sessionId="s1" />);
    fireEvent.click(await screen.findByRole("button", { name: /Show topic sections/ }));
    await screen.findByText(STOPPED);
    cleanup();
    landed = true;
    render(<TopicSections sessionId="s1" />);
    expect(await screen.findByText("Pricing")).toBeTruthy();
    expect(screen.queryByText(STOPPED)).toBeNull();
    expect(screen.queryByText(/The server did not answer/)).toBeNull();
    expect(window.sessionStorage.length).toBe(0);
  });
  it("a reload inside a busy split's hold holds it again with the busy line, not as one that did not answer", async () => {
    const st = lostSplit({ reads: () => "none", post: BUSY });
    render(<TopicSections sessionId="s1" />);
    fireEvent.click(await screen.findByRole("button", { name: /Show topic sections/ }));
    await screen.findByText("This is still being worked on. Check again in a minute.");
    cleanup();
    render(<TopicSections sessionId="s1" />);
    expect(await screen.findByText("This is still being worked on. Check again in a minute.")).toBeTruthy();
    expect(screen.queryByText(/the split may still be running/)).toBeNull();
    expect(show().disabled).toBe(true);
    expect(st.posts).toBe(1);
  });

  it("the split's time is the route's maxDuration", () => {
    expect(TOPIC_SECTIONS_MAX_S).toBe(routeMaxDuration);
  });
});
