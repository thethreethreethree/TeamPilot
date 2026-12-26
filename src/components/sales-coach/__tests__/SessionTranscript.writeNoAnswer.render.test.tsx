// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";

/**
 * Supervisor round 28: a manager's line comment, or a feature request, with no answer said "Couldn't reach the server."
 * and kept the words, so pressing again posted a second comment (and told the rep twice) or filed a second request.
 * Now each says it may have been saved; the comment also asks the call's comments panel to read again, as the panel's
 * own send does. A comment whose answer was cut off says it was saved, without claiming the rep was or was not told.
 */
const who = vi.hoisted(() => ({ manager: true }));
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({
  useIsSalesCoachManager: () => who.manager,
  useCurrentUserRole: () => "member",
  isCompanyAdminRole: () => false,
}));
import { SessionTranscript } from "../SessionTranscript";
import { claimStaleMs, LOST_MARGIN_MS } from "@/lib/http/lostAnswer";
import { COMMENT_ROUTE_MAX_S } from "@/lib/coach/remote/commentRouteWindow";
import { CALL_COMMENTS_CHANGED } from "@/lib/coach/remote/callCommentsEvent";

afterEach(() => {
  // Holds are kept in this tab's sessionStorage (review round 50): each test starts with none.
  window.sessionStorage.clear();
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  who.manager = true;
});
const START = "2026-12-15T10:00:00.000Z";
const SEGS = [
  { speaker: "agent", text: "anything else you need", seq: 1, spoken_at: "2026-12-15T10:00:05.000Z" },
  { speaker: "customer", text: "we need a Spanish menu", seq: 2, spoken_at: "2026-12-15T10:00:29.000Z" },
];
// The call's comments, read after a comment got no answer: "fail", or the moments to return (sweep 2026-12-25).
type Moment = { id: string; kind: string; detail: string; authorId: string; createdAt: string; parentId?: string };
// Sweep 2026-12-26: a read that does not show the comment holds Send until the route's time (10 s) plus the margin has
// passed since the press. Most cases here are about what happens after that, so each read moves the clock past it;
// pass `clock` to set it by hand instead.
const WINDOW_MS = (COMMENT_ROUTE_MAX_S + 15) * 1000; // the route's time plus the margin (review round 47)
function stub(post: () => Promise<Response>, comments: Array<Moment[] | "fail"> = [[]], clock?: { offset: number; onRead?: (n: number) => void }) {
  const seen = { posts: 0, commentReads: 0 };
  const realNow = Date.now.bind(Date);
  const c0 = clock ?? { offset: 0 };
  vi.spyOn(Date, "now").mockImplementation(() => realNow() + c0.offset);
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: { method?: string }) => {
    if (init?.method === "POST") { seen.posts += 1; return post(); }
    if (url.startsWith("/api/coach/sales-session/pitch-recordings/comment?")) {
      const c = comments[Math.min(seen.commentReads, comments.length - 1)];
      seen.commentReads += 1;
      if (clock) clock.onRead?.(seen.commentReads);
      else c0.offset += WINDOW_MS + 5000;
      if (c === "fail") throw new TypeError("Failed to fetch");
      return new Response(JSON.stringify({ moments: c, viewerId: "mgr" }), { status: 200 });
    }
    if (url.includes("transcript-edit")) return new Response(JSON.stringify({ canEdit: false, edits: [] }), { status: 200 });
    return new Response(JSON.stringify({ segments: SEGS }), { status: 200 });
  }));
  return seen;
}
const open = async () => {
  render(<SessionTranscript sessionId="s1" startedAt={START} onSeek={() => {}} featureRequests lineComments />);
  fireEvent.click(screen.getByRole("button", { name: /Full transcript/ }));
  await screen.findByText("we need a Spanish menu");
};
const comment = () => {
  fireEvent.click(screen.getAllByRole("button", { name: "Comment on this line for the rep" })[0]!);
  fireEvent.change(screen.getByLabelText("Comment for the rep"), { target: { value: "Slow down" } });
  fireEvent.click(screen.getByRole("button", { name: "Send to the rep" }));
};
const request = () => {
  fireEvent.click(screen.getByRole("button", { name: "Flag this line as a feature request" }));
  fireEvent.change(screen.getByLabelText("Feature request"), { target: { value: "Spanish menu" } });
  fireEvent.click(screen.getByRole("button", { name: "Save request" }));
};

