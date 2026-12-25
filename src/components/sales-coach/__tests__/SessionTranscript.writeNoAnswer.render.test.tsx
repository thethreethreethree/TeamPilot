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
import { CALL_COMMENTS_CHANGED } from "@/lib/coach/remote/callCommentsEvent";
import { COMMENT_NO_ANSWER_UNCHECKED } from "@/components/remote-sales/RemoteCallComments";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  who.manager = true;
});
const START = "2026-12-15T10:00:00.000Z";
const SEGS = [
  { speaker: "agent", text: "anything else you need", seq: 1, spoken_at: "2026-12-15T10:00:05.000Z" },
  { speaker: "customer", text: "we need a Spanish menu", seq: 2, spoken_at: "2026-12-15T10:00:29.000Z" },
];
function stub(post: () => Promise<Response>) {
  const seen = { posts: 0 };
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: { method?: string }) => {
    if (init?.method === "POST") { seen.posts += 1; return post(); }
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
  it.each([
    ["no answer", () => Promise.reject(new TypeError("Failed to fetch"))],
    ["a gateway page", async () => new Response("<html>Gateway timeout</html>", { status: 504 })],
  ] as Array<[string, () => Promise<Response>]>)("a comment with %s says it may have been saved, asks the comments to read again, keeps the words", async (_l, answer) => {
    stub(answer);
    const heard = vi.fn();
    window.addEventListener(CALL_COMMENTS_CHANGED, heard);
    await open();
    comment();
    expect((await screen.findByText(COMMENT_NO_ANSWER_UNCHECKED)).getAttribute("role")).toBe("alert");
    expect(heard).toHaveBeenCalledTimes(1);
    expect((screen.getByLabelText("Comment for the rep") as HTMLTextAreaElement).value).toBe("Slow down");
    window.removeEventListener(CALL_COMMENTS_CHANGED, heard);
  });

  it("a comment with no answer holds Send until the words change, then a second send goes", async () => {
    const seen = stub(() => Promise.reject(new TypeError("Failed to fetch")));
    await open();
    comment();
    await screen.findByText(COMMENT_NO_ANSWER_UNCHECKED);
    const send = screen.getByRole("button", { name: "Send to the rep" }) as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    fireEvent.click(send);
    expect(seen.posts).toBe(1);
    fireEvent.change(screen.getByLabelText("Comment for the rep"), { target: { value: "Slow down a little" } });
    expect(send.disabled).toBe(false);
    fireEvent.click(send);
    await vi.waitFor(() => expect(seen.posts).toBe(2));
  });

  // The transcript cannot learn whether the comments panel read again, so its line claims no read.
  it("a comment with no answer says to check, and never that the comments were read again", async () => {
    stub(() => Promise.reject(new TypeError("Failed to fetch")));
    await open();
    comment();
    expect(await screen.findByText("The server did not answer, so the comment may have been saved. Check the call's comments in a moment, then change the words to save it again.")).toBeTruthy();
    expect(screen.queryByText(/read again/)).toBeNull();
  });

  it("reopening the line clears its line, but the same words stay held and the reason stays on screen", async () => {
    const seen = stub(() => Promise.reject(new TypeError("Failed to fetch")));
    await open();
    comment();
    await screen.findByText(COMMENT_NO_ANSWER_UNCHECKED);
    // Close and reopen the same line: the box empties and the result line goes.
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.click(screen.getAllByRole("button", { name: "Comment on this line for the rep" })[0]!);
    expect(screen.queryByText(COMMENT_NO_ANSWER_UNCHECKED)).toBeNull();
    fireEvent.change(screen.getByLabelText("Comment for the rep"), { target: { value: "Slow down" } });
    const send = screen.getByRole("button", { name: "Send to the rep" }) as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    expect(screen.getByText("This comment may have been saved already. Check the call's comments, then change the words to save it again.").getAttribute("role")).toBe("status");
    fireEvent.click(send);
    expect(seen.posts).toBe(1);
    fireEvent.change(screen.getByLabelText("Comment for the rep"), { target: { value: "Slow down here" } });
    expect(screen.queryByText(/This comment may have been saved already/)).toBeNull();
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
  it("an AI notes refresh with no answer says it may be running and holds the button, never try again", async () => {
    const seen = { puts: 0 };
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: { method?: string }) => {
      if (url.includes("transcript-edit") && init?.method === "PUT") { seen.puts += 1; throw new TypeError("Failed to fetch"); }
      if (url.includes("transcript-edit")) return new Response(JSON.stringify({ canEdit: true, edits: [{ seq: 1, original: "x", editedAt: "2026-11-23T10:00:00Z", editedByName: "Rob", count: 1 }] }), { status: 200 });
      return new Response(JSON.stringify({ segments: SEGS }), { status: 200 });
    }));
    render(<SessionTranscript sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: /Full transcript/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Refresh the AI notes with these corrections" }));
    const line = await screen.findByText(/notes may be refreshing already\. A refresh takes about a minute and is several paid AI calls: press Check the notes/);
    expect(line.closest("[role=status]")).toBeTruthy();
    // Never advises a reload, which would throw away a comment being typed (sweep 2026-12-25).
    expect(line.textContent).not.toMatch(/try again|reload/i);
    expect(screen.queryByRole("button", { name: "Refresh the AI notes with these corrections" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Refresh again anyway" })).toBeNull();
    expect(seen.puts).toBe(1);
  });

  // Sweep 2026-12-25: Check the notes reads whether they were rewritten; not yet offers Refresh again anyway, a failed
  // read waits behind Try again, and a rewrite says so.
  it("Check the notes: not rewritten offers Refresh again anyway, a failed read waits behind Try again, a rewrite says so", async () => {
    const seen = { puts: 0, gets: 0, built: "2026-11-23T09:00:00Z" as string, getFails: false };
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: { method?: string }) => {
      if (url.includes("transcript-edit") && init?.method === "PUT") { seen.puts += 1; throw new TypeError("Failed to fetch"); }
      if (url.includes("transcript-edit")) {
        seen.gets += 1;
        if (seen.getFails) return new Response("{}", { status: 500 });
        return new Response(JSON.stringify({ canEdit: true, notesBuiltAt: seen.built, edits: [{ seq: 1, original: "x", editedAt: "2026-11-23T10:00:00Z", editedByName: "Rob", count: 1 }] }), { status: 200 });
      }
      return new Response(JSON.stringify({ segments: SEGS }), { status: 200 });
    }));
    render(<SessionTranscript sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: /Full transcript/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Refresh the AI notes with these corrections" }));
    fireEvent.click(await screen.findByRole("button", { name: "Check the notes" }));
    expect(await screen.findByText(/The notes read just now have not been rewritten yet/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Refresh again anyway" }));
    await screen.findByText(/notes may be refreshing already/);
    expect(seen.puts).toBe(2);
    seen.getFails = true;
    fireEvent.click(screen.getByRole("button", { name: "Check the notes" }));
    const failed = await screen.findByText(/they could not be read to check/);
    expect(failed.closest("[role=alert]")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Refresh again anyway" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/It still did not load\./)).toBeTruthy();
    seen.getFails = false;
    seen.built = "2026-11-23T10:05:00Z";
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/The AI notes were rewritten from the corrected transcript/)).toBeTruthy();
    expect(seen.puts).toBe(2);
  });
});
