// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, waitFor, fireEvent, act } from "@testing-library/react";
import { CALL_COMMENTS_CHANGED } from "@/lib/coach/remote/callCommentsEvent";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

/**
 * Comments on a Remote Sales call (2026-11-22 Gong re-grade, F9.8). Before this, a manager could not comment on a
 * phone/video call at all: the only comment box lived on a list that shows in-person calls, and the by-id read was
 * filtered to in-person too — so even an existing comment on a remote call could not be read back by anyone.
 */

let manager = true;
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({
  useIsSalesCoachManager: () => manager,
  useCurrentUserRole: () => (manager ? "Member" : "Member"),
  isCompanyAdminRole: () => false,
}));

import { RemoteCallComments, parseClock } from "../RemoteCallComments";

const fetchMock = vi.fn();
const json = (body: unknown, ok = true) => Promise.resolve({ ok, status: ok ? 200 : 500, json: () => Promise.resolve(body) });

const READ = "/api/coach/sales-session/pitch-recordings/comment?sessionId=";
function route(pitch: { id: string; repId: string } | null, moments: unknown[] = [], posts: unknown[] = []) {
  fetchMock.mockImplementation((url: string, init?: { method?: string; body?: string }) => {
    if (url.startsWith(READ)) return json({ moments, viewerId: "mgr", pitchId: pitch?.id ?? null, repId: pitch?.repId ?? "rep1" });
    if (url === "/api/coach/sales-session/pitch-recordings/comment" && init?.method === "POST") {
      posts.push(JSON.parse(init.body!));
      return json({ comment: {}, notified: true, mentioned: 0 });
    }
    if (url === "/api/team") return json({ members: [{ id: "rep1", full_name: "Rae" }, { id: "mgr", full_name: "Max" }] });
    return json({}, false);
  });
}

beforeEach(() => {
  manager = true;
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("parseClock", () => {
  it("reads m:ss and plain seconds, refuses anything else", () => {
    expect(parseClock("1:05")).toBe(65);
    expect(parseClock("90")).toBe(90);
    expect(parseClock("")).toBe(0);
    expect(parseClock("1:75")).toBeNull();
    expect(parseClock("soon")).toBeNull();
  });
});

describe("RemoteCallComments", () => {
  it("a manager on an unscored call can still comment: the comment names the call, not a score (0468, C-CI-28)", async () => {
    const posts: unknown[] = [];
    route(null, [], posts);
    render(<RemoteCallComments sessionId="s1" />);
    const box = await screen.findByPlaceholderText("What should the rep hear here?");
    expect(screen.queryByText(/open once this call is scored/)).toBeNull();
    const { fireEvent } = await import("@testing-library/react");
    fireEvent.change(box, { target: { value: "Ask about budget" } });
    fireEvent.click(screen.getByRole("button", { name: /send to rep/i }));
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]).toMatchObject({ sessionId: "s1", body: "Ask about budget", sendToRep: true });
    expect(posts[0]).not.toHaveProperty("pitchId");
  });

  it("a scored call's comment still goes on its score", async () => {
    const posts: unknown[] = [];
    route({ id: "p1", repId: "rep1" }, [], posts);
    render(<RemoteCallComments sessionId="s1" />);
    const box = await screen.findByPlaceholderText("What should the rep hear here?");
    const { fireEvent } = await import("@testing-library/react");
    fireEvent.change(box, { target: { value: "Nice" } });
    fireEvent.click(screen.getByRole("button", { name: /send to rep/i }));
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]).toMatchObject({ pitchId: "p1" });
    expect(posts[0]).not.toHaveProperty("sessionId");
  });

  it("a manager on a scored call sees the comments and a box to write one, with the rep marked among mentions", async () => {
    route({ id: "p1", repId: "rep1" }, [
      { id: "c1", kind: "comment", atSeconds: 65, label: "Max", detail: "Slow down here", points: null },
      { id: "e1", kind: "missed", atSeconds: 10, label: "Intro", detail: null, points: -2 },
    ]);
    render(<RemoteCallComments sessionId="s1" />);
    expect(await screen.findByText("Slow down here")).toBeTruthy();
    expect(screen.queryByText("Intro")).toBeNull(); // only comments, not rubric moments
    expect(screen.getByPlaceholderText("What should the rep hear here?")).toBeTruthy();
    await waitFor(() => expect(screen.getByText("@Rae (rep)")).toBeTruthy());
    expect(screen.queryByText("@Max")).toBeNull(); // you don't mention yourself
  });

  it("when teammates can't be loaded the box says no one can be mentioned, instead of an empty list", async () => {
    route({ id: "p1", repId: "rep1" });
    const base = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation((url: string, init?: unknown) => (url === "/api/team" ? json({}, false) : base(url, init)));
    render(<RemoteCallComments sessionId="s1" />);
    expect(await screen.findByText(/Couldn.t load your teammates/)).toBeTruthy();
    expect(screen.queryByText("@Rae (rep)")).toBeNull();
  });

  it("a rep with nothing sent to them sees nothing at all", async () => {
    manager = false;
    route({ id: "p1", repId: "rep1" }, []);
    const { container } = render(<RemoteCallComments sessionId="s1" />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(container.innerHTML).toBe("");
  });

  it("a rep sees what was sent to them, with no box to write in", async () => {
    manager = false;
    route({ id: "p1", repId: "rep1" }, [{ id: "c1", kind: "comment", atSeconds: 5, label: "Max", detail: "Great opener", points: null }]);
    render(<RemoteCallComments sessionId="s1" />);
    expect(await screen.findByText("From your manager")).toBeTruthy();
    expect(screen.getByText("Great opener")).toBeTruthy();
    expect(screen.queryByPlaceholderText("What should the rep hear here?")).toBeNull();
  });
});

