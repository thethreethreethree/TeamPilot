// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, waitFor, fireEvent } from "@testing-library/react";

/**
 * A comment or reply whose answer never arrived (2026-12-24) said "Could not reach the server" with the words still in
 * the box, so a second press posted it twice (and told the rep twice). Now it says it may have been saved, reads the
 * comments again, and keeps the words.
 */
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({
  useIsSalesCoachManager: () => true,
  useCurrentUserRole: () => "Member",
  isCompanyAdminRole: () => false,
}));
import { RemoteCallComments } from "../RemoteCallComments";
import { COMMENT_ROUTE_MAX_S } from "@/lib/coach/remote/commentRouteWindow";

const READ = "/api/coach/sales-session/pitch-recordings/comment?sessionId=";
const POST = "/api/coach/sales-session/pitch-recordings/comment";
const REPLY = "/api/coach/sales-session/pitch-recordings/reply";
const ok = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }));
let reads = 0;
let post: () => Promise<Response>;

beforeEach(() => {
  reads = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string, init?: { method?: string }) => {
      if (url.startsWith(READ)) {
        reads += 1;
        return ok({
          moments: [{ id: "c1", kind: "comment", atSeconds: 65, label: "Max", detail: "Slow down here", points: null }],
          viewerId: "mgr",
          pitchId: "p1",
          repId: "rep1",
        });
      }
      if ((url === POST || url === REPLY) && init?.method === "POST") {
        late();
        return post();
      }
      if (url === "/api/team") return ok({ members: [] });
      return ok({}, 500);
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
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

async function writeComment() {
  render(<RemoteCallComments sessionId="s1" />);
  const box = await screen.findByPlaceholderText("What should the rep hear here?");
  fireEvent.change(box, { target: { value: "Ask about budget" } });
  return box as HTMLTextAreaElement;
}

describe("a comment whose answer never arrived", () => {
  it("reads the comments again, says what that read found, keeps the words", async () => {
    post = () => Promise.reject(new TypeError("Failed to fetch"));
    const box = await writeComment();
    const before = reads;
    fireEvent.click(screen.getByRole("button", { name: /send to rep/i }));
    expect(await screen.findByText(/do not show this comment, so it probably was not saved/)).toBeTruthy();
    await waitFor(() => expect(reads).toBeGreaterThan(before));
    expect(box.value).toBe("Ask about budget");
  });

  it("a gateway page with no sentence reads the same", async () => {
    post = () => Promise.resolve(new Response("<html>502</html>", { status: 502 }));
    await writeComment();
    fireEvent.click(screen.getByRole("button", { name: /send to rep/i }));
    expect(await screen.findByText(/do not show this comment, so it probably was not saved/)).toBeTruthy();
  });

  // The shared rule counts a timeout (408); this screen's copy did not.
  it("a timeout with no sentence reads the same", async () => {
    post = () => Promise.resolve(new Response("", { status: 408 }));
    await writeComment();
    fireEvent.click(screen.getByRole("button", { name: /send to rep/i }));
    expect(await screen.findByText(/do not show this comment, so it probably was not saved/)).toBeTruthy();
  });

  it("a saved comment whose answer was cut off clears the box and says saved", async () => {
    post = () => Promise.resolve(new Response('{"comment":', { status: 200 }));
    const box = await writeComment();
    fireEvent.click(screen.getByRole("button", { name: /send to rep/i }));
    expect(await screen.findByText("Saved at 0:00.")).toBeTruthy();
    expect(box.value).toBe("");
  });

  it("signed out says the sign-in has ended", async () => {
    post = () => ok({ error: "Unauthorized" }, 401);
    await writeComment();
    fireEvent.click(screen.getByRole("button", { name: /send to rep/i }));
    expect(await screen.findByText("Your sign-in has ended. Sign in again.")).toBeTruthy();
  });

  it("a refusal shows the route's sentence", async () => {
    post = () => ok({ error: "Keep comments to 2000 characters." }, 400);
    await writeComment();
    fireEvent.click(screen.getByRole("button", { name: /send to rep/i }));
    expect(await screen.findByText("Keep comments to 2000 characters.")).toBeTruthy();
  });
});

describe("a reply whose answer never arrived", () => {
  it("reads the thread again, says what that read found, keeps the words", async () => {
    render(<RemoteCallComments sessionId="s1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Reply" }));
    fireEvent.change(screen.getByLabelText("Reply"), { target: { value: "Will do" } });
    post = () => Promise.reject(new TypeError("Failed to fetch"));
    const before = reads;
    fireEvent.click(screen.getByRole("button", { name: "Send reply" }));
    expect(await screen.findByText(/does not show this reply, so it probably was not sent/)).toBeTruthy();
    await waitFor(() => expect(reads).toBeGreaterThan(before));
    expect((screen.getByLabelText("Reply") as HTMLTextAreaElement).value).toBe("Will do");
  });

  it("a gateway page with no sentence reads the same", async () => {
    render(<RemoteCallComments sessionId="s1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Reply" }));
    fireEvent.change(screen.getByLabelText("Reply"), { target: { value: "Will do" } });
    post = () => Promise.resolve(new Response("<html>504</html>", { status: 504 }));
    fireEvent.click(screen.getByRole("button", { name: "Send reply" }));
    expect(await screen.findByText(/does not show this reply, so it probably was not sent/)).toBeTruthy();
  });

  it("a timeout on a reply reads the same", async () => {
    render(<RemoteCallComments sessionId="s1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Reply" }));
    fireEvent.change(screen.getByLabelText("Reply"), { target: { value: "Will do" } });
    post = () => Promise.resolve(new Response("", { status: 408 }));
    fireEvent.click(screen.getByRole("button", { name: "Send reply" }));
    expect(await screen.findByText(/does not show this reply, so it probably was not sent/)).toBeTruthy();
  });

  // Cross-exam round 32 held the words; sweep 2026-12-25: a read that worked and does not show the reply offers the same
  // words again, on an explicit press.
  it("after no answer and a read that shows nothing, Send reply again anyway sends the same words", async () => {
    render(<RemoteCallComments sessionId="s1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Reply" }));
    fireEvent.change(screen.getByLabelText("Reply"), { target: { value: "Will do" } });
    let posts = 0;
    post = () => { posts += 1; return Promise.reject(new TypeError("Failed to fetch")); };
    fireEvent.click(screen.getByRole("button", { name: "Send reply" }));
    expect(await screen.findByText(/probably was not sent\. Press Send reply again anyway/)).toBeTruthy();
    const send = screen.getByRole("button", { name: "Send reply again anyway" }) as HTMLButtonElement;
    expect(send.disabled).toBe(false);
    fireEvent.click(send);
    await waitFor(() => expect(posts).toBe(2));
    expect((screen.getByLabelText("Reply") as HTMLTextAreaElement).value).toBe("Will do");
  });

  it("a reply that answers keeps the box open with words typed while it sent", async () => {
    render(<RemoteCallComments sessionId="s1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Reply" }));
    fireEvent.change(screen.getByLabelText("Reply"), { target: { value: "Will do" } });
    let release: (r: Response) => void = () => {};
    post = () => new Promise<Response>((r) => { release = r; });
    fireEvent.click(screen.getByRole("button", { name: "Send reply" }));
    fireEvent.change(screen.getByLabelText("Reply"), { target: { value: "Will do. Also the close" } });
    release(new Response(JSON.stringify({ ok: true }), { status: 200 }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Send reply" })).toBeTruthy());
    await new Promise((r) => setTimeout(r, 20));
    expect((screen.getByLabelText("Reply") as HTMLTextAreaElement).value).toBe("Will do. Also the close");
  });
});

