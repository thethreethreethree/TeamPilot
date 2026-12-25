// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, configure } from "@testing-library/react";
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

  it("asking the rep with no answer says they may have been asked", async () => {
    post = () => Promise.reject(new TypeError("Failed to fetch"));
    render(<RecordingsTab repId="rep1" isManager />);
    fireEvent.click(await screen.findByRole("button", { name: /Save as team example/i }));
    await waitFor(() => expect(line()).toMatch(/may have been asked/));
  });
});
