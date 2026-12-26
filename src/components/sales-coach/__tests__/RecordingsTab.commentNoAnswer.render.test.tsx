// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, configure, within } from "@testing-library/react";
import RecordingsTab from "../RecordingsTab";
import { COMMENT_ROUTE_MAX_S } from "@/lib/coach/remote/commentRouteWindow";

// Two reads before the comment box shows; the full gate is slow (see RecordingsTab.render.test.tsx).
configure({ asyncUtilTimeout: 4000 });

// A comment whose answer never came may be saved, and the rep told: saving again posted it twice (round 30 sweep).
const fetchMock = vi.fn();
const detail = {
  pitchId: "p1", repId: "rep1", recordedAt: "2026-09-19T15:52:00.000Z", durationS: 480, audioUrl: null,
  total: 78.5, base: 62, bonus: 20, violations: 3.5, band: "Solid", outcome: "follow_up", moments: [],
  coverage: { total: 0, placeable: 0, unplaced: 0 }, lines: [], linesApproximate: true,
  share: { shareable: false, status: "none", requestedAt: null, answeredAt: null, note: null }, viewerId: "mgr1",
};
const row = { pitchId: "p1", repId: "rep1", recordedAt: "2026-09-19T15:52:00.000Z", durationS: 480, outcome: "follow_up", total: 78.5, band: "Solid", qualifying: true, notQualifyingReason: null, patternMoments: 0, hasAudio: true };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const gateway = () => new Response("<html>Bad gateway</html>", { status: 504, headers: { "content-type": "text/html" } });

