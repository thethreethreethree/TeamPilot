// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";

/**
 * Sweep 2026-12-25: a comment or reply whose answer was lost was held until the words changed. Now what the read that
 * follows shows settles it: this press's words in the list (new since the press, mine, in this thread) clear the box;
 * nothing there offers the same words again anyway; a failed read keeps the buttons off behind a Try again that only
 * reads. Also review round 42/43 survivors: an earlier comment or reply with the same words is not this press, words
 * typed since are kept, and a new hold does not start with the last one's " It still did not load.".
 */
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => true, useCurrentUserRole: () => "Member", isCompanyAdminRole: () => false }));
import { RemoteCallComments } from "../RemoteCallComments";
import { COMMENT_ROUTE_MAX_S } from "@/lib/coach/remote/commentRouteWindow";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
// Review round 46: each lost answer here comes back after the comment route's time (COMMENT_ROUTE_MAX_S) plus the margin, so a read
// that works and shows nothing means it was probably not saved. A read inside that time: RemoteCallComments.window.round46.
let clock = Date.parse("2026-12-26T10:00:00Z");
const late = () => {
  clock += (COMMENT_ROUTE_MAX_S + 16) * 1000; // past the route's time plus the margin (review round 47: 60 s now)
};
beforeEach(() => {
  vi.spyOn(Date, "now").mockImplementation(() => clock);
});
afterEach(() => {
  vi.restoreAllMocks();
});
const READ = "/api/coach/sales-session/pitch-recordings/comment?sessionId=";
type M = Record<string, unknown>;
const c1: M = { id: "c1", kind: "comment", atSeconds: 65, label: "Max", detail: "Slow down here", points: null };
const c5: M = { id: "c5", kind: "comment", atSeconds: 80, label: "Max", detail: "Good close", points: null };

/** `reads[i]`: the moments the i-th read returns, or "fail". Reads past the list repeat the last entry. */
function serve(reads: Array<M[] | "fail">) {
  const st = { reads: 0, posts: [] as string[] };
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
    if (url.startsWith(READ)) {
      const r = reads[Math.min(st.reads, reads.length - 1)];
      st.reads += 1;
      if (r === "fail") throw new TypeError("Failed to fetch");
      return new Response(JSON.stringify({ moments: r, viewerId: "mgr", pitchId: "p1", repId: "rep1" }));
    }
    if (init?.method === "POST") {
      st.posts.push(String((JSON.parse(String(init.body)) as { body: string }).body));
      late();
      throw new TypeError("Failed to fetch");
    }
    if (url === "/api/team") return new Response(JSON.stringify({ members: [] }));
    return new Response("{}", { status: 500 });
  }));
  render(<RemoteCallComments sessionId="s1" />);
  return st;
}
const composer = async () => (await screen.findByPlaceholderText("What should the rep hear here?")) as HTMLTextAreaElement;
const toRep = () => screen.getByRole("button", { name: /send to rep/i }) as HTMLButtonElement;
async function openReply(i = 0) {
  fireEvent.click((await screen.findAllByRole("button", { name: "Reply" }))[i]!);
  return screen.getByLabelText("Reply") as HTMLTextAreaElement;
}
const sendReply = () => screen.getByRole("button", { name: /Send reply/ }) as HTMLButtonElement;
const SAVED = "The server did not answer, but the comment was saved. It is in the comments above.";
const SENT = "The server did not answer, but the reply was sent. It is in the replies above.";

describe("a comment whose answer was lost", () => {
  it("the read right after the press shows it: the box clears and says it was saved", async () => {
    serve([[c1], [c1, { id: "c2", kind: "comment", atSeconds: 0, label: "You", detail: "Ask about budget", points: null, authorId: "mgr" }]]);
    const box = await composer();
    fireEvent.change(box, { target: { value: "Ask about budget" } });
    fireEvent.click(toRep());
    expect((await screen.findByText(SAVED)).getAttribute("role")).toBe("status");
    expect(box.value).toBe("");
  });

  it("an earlier comment of mine with the same words is not this press", async () => {
    const mine: M = { id: "c0", kind: "comment", atSeconds: 5, label: "You", detail: "Ask about budget", points: null, authorId: "mgr" };
    const st = serve([[c1, mine]]);
    const box = await composer();
    fireEvent.change(box, { target: { value: "Ask about budget" } });
    fireEvent.click(toRep());
    expect(await screen.findByText(/probably was not saved\. Press a Save button again anyway/)).toBeTruthy();
    expect(box.value).toBe("Ask about budget");
    expect(screen.queryByText(SAVED)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Save privately again anyway" }));
    await waitFor(() => expect(st.posts).toEqual(["Ask about budget", "Ask about budget"]));
  });

  it("a later read that works (the panel's own Try again) settles the hold, and keeps words typed since", async () => {
    const found: M = { id: "c2", kind: "comment", atSeconds: 0, label: "You", detail: "Ask about budget", points: null, authorId: "mgr" };
    serve([[c1], "fail", [c1, found]]);
    const box = await composer();
    fireEvent.change(box, { target: { value: "Ask about budget" } });
    fireEvent.click(toRep());
    await screen.findByText(/the comments could not be read again\./);
    fireEvent.change(box, { target: { value: "Ask about budget. Then timing" } });
    fireEvent.click(within(screen.getByText(/The last refresh did not finish/).closest("[role=alert]") as HTMLElement).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(SAVED)).toBeTruthy();
    expect(box.value).toBe("Ask about budget. Then timing");
  });

  it("a later read that works and does not show it turns the line to again anyway", async () => {
    serve([[c1], "fail", [c1]]);
    const box = await composer();
    fireEvent.change(box, { target: { value: "Ask about budget" } });
    fireEvent.click(toRep());
    await screen.findByText(/the comments could not be read again\./);
    expect(toRep().disabled).toBe(true);
    fireEvent.click(within(screen.getByText(/The last refresh did not finish/).closest("[role=alert]") as HTMLElement).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/probably was not saved\. Press a Save button again anyway/)).toBeTruthy();
    expect(screen.queryByText(/could not be read again/)).toBeNull();
    expect(toRep().disabled).toBe(false);
    expect(box.value).toBe("Ask about budget");
  });

  it("a new hold does not carry the last one's \"It still did not load.\"", async () => {
    serve([[c1], "fail"]);
    const box = await composer();
    fireEvent.change(box, { target: { value: "Ask about budget" } });
    fireEvent.click(toRep());
    const line = await screen.findByText(/the comments could not be read again\./);
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.getByText(/the comments could not be read again\./).textContent).toContain("It still did not load."));
    fireEvent.change(box, { target: { value: "Ask about budget now" } });
    fireEvent.click(toRep());
    await waitFor(() => expect(toRep().disabled).toBe(true));
    await waitFor(() => expect(screen.getByText(/the comments could not be read again\./)).toBeTruthy());
    await waitFor(() => expect(screen.getByRole("button", { name: /Save privately/ }).textContent).toBe("Save privately"));
    expect(screen.getByText(/the comments could not be read again\./).textContent).not.toContain("It still did not load.");
  });
});

