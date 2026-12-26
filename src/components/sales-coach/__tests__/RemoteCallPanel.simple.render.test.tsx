// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * The player in Macro Mode (General Sales Interface PDF; founder 2026-11-25 "the macro system did not follow the PDF"):
 * the picture's player — play, 15-second skips, speed, talk lanes — and nothing else. The full page keeps downloads,
 * clips and the stat tiles.
 */
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => true }));
vi.mock("@/lib/hooks/useCallMediaSession", () => ({ useCallMediaSession: () => {} }));
vi.mock("next/link", () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));
import { RemoteCallPanel } from "../RemoteCallPanel";

const WIRE = {
  remote: true,
  measurable: true,
  estimated: false,
  untimed: 0,
  stats: { talkRatioTime: 0.5, longestRepMonologueMs: 30_000, longestCustomerStoryMs: 20_000, interactivity: 5, patienceMs: 800, repQuestionsPerHour: 20 },
  lanes: { rep: [[0, 10_000]], customer: [[10_000, 20_000]], unknown: [] },
  averages: null,
  audioUrl: "https://example.test/a.mp3",
};
const stub = () =>
  vi.stubGlobal("fetch", vi.fn((url: string) => Promise.resolve({ ok: true, json: () => Promise.resolve(url.endsWith("/stats") ? WIRE : { trims: [] }) })));
afterEach(() => {
  // Holds are kept in this tab's sessionStorage (review round 49): each test starts with none.
  window.sessionStorage.clear();
  cleanup();
  vi.unstubAllGlobals();
});

describe("RemoteCallPanel", () => {
  it("simple: play, 15-second skips, speed and talk lanes — no downloads, clips or stat tiles (even for a manager)", async () => {
    stub();
    render(<RemoteCallPanel sessionId="s1" simple />);
    expect(await screen.findByRole("button", { name: "Back 15 seconds" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Forward 15 seconds" })).toBeTruthy();
    expect(screen.getByRole("group", { name: "Speed" })).toBeTruthy();
    expect(screen.getByLabelText("Talk-time lanes")).toBeTruthy();
    expect(screen.queryByText(/Download transcript/)).toBeNull();
    expect(screen.queryByText(/Start a clip/)).toBeNull();
    expect(screen.queryByText(/Save call/)).toBeNull();
    expect(screen.queryByText("Longest monologue")).toBeNull();
  });

  it("full page: everything stays", async () => {
    stub();
    render(<RemoteCallPanel sessionId="s1" />);
    expect(await screen.findByRole("button", { name: "Back 10 seconds" })).toBeTruthy();
    expect(screen.getByText(/Download transcript/)).toBeTruthy();
    expect(screen.getByText(/Start a clip/)).toBeTruthy();
    expect(screen.getByText("Longest monologue")).toBeTruthy();
  });
});

describe("RemoteCallPanel — team and top norms (C-CI-72)", () => {
  it("each tile shows the team's and the top performers' average when the route has them; none when withheld", async () => {
    const norms = { team: { talkRatioTime: 0.45, interactivity: 6 }, top: { talkRatioTime: 0.38 } as Record<string, number>, teamReps: 6, topReps: 2 };
    vi.stubGlobal("fetch", vi.fn((url: string) => Promise.resolve({ ok: true, json: () => Promise.resolve(url === "/api/coach/remote/team-norms" ? norms : url.endsWith("/stats") ? WIRE : { trims: [] }) })));
    render(<RemoteCallPanel sessionId="s1" />);
    expect(await screen.findByText("team 45% · top 38%")).toBeTruthy();
    expect(screen.getByText("team 6")).toBeTruthy();
    expect(screen.getByText(/never anyone by name/)).toBeTruthy();
    cleanup();
    vi.stubGlobal("fetch", vi.fn((url: string) => Promise.resolve({ ok: true, json: () => Promise.resolve(url === "/api/coach/remote/team-norms" ? { team: null, top: null } : url.endsWith("/stats") ? WIRE : { trims: [] }) })));
    render(<RemoteCallPanel sessionId="s1" />);
    expect(await screen.findByText("Longest monologue")).toBeTruthy();
    expect(screen.queryByText(/^team /)).toBeNull();
    expect(screen.queryByText(/never anyone by name/)).toBeNull();
  });
});

describe("RemoteCallPanel — saving to a folder (F12.6 / F9.16)", () => {
  it("Listen later saves to your 'Listen later' folder; Save call sends the folder and note typed", async () => {
    const posts: unknown[] = [];
    vi.stubGlobal("fetch", vi.fn((url: string, init?: { method?: string; body?: string }) => {
      if (init?.method === "POST" && url === "/api/coach/remote/library") {
        posts.push(JSON.parse(init.body!));
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ item: { id: "i1" } }) });
      }
      if (url.startsWith("/api/coach/remote/library?")) return Promise.resolve({ ok: true, json: () => Promise.resolve({ folders: [{ name: "Objections" }] }) });
      return Promise.resolve({ ok: true, json: () => Promise.resolve(url.endsWith("/stats") ? WIRE : { trims: [] }) });
    }));
    render(<RemoteCallPanel sessionId="s1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Listen later" }));
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]).toMatchObject({ action: "add", scope: "mine", sessionId: "s1", folderName: "Listen later" });
    expect(await screen.findByText(/Added to “Listen later”/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Folder"), { target: { value: "Objections" } });
    fireEvent.change(screen.getByLabelText("Note"), { target: { value: "great reframe at 3:10" } });
    fireEvent.click(screen.getByRole("button", { name: /Save call to Mine/ }));
    await waitFor(() => expect(posts).toHaveLength(2));
    expect(posts[1]).toMatchObject({ scope: "mine", folderName: "Objections", note: "great reframe at 3:10" });
  });
});