let post: () => Promise<Response>;
let detailReads = 0;
let later: typeof detail | null = null;
let rereadFails = false;
// Sweep 2026-12-26: a read that does not show the comment holds Save until the route's time (10 s) plus the margin
// has passed since the press. Most cases here are about what happens after that, so each re-read moves the clock past
// it; the "still on its way" cases set onReread to choose the clock themselves.
let offset = 0;
const WINDOW_MS = (COMMENT_ROUTE_MAX_S + 15) * 1000; // the route's time plus the margin (review round 47)
let onReread: (n: number) => void = () => { offset += WINDOW_MS + 5000; };
const realNow = Date.now.bind(Date);
beforeEach(() => {
  detailReads = 0;
  later = null;
  rereadFails = false;
  offset = 0;
  onReread = () => { offset += WINDOW_MS + 5000; };
  vi.spyOn(Date, "now").mockImplementation(() => realNow() + offset);
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (input: unknown, init?: RequestInit) => {
    const url = String(input);
    if (init?.method === "POST") return post();
    if (url.startsWith("/api/team")) return json({ members: [] });
    if (url.includes("pitchId=")) {
      detailReads += 1;
      if (detailReads > 1) onReread(detailReads);
      if (detailReads > 1 && rereadFails) return json({ error: "Server error." }, 500);
      return json(detailReads > 1 && later ? later : detail);
    }
    return json({ rows: [row], capped: false });
  });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

async function typeComment() {
  render(<RecordingsTab repId="rep1" isManager />);
  const box = (await screen.findByLabelText(/Comment at/)) as HTMLTextAreaElement;
  fireEvent.change(box, { target: { value: "Slow down here" } });
  return box;
}
const line = () => screen.getByRole("status").textContent ?? "";

describe("RecordingsTab: a comment with no answer", () => {
  it("no answer: says it may be saved, reads the call again and keeps the words", async () => {
    post = () => Promise.reject(new TypeError("Failed to fetch"));
    const box = await typeComment();
    const before = detailReads;
    fireEvent.click(screen.getByRole("button", { name: "Save privately" }));
    await waitFor(() => expect(line()).toMatch(/the call read again does not show this comment, so it was probably not saved/));
    expect(line()).not.toMatch(/Could not reach/);
    await waitFor(() => expect(detailReads).toBe(before + 1));
    expect(box.value).toBe("Slow down here");
  });

  it("no answer and a failed re-read: never claims the call was read again, and keeps the words", async () => {
    post = () => Promise.reject(new TypeError("Failed to fetch"));
    rereadFails = true;
    const box = await typeComment();
    fireEvent.click(screen.getByRole("button", { name: "Save privately" }));
    const alert = await screen.findByText(/may have been saved, and the call could not be read again\. Save waits\s+until Try again reads it/);
    expect(alert.closest("[role=alert]")).toBeTruthy();
    expect(screen.queryByText(/call read again/)).toBeNull();
    expect(box.value).toBe("Slow down here");
    expect((screen.getByRole("button", { name: "Save privately again anyway" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: /Save and send to rep/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  // Sweep 2026-12-25: a comment of yours with these words, not there before the press, counts as saved.
  it("the call read again shows the comment: counted as saved, the box clears and Save is not held", async () => {
    post = () => Promise.reject(new TypeError("Failed to fetch"));
    later = { ...detail, moments: [{ id: "c1", kind: "comment", atSeconds: 0, label: "Comment", detail: "Slow down here", points: null, authorId: "mgr1" }] } as never;
    const box = await typeComment();
    fireEvent.click(screen.getByRole("button", { name: "Save privately" }));
    await waitFor(() => expect(line()).toBe("The server did not answer, but the comment was saved: the call read again shows it."));
    expect(box.value).toBe("");
    expect(screen.queryByRole("button", { name: /again anyway/ })).toBeNull();
  });

  it.each([
    ["another author's comment", { id: "c1", authorId: "someone", detail: "Slow down here" }],
    ["different words", { id: "c1", authorId: "mgr1", detail: "Slow down here, saved" }],
  ])("the call read again shows %s: not counted as saved", async (_n, m) => {
    post = () => Promise.reject(new TypeError("Failed to fetch"));
    later = { ...detail, moments: [{ kind: "comment", atSeconds: 0, label: "Comment", points: null, ...m }] } as never;
    const box = await typeComment();
    fireEvent.click(screen.getByRole("button", { name: "Save privately" }));
    await waitFor(() => expect(line()).toMatch(/so it was probably not saved/));
    expect(box.value).toBe("Slow down here");
  });

  it("the same words of yours already on the call before the press are not counted as this press", async () => {
    post = () => Promise.reject(new TypeError("Failed to fetch"));
    const mine = { id: "c0", kind: "comment", atSeconds: 0, label: "Comment", detail: "Slow down here", points: null, authorId: "mgr1" };
    const original = detail.moments;
    detail.moments = [mine] as never;
    later = { ...detail, moments: [mine] } as never;
    try {
      const box = await typeComment();
      fireEvent.click(screen.getByRole("button", { name: "Save privately" }));
      await waitFor(() => expect(screen.getAllByRole("status").map((x) => x.textContent).join(" ")).toMatch(/so it was probably not saved/));
      expect(box.value).toBe("Slow down here");
    } finally {
      detail.moments = original;
    }
  });

  it("a gateway page with no sentence is the same: not a refusal", async () => {
    post = async () => gateway();
    const box = await typeComment();
    fireEvent.click(screen.getByRole("button", { name: "Save privately" }));
    await waitFor(() => expect(line()).toMatch(/so it was probably not saved/));
    expect(box.value).toBe("Slow down here");
  });

  it("a saved answer cut off on the way back clears the box and reads the call again", async () => {
    post = async () => new Response("", { status: 200 });
    const box = await typeComment();
    const before = detailReads;
    fireEvent.click(screen.getByRole("button", { name: "Save privately" }));
    await waitFor(() => expect(line()).toMatch(/^Saved at/));
    await waitFor(() => expect(detailReads).toBe(before + 1));
    expect(box.value).toBe("");
  });

  it("a refusal says the route's sentence and keeps the words", async () => {
    post = async () => json({ error: "Managers only." }, 403);
    const box = await typeComment();
    fireEvent.click(screen.getByRole("button", { name: "Save privately" }));
    await waitFor(() => expect(line()).toBe("Managers only."));
    expect(box.value).toBe("Slow down here");
  });

  it("asking the rep with no answer and a failed read says they may have been asked, with Try again", async () => {
    post = () => Promise.reject(new TypeError("Failed to fetch"));
    rereadFails = true;
    render(<RecordingsTab repId="rep1" isManager />);
    fireEvent.click(await screen.findByRole("button", { name: /Save as team example/i }));
    const alert = await screen.findByText(/may have been asked, and the call could not be read again\. Asking waits until\s+Try again reads it/);
    expect(alert.closest("[role=alert]")!.textContent).not.toMatch(/Reload/);
  });

  // Cross-exam round 32, D6: after no answer both Save buttons stayed live, one press from posting it twice. Sweep
  // 2026-12-25: a read that worked and does not show it turns them into a deliberate "… again anyway" press.
  it("no answer and a read that does not show it: both Save buttons say again anyway, and one press sends it once more", async () => {
    let posts = 0;
    post = () => { posts += 1; return posts === 1 ? Promise.reject(new TypeError("Failed to fetch")) : Promise.resolve(json({ notified: false })); };
    const box = await typeComment();
    fireEvent.click(screen.getByRole("button", { name: "Save privately" }));
    await waitFor(() => expect(line()).toMatch(/so it was probably not saved/));
    expect(screen.queryByRole("button", { name: "Save privately" })).toBeNull();
    const toRep = screen.getByRole("button", { name: "Save and send to rep again anyway" }) as HTMLButtonElement;
    expect(toRep.disabled).toBe(false);
    const priv = screen.getByRole("button", { name: "Save privately again anyway" }) as HTMLButtonElement;
    expect(priv.disabled).toBe(false);
    fireEvent.click(priv);
    await waitFor(() => expect(posts).toBe(2));
    await waitFor(() => expect(box.value).toBe(""));
  });

  it("no answer and a failed read: Save waits; Try again reads, and one that shows nothing offers again anyway", async () => {
    let posts = 0;
    post = () => { posts += 1; return Promise.reject(new TypeError("Failed to fetch")); };
    rereadFails = true;
    const box = await typeComment();
    fireEvent.click(screen.getByRole("button", { name: "Save privately" }));
    const alert = (await screen.findByText(/Save waits\s+until Try again reads it/)).closest("[role=alert]") as HTMLElement;
    const priv = screen.getByRole("button", { name: "Save privately again anyway" }) as HTMLButtonElement;
    expect(priv.disabled).toBe(true);
    fireEvent.click(priv);
    expect(posts).toBe(1);
    rereadFails = false;
    fireEvent.click(within(alert).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(line()).toMatch(/so it was probably not saved/));
    expect((screen.getByRole("button", { name: "Save privately again anyway" }) as HTMLButtonElement).disabled).toBe(false);
    fireEvent.change(box, { target: { value: "Slow down here, please" } });
    expect((screen.getByRole("button", { name: "Save privately" }) as HTMLButtonElement).disabled).toBe(false);
  });

  // Supervisor round 33: these boxes hold only the very words sent, so a line added below frees the Save buttons.
  it("no answer: a line added below the held words frees Save", async () => {
    post = () => Promise.reject(new TypeError("Failed to fetch"));
    const box = await typeComment();
    rereadFails = true;
    fireEvent.click(screen.getByRole("button", { name: "Save privately" }));
    await screen.findByText(/Save waits\s+until Try again reads it/);
    fireEvent.change(box, { target: { value: "Slow down here\nAnd breathe" } });
    expect((screen.getByRole("button", { name: "Save privately" }) as HTMLButtonElement).disabled).toBe(false);
  });

  // Supervisor round 34: asking the rep replaced the line, and the Save buttons stayed off with nothing saying why.
  it("no answer, then another message: the reason the Save buttons are held stays on screen", async () => {
    post = () => Promise.reject(new TypeError("Failed to fetch"));
    await typeComment();
    fireEvent.click(screen.getByRole("button", { name: "Save privately" }));
    await waitFor(() => expect(line()).toMatch(/so it was probably not saved/));
    fireEvent.click(screen.getByRole("button", { name: /Save as team example/i }));
    await waitFor(() => expect(screen.getAllByRole("status").map((p) => p.textContent).join(" ")).toMatch(/shows no request to the rep/));
    const lines = screen.getAllByRole("status").map((p) => p.textContent).join(" ");
    expect(lines).toMatch(/does not show this comment, so it was probably not saved/);
    expect(screen.getByRole("button", { name: "Save privately again anyway" })).toBeTruthy();
  });

  it("a save that answers keeps words typed while it was saving", async () => {
    let release: (r: Response) => void = () => {};
    post = () => new Promise<Response>((r) => { release = r; });
    const box = await typeComment();
    fireEvent.click(screen.getByRole("button", { name: "Save privately" }));
    fireEvent.change(box, { target: { value: "Also: the close" } });
    release(json({ notified: false }));
    await waitFor(() => expect(line()).toMatch(/^Saved at/));
    expect(box.value).toBe("Also: the close");
  });

  // Cross-exam round 32 survivors RT4 and RT5.
  it("a save that answers reads the call again, so the new comment shows on the strip", async () => {
    post = async () => json({ notified: false });
    await typeComment();
    const before = detailReads;
    fireEvent.click(screen.getByRole("button", { name: "Save privately" }));
    await waitFor(() => expect(line()).toMatch(/^Saved at/));
    await waitFor(() => expect(detailReads).toBe(before + 1));
  });

  // Review round 44, survivor S08: an open request is answered with that request; the line says the rep was not asked
  // or told again, in exactly these words.
  it("asking when the rep was already asked says they were not asked or told again", async () => {
    post = async () => json({ alreadyAsked: true });
    render(<RecordingsTab repId="rep1" isManager />);
    fireEvent.click(await screen.findByRole("button", { name: /Save as team example/i }));
    await waitFor(() => expect(line()).toBe("The rep was already asked and has not answered yet, so they were not asked or told again. Nobody else can hear it until they say yes."));
  });
  it("asking for the first time says the rep was asked", async () => {
    post = async () => json({});
    render(<RecordingsTab repId="rep1" isManager />);
    fireEvent.click(await screen.findByRole("button", { name: /Save as team example/i }));
    await waitFor(() => expect(line()).toBe("Asked the rep. Nobody else can hear it until they say yes."));
  });

  it("asking the rep with a gateway page reads the call again, not a refusal", async () => {
    post = async () => gateway();
    render(<RecordingsTab repId="rep1" isManager />);
    fireEvent.click(await screen.findByRole("button", { name: /Save as team example/i }));
    await waitFor(() => expect(line()).toMatch(/^The server did not answer, and the call read again shows no request to the rep, so it probably did not go\.\s+Press\s+Ask again anyway to ask\.$/));
    expect(line()).not.toMatch(/Could not send the request/);
    expect((screen.getByRole("button", { name: "Ask again anyway" }) as HTMLButtonElement).disabled).toBe(false);
  });

  // Sweep 2026-12-25: the line said to reload the page, which threw away the comment typed in the box.
  describe("Try again after a lost ask whose read failed", () => {
    const pending = { ...detail, share: { shareable: false, status: "pending", requestedAt: "2026-12-25T10:00:00Z", answeredAt: null, note: null } };
    function serveReads(reads: Array<"fail" | typeof detail>) {
      fetchMock.mockImplementation(async (input: unknown, init?: RequestInit) => {
        const url = String(input);
        if (init?.method === "POST") return Promise.reject(new TypeError("Failed to fetch"));
        if (url.startsWith("/api/team")) return json({ members: [] });
        if (url.includes("pitchId=")) {
          detailReads += 1;
          if (detailReads === 1) return json(detail);
          const r = reads[Math.min(detailReads - 2, reads.length - 1)];
          return r === "fail" ? json({ error: "Server error." }, 500) : json(r);
        }
        return json({ rows: [row], capped: false });
      });
    }
    const failedLine = async () => (await screen.findByText(/may have been asked, and the call could not be read again\. Asking waits/)).closest("[role=alert]") as HTMLElement;
    it("a read that finds the request settles the line, shows it waiting, and keeps the typed comment", async () => {
      serveReads(["fail", pending as never]);
      const box = await typeComment();
      fireEvent.click(screen.getByRole("button", { name: /Save as team example/i }));
      fireEvent.click(within(await failedLine()).getByRole("button", { name: "Try again" }));
      await waitFor(() => expect(line()).toBe("The server did not answer, but the rep was asked. Nobody else can hear it until they say yes."));
      expect(screen.getByText(/Waiting on the rep.s permission/)).toBeTruthy();
      expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
      expect(box.value).toBe("Slow down here");
    });
    it("a read that fails again keeps the line and Try again", async () => {
      serveReads(["fail", "fail"]);
      const box = await typeComment();
      fireEvent.click(screen.getByRole("button", { name: /Save as team example/i }));
      fireEvent.click(within(await failedLine()).getByRole("button", { name: "Try again" }));
      await waitFor(() => expect(detailReads).toBe(3));
      await waitFor(() => expect(screen.queryByRole("button", { name: "Reading…" })).toBeNull());
      const again = await failedLine();
      expect(again.textContent).toMatch(/It still did not load\./);
      expect(within(again).getByRole("button", { name: "Try again" })).toBeTruthy();
      expect(box.value).toBe("Slow down here");
    });

    // Sweep 2026-12-25: the line said to check before asking again, but the button stayed live and each
    // press asked the rep again.
    it("while the read has failed the ask button is off and a press sends nothing; a read showing no request offers Ask again anyway", async () => {
      serveReads(["fail", detail]);
      let posts = 0;
      const inner = fetchMock.getMockImplementation()!;
      fetchMock.mockImplementation(async (input: unknown, init?: RequestInit) => {
        if (init?.method === "POST") posts += 1;
        return inner(input, init);
      });
      render(<RecordingsTab repId="rep1" isManager />);
      fireEvent.click(await screen.findByRole("button", { name: /Save as team example/i }));
      const alert = await failedLine();
      const button = screen.getByRole("button", { name: /Save as team example/i }) as HTMLButtonElement;
      expect(button.disabled).toBe(true);
      fireEvent.click(button);
      expect(posts).toBe(1);
      fireEvent.click(within(alert).getByRole("button", { name: "Try again" }));
      const again = (await screen.findByRole("button", { name: "Ask again anyway" })) as HTMLButtonElement;
      expect(again.disabled).toBe(false);
      expect(screen.queryByText(/Asking waits/)).toBeNull();
      fireEvent.click(again);
      await waitFor(() => expect(posts).toBe(2));
    });
  });

  // Supervisor round 35, broken 1: the hold was keyed on the playhead too, so one playback tick (or clicking a marker to
  // check the comments, as the line says) freed Save and a second press posted the comment twice.
  it("no answer, then the recording plays on: the hold stays, and while the read has failed nothing posts twice", async () => {
    let posts = 0;
    post = () => { posts += 1; return Promise.reject(new TypeError("Failed to fetch")); };
    rereadFails = true;
    detail.audioUrl = "https://example.test/a.mp3" as unknown as null;
    try {
      await typeComment();
      fireEvent.click(screen.getByRole("button", { name: "Save privately" }));
      await screen.findByText(/Save waits\s+until Try again reads it/);
      const audio = document.querySelector("audio") as HTMLAudioElement;
      Object.defineProperty(audio, "currentTime", { configurable: true, value: 3 });
      fireEvent.timeUpdate(audio);
      await screen.findByLabelText(/Comment at 0:03/);
      const priv = screen.getByRole("button", { name: "Save privately again anyway" }) as HTMLButtonElement;
      expect(priv.disabled).toBe(true);
      fireEvent.click(priv);
      expect(posts).toBe(1);
      expect(screen.getByText(/Save waits\s+until Try again reads it/)).toBeTruthy();
    } finally {
      detail.audioUrl = null;
    }
  });

  // Sweep 2026-12-26 (as RemoteCallComments, review round 46): a read straight after a lost answer can come before the
  // insert still in flight, so "not there" holds both Save buttons behind a read-only Check again until the time is up.
  describe("a read that comes before the comment could have arrived", () => {
    const stillLine = () => screen.getAllByRole("status").map((x) => x.textContent).join(" ");

    it("holds both Save buttons with Check again; once the time is up, Check again offers again anyway", async () => {
      let posts = 0;
      post = () => { posts += 1; return Promise.reject(new TypeError("Failed to fetch")); };
      onReread = () => {};
      const box = await typeComment();
      fireEvent.click(screen.getByRole("button", { name: "Save privately" }));
      await waitFor(() => expect(stillLine()).toMatch(/does not show this comment yet, but it may still be on its\s+way/));
      expect(stillLine()).not.toMatch(/probably not saved/);
      const priv = screen.getByRole("button", { name: "Save privately again anyway" }) as HTMLButtonElement;
      expect(priv.disabled).toBe(true);
      expect((screen.getByRole("button", { name: "Save and send to rep again anyway" }) as HTMLButtonElement).disabled).toBe(true);
      fireEvent.click(priv);
      expect(posts).toBe(1);
      expect(box.value).toBe("Slow down here");
      offset = WINDOW_MS + 5000;
      fireEvent.click(screen.getByRole("button", { name: "Check again" }));
      await waitFor(() => expect(line()).toMatch(/so it was probably not saved/));
      expect((screen.getByRole("button", { name: "Save privately again anyway" }) as HTMLButtonElement).disabled).toBe(false);
      expect(posts).toBe(1);
    });

    it("Check again inside the time that still shows nothing keeps the hold", async () => {
      post = () => Promise.reject(new TypeError("Failed to fetch"));
      onReread = () => {};
      await typeComment();
      fireEvent.click(screen.getByRole("button", { name: "Save privately" }));
      await waitFor(() => expect(stillLine()).toMatch(/may still be on its\s+way/));
      const reads = detailReads;
      fireEvent.click(screen.getByRole("button", { name: "Check again" }));
      await waitFor(() => expect(detailReads).toBe(reads + 1));
      await waitFor(() => expect(stillLine()).toMatch(/may still be on its\s+way/));
      expect((screen.getByRole("button", { name: "Save privately again anyway" }) as HTMLButtonElement).disabled).toBe(true);
    });

    it("reads again by itself when the time is up, and a comment that arrived meanwhile counts as saved", async () => {
      post = () => Promise.reject(new TypeError("Failed to fetch"));
      // The first re-read lands just inside the time, so the next read is set for about half a second later.
      onReread = (n) => {
        if (n === 2) offset = WINDOW_MS - 400;
        if (n === 3) later = { ...detail, moments: [{ id: "c1", kind: "comment", atSeconds: 0, label: "Comment", detail: "Slow down here", points: null, authorId: "mgr1" }] } as never;
      };
      const box = await typeComment();
      fireEvent.click(screen.getByRole("button", { name: "Save privately" }));
      await waitFor(() => expect(stillLine()).toMatch(/may still be on its\s+way/));
      await waitFor(() => expect(line()).toBe("The server did not answer, but the comment was saved: the call read again shows it."), { timeout: 4000 });
      expect(box.value).toBe("");
    });
  });
});
