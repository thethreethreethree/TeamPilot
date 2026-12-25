import { describe, it, expect, vi, afterEach } from "vitest";
import { sendVoiceTurn, VOICE_CUT_OFF, VOICE_MAY_HAVE_SENT, VOICE_NOT_SENT } from "../sendVoiceTurn";
import { KEPT_NO_REPLY } from "@/lib/care/sendReadBack";

/**
 * A voice turn's message settles the way a typed one does. The route answers 500 saved:true when it fails after saving
 * the words; voice used to say "Couldn't send to Jeff. Try again." over a saved message, so the customer said it twice.
 */
const SAID = "Do you deliver on Sundays?";
type Post = "throw" | { status: number; body: string };
function serve(post: Post, thread: "kept" | "absent" | "fail", earlier = 0) {
  const said = { authorType: "customer", body: SAID };
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      if (post === "throw") throw new TypeError("Failed to fetch");
      return new Response(post.body, { status: post.status });
    }
    if (thread === "fail") throw new TypeError("Failed to fetch");
    const list = Array.from({ length: earlier }, (_, i) => ({ ...said, id: `old${i}` }));
    if (thread === "kept") list.push({ ...said, id: "new" });
    return new Response(JSON.stringify({ messages: list }), { status: 200 });
  }));
}
function turn(copiesBefore: number | null = 0) {
  const cb = { onMessagesReturned: vi.fn(), onRemoveOptimistic: vi.fn(), onError: vi.fn(), onNotice: vi.fn() };
  const p = sendVoiceTurn({ conversationId: "c1", sessionToken: "t1", transcript: SAID, tempId: "tmp", copiesBefore, ...cb });
  return { p, cb };
}
afterEach(() => vi.unstubAllGlobals());

describe("sendVoiceTurn", () => {
  it("the route's saved:true with the words in the thread: no failure, a status line, the thread shown", async () => {
    serve({ status: 500, body: JSON.stringify({ saved: true }) }, "kept");
    const { p, cb } = turn();
    expect(await p).toEqual({ replied: false });
    expect(cb.onError).not.toHaveBeenCalled();
    expect(cb.onNotice).toHaveBeenCalledWith(KEPT_NO_REPLY);
    expect(cb.onMessagesReturned).toHaveBeenCalledTimes(1);
    expect(cb.onRemoveOptimistic).not.toHaveBeenCalled();
  });
  it("the route's saved:true counts as kept even when the thread cannot be read", async () => {
    serve({ status: 500, body: JSON.stringify({ saved: true }) }, "fail");
    const { p, cb } = turn();
    await p;
    expect(cb.onError).not.toHaveBeenCalled();
    expect(cb.onNotice).toHaveBeenCalledWith(KEPT_NO_REPLY);
    expect(cb.onRemoveOptimistic).not.toHaveBeenCalled();
  });
  it("a dropped connection after the words were saved: no failure, the status line", async () => {
    serve("throw", "kept");
    const { p, cb } = turn();
    await p;
    expect(cb.onError).not.toHaveBeenCalled();
    expect(cb.onNotice).toHaveBeenCalledWith(KEPT_NO_REPLY);
  });
  it("no answer, and the thread shows the words were not kept: says try again", async () => {
    serve("throw", "absent");
    const { p, cb } = turn();
    await p;
    expect(cb.onError).toHaveBeenCalledWith(VOICE_NOT_SENT);
    expect(cb.onNotice).not.toHaveBeenCalled();
  });
  it("no answer and the thread cannot be read: says it may have been sent and drops the optimistic copy", async () => {
    serve({ status: 504, body: "<html>Gateway Timeout</html>" }, "fail");
    const { p, cb } = turn();
    await p;
    expect(cb.onError).toHaveBeenCalledWith(VOICE_MAY_HAVE_SENT);
    expect(cb.onRemoveOptimistic).toHaveBeenCalledWith("tmp");
  });
  it("words said earlier do not count as kept", async () => {
    serve("throw", "absent", 1);
    const { p, cb } = turn(1);
    await p;
    expect(cb.onError).toHaveBeenCalledWith(VOICE_NOT_SENT);
  });
  it("a refusal in the route's words is said as it is", async () => {
    serve({ status: 410, body: JSON.stringify({ error: "This conversation is closed." }) }, "absent");
    const { p, cb } = turn();
    await p;
    expect(cb.onError).toHaveBeenCalledWith("This conversation is closed.");
    expect(cb.onRemoveOptimistic).toHaveBeenCalledWith("tmp");
  });
  it("a reply comes back with the AI's words and the handoff flags", async () => {
    serve({ status: 200, body: JSON.stringify({ messages: [{ authorType: "customer", body: SAID }, { authorType: "ai", body: "Yes, we do." }], aiResponding: false, handoff: true }) }, "absent");
    const { p } = turn();
    expect(await p).toMatchObject({ replied: true, aiReplyText: "Yes, we do.", handedOff: true, freshHandoff: true });
  });
  it("a 2xx cut off reads the thread and never drops the words", async () => {
    serve({ status: 200, body: "" }, "kept");
    const { p, cb } = turn();
    expect(await p).toEqual({ replied: false });
    expect(cb.onRemoveOptimistic).not.toHaveBeenCalled();
    expect(cb.onError).not.toHaveBeenCalled();
    expect(cb.onMessagesReturned).toHaveBeenCalledTimes(1);
  });
  it("a 2xx cut off whose thread cannot be read says it was sent", async () => {
    serve({ status: 200, body: "" }, "fail");
    const { p, cb } = turn();
    await p;
    expect(cb.onError).toHaveBeenCalledWith(VOICE_CUT_OFF);
    expect(cb.onRemoveOptimistic).not.toHaveBeenCalled();
  });
});
