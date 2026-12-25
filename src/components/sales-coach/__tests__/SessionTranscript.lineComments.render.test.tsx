// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

/**
 * Action Mode edits (2026-12-15, "Manager Section Idea"): a manager reading the transcript leaves a comment on a line,
 * at that line's second, sent to the rep; the light bulb is gone and the feature-request flag is kept inside the box.
 */
const who = vi.hoisted(() => ({ manager: true }));
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({
  useIsSalesCoachManager: () => who.manager,
  useCurrentUserRole: () => "member",
  isCompanyAdminRole: () => false,
}));
import { SessionTranscript } from "../SessionTranscript";
import { CALL_COMMENTS_CHANGED } from "@/lib/coach/remote/callCommentsEvent";

const json = (body: unknown, status = 200) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body), text: () => Promise.resolve(JSON.stringify(body)) });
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
function stub(posts: Array<{ url: string; body: unknown }>, status = 200) {
  vi.stubGlobal("fetch", vi.fn((url: string, init?: { method?: string; body?: string }) => {
    if (init?.method === "POST") {
      posts.push({ url, body: JSON.parse(init.body!) });
      return status < 400 ? json({ ok: true, notified: true }) : json({ error: "You can't comment on this call." }, status);
    }
    if (url.includes("transcript-edit")) return json({ canEdit: false, edits: [] });
    return json({ segments: SEGS });
  }));
}
const open = async (props: Record<string, unknown> = {}) => {
  render(<SessionTranscript sessionId="s1" startedAt={START} onSeek={() => {}} featureRequests lineComments {...props} />);
  fireEvent.click(screen.getByRole("button", { name: /Full transcript/ }));
  await screen.findByText("we need a Spanish menu");
};

describe("SessionTranscript manager line comments", () => {
  it("a manager sees an obvious Comment button on every line, and no light bulb", async () => {
    stub([]);
    await open();
    expect(screen.getAllByRole("button", { name: "Comment on this line for the rep" })).toHaveLength(2);
    expect(screen.queryByRole("button", { name: "Flag this line as a feature request" })).toBeNull();
  });

  it("sends the comment to the rep at that line's second, and tells the comments panel", async () => {
    const posts: Array<{ url: string; body: unknown }> = [];
    stub(posts);
    const heard = vi.fn();
    window.addEventListener(CALL_COMMENTS_CHANGED, heard);
    await open();
    fireEvent.click(screen.getAllByRole("button", { name: "Comment on this line for the rep" })[1]!);
    expect(screen.getByText(/lesson for the rep at 0:29/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Comment for the rep"), { target: { value: "  Ask what they watch here " } });
    fireEvent.click(screen.getByRole("button", { name: "Send to the rep" }));
    expect(await screen.findByText(/Sent to the rep/)).toBeTruthy();
    expect(posts).toEqual([{ url: "/api/coach/sales-session/pitch-recordings/comment", body: { sessionId: "s1", timestampS: 29, body: "Ask what they watch here", sendToRep: true, visibility: "everyone", mentions: [] } }]);
    expect(heard).toHaveBeenCalledTimes(1);
    window.removeEventListener(CALL_COMMENTS_CHANGED, heard);
  });

  it("a refusal is shown, and the words stay to try again", async () => {
    stub([], 403);
    await open();
    fireEvent.click(screen.getAllByRole("button", { name: "Comment on this line for the rep" })[0]!);
    fireEvent.change(screen.getByLabelText("Comment for the rep"), { target: { value: "Slow down" } });
    fireEvent.click(screen.getByRole("button", { name: "Send to the rep" }));
    expect(await screen.findByText("You can't comment on this call.")).toBeTruthy();
    expect((screen.getByLabelText("Comment for the rep") as HTMLTextAreaElement).value).toBe("Slow down");
  });

  it("the feature-request flag is kept inside a customer line's comment box", async () => {
    stub([]);
    await open();
    fireEvent.click(screen.getAllByRole("button", { name: "Comment on this line for the rep" })[1]!);
    fireEvent.click(screen.getByRole("button", { name: "Flag as a feature request instead" }));
    expect(screen.getByLabelText("Feature request")).toBeTruthy();
  });

  it("a rep gets no Comment button; their feature-request flag is a labeled button, not an icon", async () => {
    who.manager = false;
    stub([]);
    await open();
    expect(screen.queryByRole("button", { name: "Comment on this line for the rep" })).toBeNull();
    const flag = screen.getByRole("button", { name: "Flag this line as a feature request" });
    expect(flag.textContent).toBe("Feature request");
  });

  it("off without lineComments: no Comment button even for a manager", async () => {
    stub([]);
    await open({ lineComments: false });
    expect(screen.queryByRole("button", { name: "Comment on this line for the rep" })).toBeNull();
  });
});