describe("Transcript writes with no clear answer", () => {
  const ABSENT =
    "The server did not answer, and the call's comments read again do not show this comment, so it probably was not saved. Press Send to the rep again anyway to send it.";
  const FAILED =
    "The server did not answer, so the comment may have been saved, and the call's comments could not be read again. Send waits until Try again reads them, so the rep is not told twice.";
  it.each([
    ["no answer", () => Promise.reject(new TypeError("Failed to fetch"))],
    ["a gateway page", async () => new Response("<html>Gateway timeout</html>", { status: 504 })],
  ] as Array<[string, () => Promise<Response>]>)("a comment with %s reads the call's comments, asks the panel to read again, keeps the words", async (_l, answer) => {
    const seen = stub(answer);
    const heard = vi.fn();
    window.addEventListener(CALL_COMMENTS_CHANGED, heard);
    await open();
    comment();
    expect((await screen.findByText(ABSENT)).getAttribute("role")).toBe("alert");
    expect(seen.commentReads).toBe(1);
    expect(heard).toHaveBeenCalledTimes(1);
    expect((screen.getByLabelText("Comment for the rep") as HTMLTextAreaElement).value).toBe("Slow down");
    window.removeEventListener(CALL_COMMENTS_CHANGED, heard);
  });

  // Sweep 2026-12-25: the only way out was to change the words; a read that shows nothing offers the same words again.
  it("a comment the read does not show: Send to the rep again anyway sends the same words", async () => {
    const seen = stub(() => Promise.reject(new TypeError("Failed to fetch")));
    await open();
    comment();
    await screen.findByText(ABSENT);
    fireEvent.click(screen.getByRole("button", { name: "Send to the rep again anyway" }));
    await vi.waitFor(() => expect(seen.posts).toBe(2));
    expect((screen.getByLabelText("Comment for the rep") as HTMLTextAreaElement).value).toBe("Slow down");
  });

  it("a comment the read shows, made since the press: the line closes and says it was saved", async () => {
    stub(() => Promise.reject(new TypeError("Failed to fetch")), [[{ id: "c9", kind: "comment", detail: "Slow down", authorId: "mgr", createdAt: new Date(Date.now() + 1000).toISOString() }]]);
    await open();
    comment();
    expect((await screen.findByText("The server did not answer, but the comment was saved. It is in the call's comments.")).getAttribute("role")).toBe("status");
    expect(screen.queryByLabelText("Comment for the rep")).toBeNull();
  });

  it("an earlier comment of mine with the same words, or someone else's, is not this press", async () => {
    stub(() => Promise.reject(new TypeError("Failed to fetch")), [[
      { id: "c1", kind: "comment", detail: "Slow down", authorId: "mgr", createdAt: "2026-01-01T00:00:00Z" },
      { id: "c2", kind: "comment", detail: "Slow down", authorId: "other", createdAt: new Date(Date.now() + 1000).toISOString() },
      { id: "c3", kind: "comment", detail: "Slow down", authorId: "mgr", createdAt: new Date(Date.now() + 1000).toISOString(), parentId: "c1" },
    ]]);
    await open();
    comment();
    expect(await screen.findByText(ABSENT)).toBeTruthy();
    expect((screen.getByLabelText("Comment for the rep") as HTMLTextAreaElement).value).toBe("Slow down");
  });

  it("a comment of mine whose time cannot be read may be either, and says so", async () => {
    stub(() => Promise.reject(new TypeError("Failed to fetch")), [[{ id: "c1", kind: "comment", detail: "Slow down", authorId: "mgr", createdAt: "not a time" }]]);
    await open();
    comment();
    expect(await screen.findByText(/it may be an earlier one/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Send to the rep again anyway" })).toBeTruthy();
  });

  it("a failed read holds Send; Try again only reads, says a second failure, and settles once a read works", async () => {
    const seen = stub(() => Promise.reject(new TypeError("Failed to fetch")), ["fail", "fail", []]);
    await open();
    comment();
    expect(await screen.findByText(FAILED)).toBeTruthy();
    const send = screen.getByRole("button", { name: "Send to the rep" }) as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    fireEvent.click(send);
    expect(seen.posts).toBe(1);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(FAILED + " It still did not load.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(ABSENT)).toBeTruthy();
    expect(seen.posts).toBe(1);
    fireEvent.change(screen.getByLabelText("Comment for the rep"), { target: { value: "Slow down a little" } });
    expect((screen.getByRole("button", { name: "Send to the rep" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("reopening the line keeps the same words held and the reason on screen", async () => {
    const seen = stub(() => Promise.reject(new TypeError("Failed to fetch")), ["fail"]);
    await open();
    comment();
    await screen.findByText(FAILED);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByText(FAILED)).toBeNull();
    fireEvent.click(screen.getAllByRole("button", { name: "Comment on this line for the rep" })[0]!);
    const send = screen.getByRole("button", { name: "Send to the rep" }) as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    expect(screen.getByText(FAILED).getAttribute("role")).toBe("alert");
    fireEvent.click(send);
    expect(seen.posts).toBe(1);
    fireEvent.change(screen.getByLabelText("Comment for the rep"), { target: { value: "Slow down here" } });
    expect(screen.queryByText(FAILED)).toBeNull();
  });

  // Supervisor round 33, broken 3: words typed while the comment saved were wiped when it answered.
  it("words changed while the comment saved stay in the box when it answers", async () => {
    let release: () => void = () => {};
    stub(() => new Promise<Response>((r) => { release = () => r(new Response(JSON.stringify({ ok: true, notified: true }), { status: 200 })); }));
    await open();
    comment();
    fireEvent.change(screen.getByLabelText("Comment for the rep"), { target: { value: "Slow down at the price" } });
    await act(async () => { release(); });
    expect(await screen.findByText("Sent to the rep. It's in the call's comments.")).toBeTruthy();
    expect((screen.getByLabelText("Comment for the rep") as HTMLTextAreaElement).value).toBe("Slow down at the price");
  });

  it("a comment whose answer was cut off says saved, without claiming the rep was or was not told", async () => {
    stub(async () => new Response("", { status: 200 }));
    await open();
    comment();
    const line = await screen.findByText("Saved. It's in the call's comments.");
    expect(line.textContent).not.toMatch(/notification/);
  });

  it("a feature request with no answer says it may have been saved, never Couldn't reach the server", async () => {
    who.manager = false;
    stub(() => Promise.reject(new TypeError("Failed to fetch")));
    await open();
    request();
    expect((await screen.findByText(/request may have been saved\. Check the Market page before saving it again/)).textContent).not.toMatch(/reach the server/);
  });

  // Round 28 sweep: each notes refresh is several paid AI calls and the route has no guard against a second one.
  it("an AI notes refresh with no answer reads the notes, says it may be running and holds the button, never try again", async () => {
    const seen = { puts: 0, gets: 0 };
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: { method?: string }) => {
      if (url.includes("transcript-edit") && init?.method === "PUT") { seen.puts += 1; throw new TypeError("Failed to fetch"); }
      if (url.includes("transcript-edit")) { seen.gets += 1; return new Response(JSON.stringify({ canEdit: true, edits: [{ seq: 1, original: "x", editedAt: "2026-11-23T10:00:00Z", editedByName: "Rob", count: 1 }] }), { status: 200 }); }
      return new Response(JSON.stringify({ segments: SEGS }), { status: 200 });
    }));
    render(<SessionTranscript sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: /Full transcript/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Refresh the AI notes with these corrections" }));
    const line = await screen.findByText(/notes may be refreshing already\. A refresh takes about a minute and is several paid AI calls, so asking again waits/);
    expect(line.closest("[role=status]")).toBeTruthy();
    // Never advises a reload, which would throw away a comment being typed (sweep 2026-12-25).
    expect(line.textContent).not.toMatch(/try again|reload/i);
    expect(screen.queryByRole("button", { name: "Refresh the AI notes with these corrections" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Refresh again anyway" })).toBeNull();
    expect(seen.puts).toBe(1);
    expect(seen.gets).toBe(2); // the load, then the read straight after the lost refresh
  });

  // Review round 43: "Refresh again anyway" waits until the route's time is up AND a read that worked shows nothing new.
  // Sweep 2026-12-26 (as RemoteCallComments, review round 46): a read straight after a lost answer can come before the
  // insert still in flight, so "not there" holds Send behind a read-only Check again until the route has had time.
  describe("a read that comes before the comment could have arrived", () => {
    const STILL = /do not show this comment yet, but it may still\s+be on its way\. Send waits until it has had time to arrive/;
    it("holds Send with Check again; once the time is up, Check again offers Send again anyway", async () => {
      const clock = { offset: 0 };
      const seen = stub(() => Promise.reject(new TypeError("Failed to fetch")), [[]], clock);
      await open();
      comment();
      const line = (await screen.findByText(STILL)).closest("[role=status]");
      expect(line).toBeTruthy();
      expect(screen.queryByText(ABSENT)).toBeNull();
      const send = screen.getByRole("button", { name: "Send to the rep" }) as HTMLButtonElement;
      expect(send.disabled).toBe(true);
      fireEvent.click(send);
      expect(seen.posts).toBe(1);
      expect((screen.getByLabelText("Comment for the rep") as HTMLTextAreaElement).value).toBe("Slow down");
      clock.offset = WINDOW_MS + 5000;
      fireEvent.click(screen.getByRole("button", { name: "Check again" }));
      expect(await screen.findByText(ABSENT)).toBeTruthy();
      expect((screen.getByRole("button", { name: "Send to the rep again anyway" }) as HTMLButtonElement).disabled).toBe(false);
      expect(seen.posts).toBe(1);
    });

    it("Check again inside the time that shows nothing keeps Send held; one that fails waits behind Try again", async () => {
      const clock = { offset: 0 };
      const seen = stub(() => Promise.reject(new TypeError("Failed to fetch")), [[], [], "fail"], clock);
      await open();
      comment();
      await screen.findByText(STILL);
      fireEvent.click(screen.getByRole("button", { name: "Check again" }));
      await vi.waitFor(() => expect(seen.commentReads).toBe(2));
      expect(await screen.findByText(/Nothing new yet\./)).toBeTruthy();
      expect((screen.getByRole("button", { name: "Send to the rep" }) as HTMLButtonElement).disabled).toBe(true);
      fireEvent.click(screen.getByRole("button", { name: "Check again" }));
      expect(await screen.findByText(FAILED)).toBeTruthy();
      expect(screen.queryByText(/It still did not load/)).toBeNull();
      expect((screen.getByRole("button", { name: "Send to the rep" }) as HTMLButtonElement).disabled).toBe(true);
    });

    it("reads again by itself when the time is up, and a comment that arrived meanwhile counts as saved", async () => {
      const made = new Date(Date.now() + 1000).toISOString();
      // The first read lands just inside the time, so the next is set for about half a second later.
      const clock = { offset: 0, onRead: (n: number) => { if (n === 1) clock.offset = WINDOW_MS - 400; } };
      stub(() => Promise.reject(new TypeError("Failed to fetch")), [[], [{ id: "c9", kind: "comment", detail: "Slow down", authorId: "mgr", createdAt: made }]], clock);
      await open();
      comment();
      await screen.findByText(STILL);
      expect(await screen.findByText("The server did not answer, but the comment was saved. It is in the call's comments.", undefined, { timeout: 4000 })).toBeTruthy();
    });
  });

  describe("a lost refresh, judged against the route's time", () => {
    const T0 = Date.parse("2026-12-26T10:00:00Z");
    let clock = T0;
    afterEach(() => { vi.restoreAllMocks(); clock = T0; });
    function stubRefresh(put: () => Promise<Response> = () => Promise.reject(new TypeError("Failed to fetch"))) {
      vi.spyOn(Date, "now").mockImplementation(() => clock);
      const seen = { puts: 0, gets: 0, built: "2026-11-23T09:00:00Z" as string, getFails: false };
      vi.stubGlobal("fetch", vi.fn(async (url: string, init?: { method?: string }) => {
        if (url.includes("transcript-edit") && init?.method === "PUT") { seen.puts += 1; return put(); }
        if (url.includes("transcript-edit")) {
          seen.gets += 1;
          if (seen.getFails) return new Response("{}", { status: 500 });
          return new Response(JSON.stringify({ canEdit: true, notesBuiltAt: seen.built, edits: [{ seq: 1, original: "x", editedAt: "2026-11-23T10:00:00Z", editedByName: "Rob", count: 1 }] }), { status: 200 });
        }
        return new Response(JSON.stringify({ segments: SEGS }), { status: 200 });
      }));
      return seen;
    }
    const press = async () => {
      render(<SessionTranscript sessionId="s1" />);
      fireEvent.click(screen.getByRole("button", { name: /Full transcript/ }));
      fireEvent.click(await screen.findByRole("button", { name: "Refresh the AI notes with these corrections" }));
      await screen.findByText(/notes may be refreshing already/);
    };

    it("inside the window, Check again only reads and never offers Refresh again anyway", async () => {
      const seen = stubRefresh();
      await press();
      const gets = seen.gets;
      clock = T0 + 60_000; // a minute later: the route (300 s) may still be running
      fireEvent.click(screen.getByRole("button", { name: "Check again" }));
      expect(await screen.findByText(/Nothing new yet\./)).toBeTruthy();
      expect(seen.gets).toBe(gets + 1);
      expect(screen.queryByRole("button", { name: "Refresh again anyway" })).toBeNull();
      expect(seen.puts).toBe(1);
    });

    it("after the window, a read that worked and shows nothing offers Refresh again anyway, and it sends", async () => {
      const seen = stubRefresh();
      await press();
      clock = T0 + 316_000; // past maxDuration (300 s) plus the 15 s margin
      fireEvent.click(screen.getByRole("button", { name: "Check again" }));
      const line = await screen.findByText(/have not been rewritten after the time a refresh takes, so it probably did not run/);
      expect(line.closest("[role=alert]")).toBeTruthy();
      const again = screen.getByRole("button", { name: "Refresh again anyway" });
      fireEvent.click(again);
      fireEvent.click(again); // a double click asks once
      await screen.findByRole("button", { name: "Check again" });
      expect(seen.puts).toBe(2);
      expect(screen.queryByRole("button", { name: "Refresh again anyway" })).toBeNull();
    });

    it("just before the window ends it still holds; a failed read waits behind Try again; a rewrite says so", async () => {
      const seen = stubRefresh();
      await press();
      clock = T0 + 314_000;
      fireEvent.click(screen.getByRole("button", { name: "Check again" }));
      expect(await screen.findByText(/Nothing new yet\./)).toBeTruthy();
      expect(screen.queryByRole("button", { name: "Refresh again anyway" })).toBeNull();
      seen.getFails = true;
      fireEvent.click(screen.getByRole("button", { name: "Check again" }));
      const failed = await screen.findByText(/they could not be read to check/);
      expect(failed.closest("[role=alert]")).toBeTruthy();
      expect(screen.queryByRole("button", { name: "Refresh again anyway" })).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
      expect(await screen.findByText(/It still did not load\./)).toBeTruthy();
      seen.getFails = false;
      seen.built = "2026-11-23T10:05:00Z";
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
      expect(await screen.findByText(/The AI notes were rewritten from the corrected transcript/)).toBeTruthy();
      expect(seen.puts).toBe(1);
    });

    // Another press's refresh holds the claim (fixer 34 follow-up, review round 50): nothing paid, the button is held.
    const BUSY = "This is still being worked on. Check again in a minute.";
    const pressBusy = async () => {
      render(<SessionTranscript sessionId="s1" />);
      fireEvent.click(screen.getByRole("button", { name: /Full transcript/ }));
      fireEvent.click(await screen.findByRole("button", { name: "Refresh the AI notes with these corrections" }));
      return (await screen.findByText(BUSY)).closest("[role]") as HTMLElement;
    };
    it("a 409 building: held with the route's sentence; after the window a read with nothing frees it with the busy line", async () => {
      const seen = stubRefresh(async () => new Response(JSON.stringify({ error: BUSY, building: true }), { status: 409 }));
      const line = await pressBusy();
      expect(line.getAttribute("role")).toBe("status");
      expect(screen.queryByText(/The server did not answer/)).toBeNull();
      expect(screen.queryByRole("button", { name: "Refresh again anyway" })).toBeNull();
      clock = T0 + 316_000;
      fireEvent.click(screen.getByRole("button", { name: "Check again" }));
      const freed = await screen.findByText("Nothing new has been saved yet. You can run it again; if the earlier run is still going, you will be told, and nothing is run twice.");
      expect(freed.closest("[role=alert]")).toBeTruthy();
      expect(screen.getByRole("button", { name: "Refresh again anyway" })).toBeTruthy();
      expect(seen.puts).toBe(1);
    });
    it("a 409 building whose read fails: held behind Try again with the busy sentence", async () => {
      const seen = stubRefresh(async () => new Response(JSON.stringify({ error: BUSY, building: true }), { status: 409 }));
      render(<SessionTranscript sessionId="s1" />);
      fireEvent.click(screen.getByRole("button", { name: /Full transcript/ }));
      const btn = await screen.findByRole("button", { name: "Refresh the AI notes with these corrections" });
      seen.getFails = true;
      fireEvent.click(btn);
      expect(await screen.findByText(/Couldn't check whether the run already going has saved anything/)).toBeTruthy();
      expect(screen.queryByRole("button", { name: "Refresh again anyway" })).toBeNull();
    });

    // A refresh holds a run claim until its run settles (review round 49), so a 504 is held until that claim goes stale.
    const STOPPED = /^The notes refresh stopped before it finished, so Refresh the AI notes stays off until the server has let go of that run, and nothing is paid for twice\. It comes back /;
    const pressStopped = async () => {
      render(<SessionTranscript sessionId="s1" />);
      fireEvent.click(screen.getByRole("button", { name: /Full transcript/ }));
      fireEvent.click(await screen.findByRole("button", { name: "Refresh the AI notes with these corrections" }));
      return screen.findByText(STOPPED);
    };
    it("a 504: held until the run claim goes stale, then a read that shows nothing offers Refresh again anyway", async () => {
      const seen = stubRefresh(async () => new Response("<html>Gateway Timeout</html>", { status: 504 }));
      // The platform stopped it (review round 50): the stopped line, with when the button comes back.
      await pressStopped();
      expect(screen.queryByText(/notes may be refreshing already/)).toBeNull();
      clock = T0 + 316_000; // past maxDuration (300 s) plus the 15 s margin, but not the claim's minute
      fireEvent.click(screen.getByRole("button", { name: "Check again" }));
      expect(await screen.findByText(/Nothing new yet\./)).toBeTruthy();
      expect(screen.getByText(STOPPED)).toBeTruthy();
      expect(screen.queryByRole("button", { name: "Refresh again anyway" })).toBeNull();
      clock = T0 + claimStaleMs(300) + LOST_MARGIN_MS + 1_000;
      fireEvent.click(screen.getByRole("button", { name: "Check again" }));
      expect(await screen.findByRole("button", { name: "Refresh again anyway" })).toBeTruthy();
      expect(seen.puts).toBe(1);
    });

    // Review round 50: a stopped or busy refresh is kept in this tab per call and set of corrections, so a reload inside
    // the hold keeps Refresh off with the same line.
    const reopen = async () => {
      cleanup();
      render(<SessionTranscript sessionId="s1" />);
      fireEvent.click(screen.getByRole("button", { name: /Full transcript/ }));
    };
    it("a reload inside a stopped refresh's hold holds it again with the stopped line, and nothing is sent", async () => {
      const seen = stubRefresh(async () => new Response("<html>Gateway Timeout</html>", { status: 504 }));
      await pressStopped();
      await reopen();
      expect(await screen.findByText(STOPPED)).toBeTruthy();
      expect(screen.queryByRole("button", { name: "Refresh the AI notes with these corrections" })).toBeNull();
      expect(screen.queryByRole("button", { name: "Refresh again anyway" })).toBeNull();
      expect(seen.puts).toBe(1);
    });
    it("a reload after the notes were rebuilt past the stopped refresh's press holds nothing", async () => {
      const seen = stubRefresh(async () => new Response("<html>Gateway Timeout</html>", { status: 504 }));
      await pressStopped();
      seen.built = new Date(T0 + 30_000).toISOString();
      clock = T0 + 60_000;
      await reopen();
      await screen.findByText("anything else you need");
      expect(screen.queryByText(STOPPED)).toBeNull();
      expect(window.sessionStorage.length).toBe(0);
    });
    it("a reload inside a busy refresh's hold holds it again with the busy line, not as one that did not answer", async () => {
      const seen = stubRefresh(async () => new Response(JSON.stringify({ error: BUSY, building: true }), { status: 409 }));
      await pressBusy();
      await reopen();
      expect(await screen.findByText(BUSY)).toBeTruthy();
      expect(screen.queryByText(/notes may be refreshing already/)).toBeNull();
      expect(screen.queryByRole("button", { name: "Refresh the AI notes with these corrections" })).toBeNull();
      expect(seen.puts).toBe(1);
    });
    // Review round 50 (cross-exam B13): Try again on a busy refresh's failed read keeps the busy sentence.
    it("a 409 building whose read fails, then Try again whose read works: still the busy sentence", async () => {
      const seen = stubRefresh(async () => new Response(JSON.stringify({ error: BUSY, building: true }), { status: 409 }));
      render(<SessionTranscript sessionId="s1" />);
      fireEvent.click(screen.getByRole("button", { name: /Full transcript/ }));
      const btn = await screen.findByRole("button", { name: "Refresh the AI notes with these corrections" });
      seen.getFails = true;
      fireEvent.click(btn);
      await screen.findByText(/Couldn't check whether the run already going has saved anything/);
      seen.getFails = false;
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
      expect(await screen.findByText(BUSY)).toBeTruthy();
      expect(screen.queryByText(/notes may be refreshing already/)).toBeNull();
      expect(seen.puts).toBe(1);
    });
  });
});