describe("the by-id recording read is not scoped to a channel", () => {
  it("readPitchRecordingDetail has no channel filter (the in-person scope is for the Sales Coach LIST only)", () => {
    const src = readFileSync(resolve(__dirname, "../../../lib/coach/recordings/readRecordings.ts"), "utf8");
    const detail = src.slice(src.indexOf("export async function readPitchRecordingDetail"));
    const firstQuery = detail.slice(0, detail.indexOf(".maybeSingle()"));
    expect(firstQuery).not.toMatch(/\.in\(\s*"channel"/);
    // …while the list keeps it, so Sales Coach still counts in-person calls only (0301); Remote Sales' rep board passes
    // its module (2026-12-18), defaulting to Sales Coach (readRecordings.module.test.ts pins both channel sets).
    const list = src.slice(0, src.indexOf("export async function readPitchRecordingDetail"));
    expect(list).toMatch(/\.in\(\s*"channel",\s*\[\.\.\.contextsOf\(args\.module \?\? "sales_coach"\)\]/);
  });
});

describe("RemoteCallComments — replies (0467, C-CI-28)", () => {
  const PITCH = { id: "p1", repId: "rep1" };
  const M = (id: string, detail: string, parentId?: string, authorId = "mgr") => ({ id, kind: "comment", atSeconds: 65, label: "Comment", detail, points: null, authorId, ...(parentId ? { parentId } : {}) });
  it("nests replies under their comment; a reply whose comment is gone stands alone; a rep can reply", async () => {
    manager = false;
    const posts: unknown[] = [];
    fetchMock.mockImplementation((url: string, init?: { method?: string; body?: string }) => {
      if (url.startsWith(READ)) return json({ moments: [M("k1", "Nice open"), M("r1", "Thanks!", "k1", "rep1"), M("r9", "Orphan reply", "gone")], viewerId: "rep1", pitchId: PITCH.id, repId: PITCH.repId });
      if (url === "/api/coach/sales-session/pitch-recordings/reply") {
        posts.push(JSON.parse(init!.body!));
        return json({ ok: true });
      }
      return json({}, false);
    });
    render(<RemoteCallComments sessionId="s1" />);
    const replies = await screen.findByRole("list", { name: "Replies" });
    expect(replies.textContent).toContain("Thanks!");
    expect(replies.textContent).not.toContain("Orphan reply");
    expect(screen.getByText("Orphan reply")).toBeTruthy();
    // A rep gets Edit on their own reply only (PATCH lets a rep change a reply they wrote), never on the manager's comment.
    expect(screen.getAllByRole("button", { name: "Edit" })).toHaveLength(1);
    const { fireEvent } = await import("@testing-library/react");
    fireEvent.click(screen.getAllByRole("button", { name: "Reply" })[0]!);
    fireEvent.change(screen.getByLabelText("Reply"), { target: { value: "Got it" } });
    fireEvent.click(screen.getByRole("button", { name: "Send reply" }));
    await waitFor(() => expect(posts).toEqual([{ commentId: "k1", body: "Got it" }]));
  });
});

describe("RemoteCallComments: a refresh that fails", () => {
  it("keeps the comments on screen for a rep too, says they may be out of date, and Try again reads again", async () => {
    manager = false;
    let reads = 0;
    fetchMock.mockImplementation((url: string) => {
      if (url.startsWith(READ)) {
        reads += 1;
        if (reads === 2) return json({}, false);
        return json({ moments: [{ id: "c1", kind: "comment", atSeconds: 5, label: "Max", detail: "Great opener", points: null }], viewerId: "rep1", pitchId: "p1", repId: "rep1" });
      }
      return json({}, false);
    });
    render(<RemoteCallComments sessionId="s1" />);
    expect(await screen.findByText(/Great opener/)).toBeTruthy();
    act(() => { window.dispatchEvent(new Event(CALL_COMMENTS_CHANGED)); });
    expect(await screen.findByText(/The last refresh did not finish/)).toBeTruthy();
    expect(screen.getByText(/Great opener/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.queryByText(/The last refresh did not finish/)).toBeNull());
    expect(screen.getByText(/Great opener/)).toBeTruthy();
  });
});