describe("a comment after no answer", () => {
  it("after a read that shows nothing, both Save buttons offer the same words again anyway", async () => {
    let posts = 0;
    post = () => { posts += 1; return Promise.reject(new TypeError("Failed to fetch")); };
    const box = await writeComment();
    fireEvent.click(screen.getByRole("button", { name: /send to rep/i }));
    expect(await screen.findByText(/probably was not saved\. Press a Save button again anyway/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Save privately again anyway" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Save and send to rep again anyway" }));
    await waitFor(() => expect(posts).toBe(2));
    expect(box.value).toBe("Ask about budget");
    fireEvent.change(box, { target: { value: "Ask about budget first" } });
    expect(screen.getByRole("button", { name: "Save and send to rep" })).toBeTruthy();
  });
});

/**
 * Supervisor: after no answer the line said "The comments were read again" without checking that the read worked. A
 * failed read (common right after a dropped connection) left the old list on screen, the person found nothing there and
 * pressed again. The line now says which, and a failed read keeps the comments already shown.
 */
describe("what the read after a lost answer found", () => {
  const moment = (id: string, detail: string, atSeconds: number) => ({ id, kind: "comment", atSeconds, label: "Max", detail, points: null });
  function serve(second: "works" | "fails", write: () => Promise<Response> = () => Promise.reject(new TypeError("Failed to fetch"))) {
    let n = 0;
    vi.stubGlobal("fetch", vi.fn((url: string, init?: { method?: string }) => {
      if (url.startsWith(READ)) {
        n += 1;
        if (n > 1 && second === "fails") return Promise.reject(new TypeError("Failed to fetch"));
        const moments = n === 1 ? [moment("c1", "Slow down here", 65)] : [moment("c1", "Slow down here", 65), moment("c2", "Ask about budget", 0)];
        return ok({ moments, viewerId: "mgr", pitchId: "p1", repId: "rep1" });
      }
      if ((url === POST || url === REPLY) && init?.method === "POST") {
        late();
        return write();
      }
      if (url === "/api/team") return ok({ members: [] });
      return ok({}, 500);
    }));
  }

  it("a comment, and a re-read that works: says the comments were read again, and shows the comment it found", async () => {
    serve("works");
    await writeComment();
    fireEvent.click(screen.getByRole("button", { name: /send to rep/i }));
    const line = await screen.findByText("The server did not answer, and the comments read again do not show this comment, so it probably was not saved. Press a Save button again anyway to save it.");
    expect(line.getAttribute("role")).toBe("alert");
    // The box still holds the words, so the comment read back is the one outside it.
    expect(screen.getAllByText("Ask about budget").some((e) => e.tagName !== "TEXTAREA")).toBe(true);
  });

  it("a comment, and a re-read that fails: says the comments could not be read, and keeps the comments shown", async () => {
    serve("fails");
    const box = await writeComment();
    fireEvent.click(screen.getByRole("button", { name: /send to rep/i }));
    expect(await screen.findByText(/^The server did not answer, so the comment may have been saved, and the comments could not be read again\. The Save buttons wait until Try again reads them, so it is not saved twice\./)).toBeTruthy();
    expect(screen.queryByText(/were read again/)).toBeNull();
    expect(screen.getByText("Slow down here")).toBeTruthy();
    expect(screen.queryByText(/Couldn.t load the comments on this call/)).toBeNull();
    expect(box.value).toBe("Ask about budget");
    expect((screen.getByRole("button", { name: /send to rep/i }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("a reply, and a re-read that fails: says the thread could not be read, and keeps the words", async () => {
    serve("fails");
    render(<RemoteCallComments sessionId="s1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Reply" }));
    fireEvent.change(screen.getByLabelText("Reply"), { target: { value: "Will do" } });
    fireEvent.click(screen.getByRole("button", { name: "Send reply" }));
    expect(await screen.findByText(/^The server did not answer, so the reply may have been sent, and the thread could not be read again\. Send reply waits until Try again reads it, so it is not sent twice\./)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Send reply" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("Slow down here")).toBeTruthy();
    expect((screen.getByLabelText("Reply") as HTMLTextAreaElement).value).toBe("Will do");
  });

  it("a reply, and a re-read that works: says the thread was read again", async () => {
    serve("works");
    render(<RemoteCallComments sessionId="s1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Reply" }));
    fireEvent.change(screen.getByLabelText("Reply"), { target: { value: "Will do" } });
    fireEvent.click(screen.getByRole("button", { name: "Send reply" }));
    expect(await screen.findByText("The server did not answer, and the thread read again does not show this reply, so it probably was not sent. Press Send reply again anyway to send it.")).toBeTruthy();
    expect(screen.getByText("Ask about budget")).toBeTruthy();
  });

  // Cross-exam round 36, D4: nudging the At time freed the same words to post twice and tell the rep twice. The hold is
  // on the words alone, as RecordingsTab holds.
  it("the hold is on the words alone: moving the At time does not free them", async () => {
    serve("fails");
    await writeComment();
    fireEvent.click(screen.getByRole("button", { name: /send to rep/i }));
    await screen.findByText(/The Save buttons wait until Try again reads them/);
    const toRep = screen.getByRole("button", { name: /send to rep/i }) as HTMLButtonElement;
    const priv = screen.getByRole("button", { name: /Save privately/ }) as HTMLButtonElement;
    expect(toRep.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("At"), { target: { value: "1:06" } });
    expect(toRep.disabled).toBe(true);
    expect(priv.disabled).toBe(true);
  });

  it("when another line takes the place of the hold's, the reason comes back with the held words", async () => {
    let writes = 0;
    serve("works", () => (++writes === 1 ? Promise.reject(new TypeError("Failed to fetch")) : ok({ error: "Keep comments to 2000 characters." }, 400)));
    const box = await writeComment();
    fireEvent.click(screen.getByRole("button", { name: /send to rep/i }));
    const HOLD = "The server did not answer, and the comments read again do not show this comment, so it probably was not saved. Press a Save button again anyway to save it.";
    await screen.findByText(HOLD);
    fireEvent.change(box, { target: { value: "Ask about budget now" } });
    expect(screen.queryByText(HOLD)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /send to rep/i }));
    expect((await screen.findByText("Keep comments to 2000 characters.")).getAttribute("role")).toBe("alert");
    fireEvent.change(box, { target: { value: "Ask about budget" } });
    expect(screen.getByRole("button", { name: "Save and send to rep again anyway" })).toBeTruthy();
    expect(screen.getByText(HOLD).getAttribute("role")).toBe("alert");
  });
});