describe("a reply whose answer was lost", () => {
  it("the read right after the press shows it: the box clears and says it was sent", async () => {
    serve([[c1], [c1, { id: "r1", kind: "comment", atSeconds: null, label: "You", detail: "Thanks", points: null, authorId: "mgr", parentId: "c1" }]]);
    const box = await openReply();
    fireEvent.change(box, { target: { value: "Thanks" } });
    fireEvent.click(sendReply());
    expect((await screen.findByText(SENT)).getAttribute("role")).toBe("status");
    expect(box.value).toBe("");
  });

  it("an earlier reply of mine in this thread with the same words is not this press", async () => {
    const old: M = { id: "r0", kind: "comment", atSeconds: null, label: "You", detail: "Thanks", points: null, authorId: "mgr", parentId: "c1" };
    const st = serve([[c1, old]]);
    const box = await openReply();
    fireEvent.change(box, { target: { value: "Thanks" } });
    fireEvent.click(sendReply());
    expect(await screen.findByText(/probably was not sent\. Press Send reply again anyway/)).toBeTruthy();
    expect(box.value).toBe("Thanks");
    fireEvent.click(screen.getByRole("button", { name: "Send reply again anyway" }));
    await waitFor(() => expect(st.posts).toEqual(["Thanks", "Thanks"]));
  });

  it("a new reply of mine with the same words in another thread is not this press", async () => {
    serve([[c1, c5], [c1, c5, { id: "r2", kind: "comment", atSeconds: null, label: "You", detail: "Thanks", points: null, authorId: "mgr", parentId: "c5" }]]);
    const box = await openReply(0);
    fireEvent.change(box, { target: { value: "Thanks" } });
    fireEvent.click(sendReply());
    expect(await screen.findByText(/probably was not sent\. Press Send reply again anyway/)).toBeTruthy();
    expect(box.value).toBe("Thanks");
    expect(screen.queryByText(SENT)).toBeNull();
  });

  it("a later read that works settles the hold, and keeps words typed since", async () => {
    const found: M = { id: "r1", kind: "comment", atSeconds: null, label: "You", detail: "Thanks", points: null, authorId: "mgr", parentId: "c1" };
    serve([[c1], "fail", [c1, found]]);
    const box = await openReply();
    fireEvent.change(box, { target: { value: "Thanks" } });
    fireEvent.click(sendReply());
    await screen.findByText(/the thread could not be read again\./);
    expect(sendReply().disabled).toBe(true);
    fireEvent.change(box, { target: { value: "Thanks. One more thing" } });
    fireEvent.click(within(screen.getByText(/The last refresh did not finish/).closest("[role=alert]") as HTMLElement).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(SENT)).toBeTruthy();
    expect(box.value).toBe("Thanks. One more thing");
  });

  it("a new hold does not carry the last one's \"It still did not load.\"", async () => {
    serve([[c1], "fail"]);
    const box = await openReply();
    fireEvent.change(box, { target: { value: "Thanks" } });
    fireEvent.click(sendReply());
    const line = await screen.findByText(/the thread could not be read again\./);
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.getByText(/the thread could not be read again\./).textContent).toContain("It still did not load."));
    fireEvent.change(box, { target: { value: "Thanks, noted" } });
    fireEvent.click(sendReply());
    await waitFor(() => expect(sendReply().textContent).toBe("Send reply"));
    await waitFor(() => expect(sendReply().disabled).toBe(true));
    expect(screen.getByText(/the thread could not be read again\./).textContent).not.toContain("It still did not load.");
  });
});

describe("an edit that is refused", () => {
  it("says so as an alert", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: { method?: string }) => {
      if (url.startsWith(READ)) return new Response(JSON.stringify({ moments: [{ ...c1, authorId: "mgr" }], viewerId: "mgr", pitchId: "p1", repId: "rep1" }));
      if (init?.method === "PATCH") return new Response(JSON.stringify({ error: "That comment can't be changed." }), { status: 403 });
      if (url === "/api/team") return new Response(JSON.stringify({ members: [] }));
      return new Response("{}", { status: 500 });
    }));
    render(<RemoteCallComments sessionId="s1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect((await screen.findByText("That comment can't be changed.")).getAttribute("role")).toBe("alert");
  });
});