describe("RemoteCallPanel — saving a call coached without the rubric (supervisor 2026-12-20)", () => {
  it("the company save says the team can't hear it, even when no approval is pending (the rep's own call)", async () => {
    vi.stubGlobal("fetch", vi.fn((url: string, init?: { method?: string }) => {
      if (init?.method === "POST" && url === "/api/coach/remote/library") {
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ item: { id: "i1" }, needsApproval: false, notRubric: true, teamCantHear: true }) });
      }
      if (url.startsWith("/api/coach/remote/library?")) return Promise.resolve({ ok: true, json: () => Promise.resolve({ folders: [] }) });
      return Promise.resolve({ ok: true, json: () => Promise.resolve(url.endsWith("/stats") ? WIRE : { trims: [] }) });
    }));
    render(<RemoteCallPanel sessionId="s1" />);
    fireEvent.click(await screen.findByRole("button", { name: /Save call to Company/ }));
    expect(await screen.findByText(/coached without the rubric, so it can't be approved as a team example\. Only the rep and their managers can hear it/)).toBeTruthy();
  });
});

describe("RemoteCallPanel — who led (C-CI-110)", () => {
  it("says who led and on what evidence on the full page, not in Macro Mode", async () => {
    const withLead = { ...WIRE, lead: { lead: "customer", repQuestions: 2, customerQuestions: 5, repShare: 0.4, repLongestMs: 20_000, customerLongestMs: 75_000 } };
    vi.stubGlobal("fetch", vi.fn((url: string) => Promise.resolve({ ok: true, json: () => Promise.resolve(url.endsWith("/stats") ? withLead : { trims: [] }) })));
    render(<RemoteCallPanel sessionId="s1" />);
    expect(await screen.findByText(/The customer led this conversation: the rep asked 2 of 7 questions, the rep spoke 40% of the time, and the longest turn was the customer's \(1 min 15 s\)/)).toBeTruthy();
    cleanup();
    vi.stubGlobal("fetch", vi.fn((url: string) => Promise.resolve({ ok: true, json: () => Promise.resolve(url.endsWith("/stats") ? withLead : { trims: [] }) })));
    render(<RemoteCallPanel sessionId="s1" simple />);
    await screen.findByRole("button", { name: "Back 15 seconds" });
    expect(screen.queryByText(/led this conversation/)).toBeNull();
  });
});

describe("RemoteCallPanel — questions asked (F9.6)", () => {
  it("lists the rep's questions with their times on the full page, and not in Macro Mode", async () => {
    const withQ = { ...WIRE, questions: [{ atMs: 65_000, text: "What's driving the change this quarter?" }] };
    vi.stubGlobal("fetch", vi.fn((url: string) => Promise.resolve({ ok: true, json: () => Promise.resolve(url.endsWith("/stats") ? withQ : { trims: [] }) })));
    render(<RemoteCallPanel sessionId="s1" />);
    expect(await screen.findByText("Questions asked by the rep (1)")).toBeTruthy();
    const q = screen.getByRole("button", { name: /What's driving the change this quarter\?/ });
    expect(q.textContent).toContain("1:05");
    cleanup();
    vi.stubGlobal("fetch", vi.fn((url: string) => Promise.resolve({ ok: true, json: () => Promise.resolve(url.endsWith("/stats") ? withQ : { trims: [] }) })));
    render(<RemoteCallPanel sessionId="s1" simple />);
    await screen.findByRole("button", { name: "Back 15 seconds" });
    expect(screen.queryByText(/Questions asked by the rep/)).toBeNull();
  });
  it("lists the customer's questions beside the rep's, each playable from its time (C-CI-26)", async () => {
    const withBoth = { ...WIRE, questions: [{ atMs: 65_000, text: "What's driving the change this quarter?" }], customerQuestions: [{ atMs: 125_000, text: "How long does setup take?" }] };
    vi.stubGlobal("fetch", vi.fn((url: string) => Promise.resolve({ ok: true, json: () => Promise.resolve(url.endsWith("/stats") ? withBoth : { trims: [] }) })));
    render(<RemoteCallPanel sessionId="s1" />);
    expect(await screen.findByText("Questions asked by the customer (1)")).toBeTruthy();
    expect(screen.getByRole("button", { name: /How long does setup take\?/ }).textContent).toContain("2:05");
    expect(screen.getByText("Questions asked by the rep (1)")).toBeTruthy();
  });
  it("with no recording, the questions read as text and say why they can't play — no dead buttons", async () => {
    const noAudio = { ...WIRE, audioUrl: null, questions: [{ atMs: 65_000, text: "What's driving the change this quarter?" }] };
    vi.stubGlobal("fetch", vi.fn((url: string) => Promise.resolve({ ok: true, json: () => Promise.resolve(url.endsWith("/stats") ? noAudio : { trims: [] }) })));
    render(<RemoteCallPanel sessionId="s1" />);
    expect(await screen.findByText("Questions asked by the rep (1)")).toBeTruthy();
    expect(screen.getByText(/What's driving the change this quarter\?/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /What's driving the change/ })).toBeNull();
    expect(screen.getByText("This call has no recording, so these can't be played.")).toBeTruthy();
  });
});

describe("RemoteCallPanel — filler words (F9.6, 2026-11-26)", () => {
  it("shows the rep's filler count and rate, each moment playing from its time, with the transcript caveat; not in Macro Mode", async () => {
    const withF = { ...WIRE, fillers: { moments: [{ atMs: 125_000, count: 2, text: "Um, so, uh, the plan" }], total: 2, perRepMinute: 1.5 } };
    vi.stubGlobal("fetch", vi.fn((url: string) => Promise.resolve({ ok: true, json: () => Promise.resolve(url.endsWith("/stats") ? withF : { trims: [] }) })));
    render(<RemoteCallPanel sessionId="s1" />);
    expect(await screen.findByText("Filler words by the rep (2 · 1.5 per minute of the rep's talk)")).toBeTruthy();
    expect(screen.getByText(/speech-to-text may miss some/)).toBeTruthy();
    expect(screen.getByRole("button", { name: /Um, so, uh, the plan/ }).textContent).toContain("2:05");
    cleanup();
    vi.stubGlobal("fetch", vi.fn((url: string) => Promise.resolve({ ok: true, json: () => Promise.resolve(url.endsWith("/stats") ? withF : { trims: [] }) })));
    render(<RemoteCallPanel sessionId="s1" simple />);
    await screen.findByRole("button", { name: "Back 15 seconds" });
    expect(screen.queryByText(/Filler words by the rep/)).toBeNull();
  });
});

describe("RemoteCallPanel — trims are a privacy promise (fails closed)", () => {
  it("no player when the cut sections can't be read; it says why", async () => {
    vi.stubGlobal("fetch", vi.fn((url: string) => Promise.resolve(url.endsWith("/trim") ? { ok: false, status: 500, json: () => Promise.resolve({}) } : { ok: true, json: () => Promise.resolve(url.endsWith("/stats") ? WIRE : {}) })));
    const { container } = render(<RemoteCallPanel sessionId="s1" />);
    expect(await screen.findByText(/won't play until it can/)).toBeTruthy();
    expect(container.querySelector("audio")).toBeNull();
  });
  it("the player appears once the trims are known", async () => {
    stub();
    const { container } = render(<RemoteCallPanel sessionId="s1" />);
    await screen.findByRole("button", { name: "Back 10 seconds" });
    expect(container.querySelector("audio")?.getAttribute("src")).toBe("https://example.test/a.mp3");
    expect(screen.queryByText(/won't play until it can/)).toBeNull();
  });
});

describe("RemoteCallPanel — objections on the call (C-CI-100)", () => {
  const OBJ = { state: "read", items: [{ type: "price", label: "Price", handled: false, atMs: 65_000 }, { type: "timing", label: "Timing", handled: true, atMs: null }] };
  const serve = (stats: unknown) => vi.stubGlobal("fetch", vi.fn((url: string) => Promise.resolve({ ok: true, json: () => Promise.resolve(url.endsWith("/stats") ? stats : url.endsWith("/objections") ? OBJ : { trims: [] }) })));
  it("lists each objection with handled or not; a timed one plays from its moment", async () => {
    serve(WIRE);
    render(<RemoteCallPanel sessionId="s1" />);
    expect(await screen.findByText("Objections on this call (2, 1 not handled)")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Price/ }).textContent).toContain("1:05");
    expect(screen.queryByRole("button", { name: /Timing/ })).toBeNull(); // no time: text, not a dead button
  });
  it("not in Macro Mode", async () => {
    serve(WIRE);
    render(<RemoteCallPanel sessionId="s1" simple />);
    await screen.findByRole("button", { name: "Back 15 seconds" });
    expect(screen.queryByText(/Objections on this call/)).toBeNull();
  });
});

describe("RemoteCallPanel — talking speed (C-CI-64)", () => {
  it("shows the call's words per minute with the rep's own average, and a dash with the reason when it couldn't be measured", async () => {
    const withWpm = { ...WIRE, stats: { ...WIRE.stats, repWpm: 142 }, averages: { repWpm: 131.4, sessions: 4 } };
    vi.stubGlobal("fetch", vi.fn((url: string) => Promise.resolve({ ok: true, json: () => Promise.resolve(url.endsWith("/stats") ? withWpm : { trims: [] }) })));
    render(<RemoteCallPanel sessionId="s1" />);
    const label = await screen.findByText("Talking speed (wpm)");
    const tile = label.parentElement!;
    expect(tile.textContent).toContain("142");
    expect(tile.textContent).toContain("your avg 131");
    cleanup();
    stub();
    render(<RemoteCallPanel sessionId="s1" />);
    const none = (await screen.findByText("Talking speed (wpm)")).parentElement!;
    expect(none.textContent).toContain("—");
    expect(none.getAttribute("title")).toMatch(/Fewer than three/);
  });
});

describe("RemoteCallPanel — tracker mentions on the timeline (C-CI-108)", () => {
  const HITS = { hits: [
    { trackerId: "t1", name: "Competitors", atMs: 5_000, speaker: "customer", matched: "Acme" },
    { trackerId: "t2", name: "Pricing", atMs: 15_000, speaker: "rep", matched: "discount" },
    { trackerId: "t3", name: "Old", atMs: null, speaker: "rep", matched: "x" },
  ] };
  const stubHits = () =>
    vi.stubGlobal("fetch", vi.fn((url: string) => Promise.resolve({ ok: true, json: () => Promise.resolve(url.endsWith("/stats") ? WIRE : url.endsWith("/tracker-hits") ? HITS : { trims: [] }) })));

  it("places each timed hit in the speaker's lane colour; an untimed hit isn't placed", async () => {
    stubHits();
    render(<RemoteCallPanel sessionId="s1" />);
    const lane = await screen.findByRole("group", { name: "Tracker mentions on the timeline" });
    const marks = lane.querySelectorAll("button");
    expect(marks).toHaveLength(2);
    const comp = screen.getByRole("button", { name: "Competitors at 0:05, Customer: Acme" });
    expect(comp.className).toContain("bg-emerald-500");
    expect(comp.getAttribute("style")).toContain("left: 25%");
    expect(screen.getByRole("button", { name: "Pricing at 0:15, You: discount" }).className).toContain("bg-ember-400");
  });

  it("the simple player has no tracker lane, and a call with no hits shows none", async () => {
    stubHits();
    render(<RemoteCallPanel sessionId="s1" simple />);
    await screen.findByLabelText("Talk-time lanes");
    expect(screen.queryByRole("group", { name: "Tracker mentions on the timeline" })).toBeNull();
    cleanup();
    stub();
    render(<RemoteCallPanel sessionId="s1" />);
    await screen.findByText("Longest monologue");
    expect(screen.queryByRole("group", { name: "Tracker mentions on the timeline" })).toBeNull();
  });
});

describe("RemoteCallPanel — Coaching (Coaching mode edits 2026-12-20)", () => {
  it("Save call to Mine / Company are kept, folded with clip, folder and note, closed until opened", async () => {
    stub();
    render(<RemoteCallPanel sessionId="s1" coaching />);
    const fold = await screen.findByRole("button", { name: "Save, clip, folder and note" });
    expect(fold.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("button", { name: /Save call to Mine/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Save call to Company/ })).toBeNull();
    expect(screen.getByRole("button", { name: /Download transcript/ })).toBeTruthy();
    fireEvent.click(fold);
    expect(screen.getByRole("button", { name: /Save call to Mine/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Save call to Company/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Listen later" })).toBeTruthy();
  });
});
