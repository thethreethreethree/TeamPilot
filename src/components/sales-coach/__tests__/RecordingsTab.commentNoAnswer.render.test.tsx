// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, configure, within } from "@testing-library/react";
import RecordingsTab from "../RecordingsTab";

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
beforeEach(() => {
  detailReads = 0;
  later = null;
  rereadFails = false;
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (input: unknown, init?: RequestInit) => {
    const url = String(input);
    if (init?.method === "POST") return post();
    if (url.startsWith("/api/team")) return json({ members: [] });
    if (url.includes("pitchId=")) {
      detailReads += 1;
      if (detailReads > 1 && rereadFails) return json({ error: "Server error." }, 500);
      return json(detailReads > 1 && later ? later : detail);
    }
    return json({ rows: [row], capped: false });
  });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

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
    await waitFor(() => expect(line()).toMatch(/may have been saved\. The call was read again/));
    expect(line()).not.toMatch(/Could not reach/);
    await waitFor(() => expect(detailReads).toBe(before + 1));
    expect(box.value).toBe("Slow down here");
  });

  it("no answer and a failed re-read: never claims the call was read again, and keeps the words", async () => {
    post = () => Promise.reject(new TypeError("Failed to fetch"));
    rereadFails = true;
    const box = await typeComment();
    fireEvent.click(screen.getByRole("button", { name: "Save privately" }));
    await waitFor(() => expect(line()).toMatch(/may have been saved, and the call could not be read again/));
    expect(line()).not.toMatch(/The call was read again/);
    expect(box.value).toBe("Slow down here");
  });

  it("the call read again shows the comment that was saved", async () => {
    post = () => Promise.reject(new TypeError("Failed to fetch"));
    later = { ...detail, moments: [{ id: "c1", kind: "comment", atSeconds: 0, label: "Comment", detail: "Slow down here, saved", points: null }] } as never;
    await typeComment();
    expect(screen.queryByText(/Slow down here, saved/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Save privately" }));
    expect(await screen.findByText(/Slow down here, saved/)).toBeTruthy();
  });

  it("a gateway page with no sentence is the same: not a refusal", async () => {
    post = async () => gateway();
    const box = await typeComment();
    fireEvent.click(screen.getByRole("button", { name: "Save privately" }));
    await waitFor(() => expect(line()).toMatch(/may have been saved/));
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
    await waitFor(() => expect(line()).toMatch(/may have been asked, and the call could not be read again\. Press Try again to read it, and check it before asking again\./));
    expect(line()).not.toMatch(/Reload/);
  });

  // Cross-exam round 32, D6: after no answer both Save buttons stayed live, one press from posting it twice.
  it("no answer: both Save buttons wait until the words change", async () => {
    let posts = 0;
    post = () => { posts += 1; return Promise.reject(new TypeError("Failed to fetch")); };
    const box = await typeComment();
    fireEvent.click(screen.getByRole("button", { name: "Save privately" }));
    await waitFor(() => expect(line()).toMatch(/change the words to save it again/));
    const priv = screen.getByRole("button", { name: "Save privately" }) as HTMLButtonElement;
    const toRep = screen.getByRole("button", { name: /Save and send to rep/ }) as HTMLButtonElement;
    expect(priv.disabled).toBe(true);
    expect(toRep.disabled).toBe(true);
    fireEvent.click(priv);
    expect(posts).toBe(1);
    fireEvent.change(box, { target: { value: "Slow down here, please" } });
    expect(priv.disabled).toBe(false);
  });

  // Supervisor round 33: these boxes hold only the very words sent, so a line added below frees the Save buttons.
  it("no answer: a line added below the held words frees Save", async () => {
    post = () => Promise.reject(new TypeError("Failed to fetch"));
    const box = await typeComment();
    fireEvent.click(screen.getByRole("button", { name: "Save privately" }));
    await waitFor(() => expect(line()).toMatch(/change the words to save it again/));
    fireEvent.change(box, { target: { value: "Slow down here\nAnd breathe" } });
    expect((screen.getByRole("button", { name: "Save privately" }) as HTMLButtonElement).disabled).toBe(false);
  });

  // Supervisor round 34: asking the rep replaced the line, and the Save buttons stayed off with nothing saying why.
  it("no answer, then another message: the reason the Save buttons are off stays on screen", async () => {
    post = () => Promise.reject(new TypeError("Failed to fetch"));
    await typeComment();
    fireEvent.click(screen.getByRole("button", { name: "Save privately" }));
    await waitFor(() => expect(line()).toMatch(/change the words to save it again/));
    fireEvent.click(screen.getByRole("button", { name: /Save as team example/i }));
    await waitFor(() => expect(screen.getAllByRole("status").map((p) => p.textContent).join(" ")).toMatch(/shows no request to the rep/));
    const lines = screen.getAllByRole("status").map((p) => p.textContent).join(" ");
    expect(lines).toMatch(/may have been saved already\. Check the call's comments, then change the words to save it again\./);
    expect((screen.getByRole("button", { name: "Save privately" }) as HTMLButtonElement).disabled).toBe(true);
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

  it("asking the rep with a gateway page reads the call again, not a refusal", async () => {
    post = async () => gateway();
    render(<RecordingsTab repId="rep1" isManager />);
    fireEvent.click(await screen.findByRole("button", { name: /Save as team example/i }));
    await waitFor(() => expect(line()).toMatch(/^The server did not answer, and the call read again shows no request to the rep, so you can ask again\.$/));
    expect(line()).not.toMatch(/Could not send the request/);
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
    const failedLine = () => screen.findByText(/may have been asked, and the call could not be read again\. Press Try again/);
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
      expect(within(await failedLine()).getByRole("button", { name: "Try again" })).toBeTruthy();
      expect(box.value).toBe("Slow down here");
    });
  });

  // Supervisor round 35, broken 1: the hold was keyed on the playhead too, so one playback tick (or clicking a marker to
  // check the comments, as the line says) freed Save and a second press posted the comment twice.
  it("no answer, then the recording plays on: Save stays off and nothing posts twice", async () => {
    let posts = 0;
    post = () => { posts += 1; return Promise.reject(new TypeError("Failed to fetch")); };
    detail.audioUrl = "https://example.test/a.mp3" as unknown as null;
    try {
      await typeComment();
      fireEvent.click(screen.getByRole("button", { name: "Save privately" }));
      await waitFor(() => expect(screen.getAllByRole("status").some((s) => /change the words to save it again/.test(s.textContent ?? ""))).toBe(true));
      const audio = document.querySelector("audio") as HTMLAudioElement;
      Object.defineProperty(audio, "currentTime", { configurable: true, value: 3 });
      fireEvent.timeUpdate(audio);
      await screen.findByLabelText(/Comment at 0:03/);
      const priv = screen.getByRole("button", { name: "Save privately" }) as HTMLButtonElement;
      expect(priv.disabled).toBe(true);
      fireEvent.click(priv);
      expect(posts).toBe(1);
      expect(screen.getByText(/may have been saved already|change the words to save it again/)).toBeTruthy();
    } finally {
      detail.audioUrl = null;
    }
  });
});
