// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";

/**
 * The phone reply sheet says what happened (supervisor round 13, 2026-12-24): a refusal because the sign-in ended uses
 * the one signed-out sentence, not the route's "Not authenticated."; no answer at all says the reply may have been sent,
 * and the text stays in the sheet.
 */
import { CareRadialHome } from "../CareRadialHome";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
});
const ok = (b: unknown) => new Response(JSON.stringify(b), { status: 200 });
const posted: string[] = [];
// The conversation read after a send with no answer (sweep 2026-12-26): undefined → a body with no thread (the read
// failed), an array → the thread it shows.
let thread: (() => unknown[] | undefined) | undefined;
const reads: string[] = [];
function stub(post: () => Promise<Response>, threadOf?: () => unknown[] | undefined) {
  posted.length = 0;
  reads.length = 0;
  thread = threadOf;
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
    if (!init?.method && String(u) === "/api/care/agent/conversations/a") {
      reads.push("a");
      const t = thread?.();
      return ok(t ? { messages: t } : {});
    }
    if (init?.method === "POST" && String(u).endsWith("/ask-coach")) return ok({ response: { suggestedRevision: "Coach revision" } });
    if (init?.method === "POST" && String(u).endsWith("/messages")) {
      posted.push(JSON.parse(String(init.body)).body);
      return post();
    }
    if (String(u).startsWith("/api/care/agent/inbox")) return ok({ conversations: [{ id: "a", subject: "Order for Alpha", customer: { name: "Alpha" }, status: "open", priority: "normal" }] });
    return ok({});
  }));
}
async function typeAndSend(text: string) {
  render(<CareRadialHome />);
  await screen.findByText("Tap the glowing center to begin.");
  fireEvent.click(screen.getByRole("button", { name: /Conversations — tap to activate/ }));
  fireEvent.click(await screen.findByRole("button", { name: "Reply" }));
  fireEvent.change(screen.getByLabelText("Type your reply"), { target: { value: text } });
  fireEvent.click(screen.getByRole("button", { name: /Send reply/ }));
}

describe("phone reply sheet", () => {
  it("a refusal because the sign-in ended says the signed-out sentence, and keeps the text", async () => {
    stub(async () => new Response(JSON.stringify({ error: "Not authenticated." }), { status: 401 }));
    await typeAndSend("On its way");
    expect((await screen.findByRole("alert")).textContent).toBe("Your sign-in has ended. Sign in again.");
    expect((screen.getByLabelText("Type your reply") as HTMLTextAreaElement).value).toBe("On its way");
  });

  it("another refusal shows the route's reason", async () => {
    stub(async () => new Response(JSON.stringify({ error: "This conversation is closed." }), { status: 409 }));
    await typeAndSend("On its way");
    expect((await screen.findByRole("alert")).textContent).toBe("This conversation is closed.");
  });

  it("no answer and a read that fails: says the reply may have been sent, keeps the text, and Send waits", async () => {
    stub(async () => { throw new TypeError("Failed to fetch"); });
    await typeAndSend("On its way");
    expect((await screen.findByRole("alert")).textContent).toContain(UNREAD);
    expect((screen.getByLabelText("Type your reply") as HTMLTextAreaElement).value).toBe("On its way");
    expect((screen.getByRole("button", { name: /Send reply/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  // Cross-exam round 16.
  it("a gateway timeout with no sentence says the reply may have been sent", async () => {
    stub(async () => new Response("<html>504</html>", { status: 504 }));
    await typeAndSend("On its way");
    expect((await screen.findByRole("alert")).textContent).toContain(UNREAD);
  });

  it("the box is read-only while the reply sends, so nothing typed meanwhile is lost", async () => {
    let answer: (r: Response) => void = () => {};
    stub(() => new Promise<Response>((r) => (answer = r)));
    await typeAndSend("First part");
    expect((screen.getByLabelText("Type your reply") as HTMLTextAreaElement).readOnly).toBe(true);
    answer(new Response(JSON.stringify({ error: "This conversation is closed." }), { status: 409 }));
    expect((await screen.findByRole("alert")).textContent).toBe("This conversation is closed.");
    const box = screen.getByLabelText("Type your reply") as HTMLTextAreaElement;
    expect(box.readOnly).toBe(false);
    expect(box.value).toBe("First part");
  });

  // Cross-exam round 17: "Use this" rewrote the read-only box while it sent, and the sheet said "Sent." over a revision
  // that was never sent.
  it("the Coach's Use this and Ask Coach wait while the reply sends", async () => {
    let answer: (r: Response) => void = () => {};
    stub(() => new Promise<Response>((r) => (answer = r)));
    render(<CareRadialHome />);
    await screen.findByText("Tap the glowing center to begin.");
    fireEvent.click(screen.getByRole("button", { name: /Conversations — tap to activate/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Reply" }));
    fireEvent.change(screen.getByLabelText("Type your reply"), { target: { value: "original" } });
    fireEvent.click(screen.getByRole("button", { name: /Ask Coach to check this/ }));
    const use = await screen.findByRole("button", { name: "Use this" });
    fireEvent.click(screen.getByRole("button", { name: /Send reply/ }));
    expect((use as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: /Ask Coach to check this/ }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(use);
    expect((screen.getByLabelText("Type your reply") as HTMLTextAreaElement).value).toBe("original");
    answer(new Response(JSON.stringify({ error: "This conversation is closed." }), { status: 409 }));
    await screen.findByRole("alert");
    expect(posted).toEqual(["original"]);
    expect((screen.getByRole("button", { name: "Use this" }) as HTMLButtonElement).disabled).toBe(false);
  });
});

const UNREAD =
  "The server did not answer, so this reply may have been sent, and the conversation could not be read. Use Try again to read it before sending again, so it is not sent twice.";
const ABSENT = "The server did not answer, and the conversation does not show this reply, so it was probably not sent. Tap Send again anyway to send it.";

describe("phone reply sheet: a send with no answer reads the conversation first (sweep 2026-12-26)", () => {
  const tap = async () => {
    fireEvent.click(screen.getByRole("button", { name: /Send (reply|again)/ }));
    await new Promise((r) => setTimeout(r, 30));
  };

  it("the conversation shows the reply: it says it was sent and posts nothing more", async () => {
    stub(async () => { throw new TypeError("Failed to fetch"); }, () => [{ id: "m9", authorType: "agent", authorId: "u1", body: "On its way", isInternalNote: false, createdAt: new Date().toISOString() }]);
    await typeAndSend("On its way");
    expect((await screen.findByRole("status")).textContent).toBe("The server did not answer, but the conversation shows this reply, so it was sent.");
    expect(posted).toEqual(["On its way"]);
  });

  it("an older reply with the same words is not this one: read and absent, Send again anyway sends it once", async () => {
    stub(async () => { throw new TypeError("Failed to fetch"); }, () => [{ id: "m1", authorType: "agent", authorId: "u1", body: "On its way", isInternalNote: false, createdAt: "2026-01-01T00:00:00Z" }]);
    await typeAndSend("On its way");
    expect((await screen.findByRole("alert")).textContent).toBe(ABSENT);
    const again = screen.getByRole("button", { name: "Send again anyway" }) as HTMLButtonElement;
    expect(again.disabled).toBe(false);
    await tap();
    expect(posted).toEqual(["On its way", "On its way"]);
  });

  it("the read fails: Try again only reads, and a second failure says it still did not load", async () => {
    stub(async () => { throw new TypeError("Failed to fetch"); });
    await typeAndSend("On its way");
    const line = await screen.findByRole("alert");
    expect(reads).toEqual(["a"]);
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    await new Promise((r) => setTimeout(r, 30));
    expect(reads).toEqual(["a", "a"]);
    expect(posted).toEqual(["On its way"]);
    expect(screen.getByRole("alert").textContent).toContain(`${UNREAD} It still did not load.`);
    await tap();
    expect(posted).toEqual(["On its way"]);
  });

  it("Try again whose read then shows nothing turns Send into Send again anyway", async () => {
    let readable = false;
    stub(async () => { throw new TypeError("Failed to fetch"); }, () => (readable ? [] : undefined));
    await typeAndSend("On its way");
    const line = await screen.findByRole("alert");
    readable = true;
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.getByRole("alert").textContent).toBe(ABSENT);
    expect((screen.getByRole("button", { name: "Send again anyway" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("a read refused by the server is a failed read, never 'not sent', whatever its body holds", async () => {
    stub(async () => { throw new TypeError("Failed to fetch"); });
    const base = fetch as unknown as (u: string, i?: RequestInit) => Promise<Response>;
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) =>
      !init?.method && String(u) === "/api/care/agent/conversations/a"
        ? (reads.push("a"), new Response(JSON.stringify({ messages: [] }), { status: 500 }))
        : base(u, init)));
    await typeAndSend("On its way");
    expect((await screen.findByRole("alert")).textContent).toContain(UNREAD);
    expect((screen.getByRole("button", { name: /Send reply/ }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe("phone reply sheet: a reply that may already have been sent (cross-exam round 19)", () => {
  const tap = async () => {
    fireEvent.click(screen.getByRole("button", { name: /Send (reply|again)/ }));
    await new Promise((r) => setTimeout(r, 30));
  };

  it("after no answer whose read could not be done, the next tap posts nothing", async () => {
    stub(async () => { throw new TypeError("Failed to fetch"); });
    await typeAndSend("On its way");
    await screen.findByRole("alert");
    await tap();
    expect(posted).toEqual(["On its way"]);
    expect(screen.getByRole("alert").textContent).toContain(UNREAD);
  });

  it("the route's may-have-landed 500 reads the conversation too, and Send again anyway then sends", async () => {
    stub(async () => new Response(JSON.stringify({ error: "Couldn't confirm the message was posted. Check the conversation before sending it again.", mayHaveLanded: true }), { status: 500 }), () => []);
    await typeAndSend("On its way");
    expect((await screen.findByRole("alert")).textContent).toBe(ABSENT);
    await tap();
    expect(posted).toEqual(["On its way", "On its way"]);
  });

  it("a plain refusal does not ask: nothing reached the customer", async () => {
    stub(async () => new Response(JSON.stringify({ error: "This conversation is closed." }), { status: 409 }));
    await typeAndSend("On its way");
    await screen.findByRole("alert");
    await tap();
    expect(posted).toEqual(["On its way", "On its way"]);
  });

  it("changing the words sends without asking", async () => {
    stub(async () => { throw new TypeError("Failed to fetch"); });
    await typeAndSend("On its way");
    await screen.findByRole("alert");
    fireEvent.change(screen.getByLabelText("Type your reply"), { target: { value: "On its way today" } });
    await tap();
    expect(posted).toEqual(["On its way", "On its way today"]);
  });

  it("a refusal because the sign-in ended does not ask next time, even with no sentence: it never reached the customer", async () => {
    stub(async () => new Response("", { status: 401 }));
    await typeAndSend("On its way");
    await screen.findByRole("alert");
    await tap();
    expect(posted).toEqual(["On its way", "On its way"]);
  });

  it("asks again when the words were changed and changed back after the question", async () => {
    stub(async () => { throw new TypeError("Failed to fetch"); }, () => []);
    await typeAndSend("On its way");
    await screen.findByRole("alert"); // read: not there, so the sheet offers Send again anyway
    fireEvent.change(screen.getByLabelText("Type your reply"), { target: { value: "On its way!" } });
    fireEvent.change(screen.getByLabelText("Type your reply"), { target: { value: "On its way" } });
    await tap();
    expect(posted).toEqual(["On its way"]);
    expect(screen.getByRole("alert").textContent).toMatch(/customer may still have them/);
  });

  it("no answer, Send again, and that send is refused: the next tap still asks (cross-exam round 21)", async () => {
    let n = 0;
    stub(async () => {
      n += 1;
      if (n === 1) throw new TypeError("Failed to fetch");
      return new Response(JSON.stringify({ error: "Not authenticated." }), { status: 401 });
    }, () => []);
    await typeAndSend("On its way");
    await screen.findByRole("alert"); // read: not there
    await tap(); // Send again anyway: refused for the ended sign-in
    expect(posted).toEqual(["On its way", "On its way"]);
    await tap(); // still asks: the first send may have reached the customer
    expect(posted).toEqual(["On its way", "On its way"]);
    expect(screen.getByRole("alert").textContent).toMatch(/customer may (still|already) have them/);
  });

  it("once sent again on purpose and answered, the same words later go without the question", async () => {
    let n = 0;
    stub(async () => (++n === 1 ? new Response(JSON.stringify({ error: "x", mayHaveLanded: true }), { status: 500 }) : ok({ ok: true })), () => []);
    await typeAndSend("On its way");
    await screen.findByRole("alert");
    await tap();
    expect(posted).toEqual(["On its way", "On its way"]);
    await screen.findByText("Sent.");
    await new Promise((r) => setTimeout(r, 1600));
    fireEvent.click(await screen.findByRole("button", { name: "Reply" }));
    fireEvent.change(screen.getByLabelText("Type your reply"), { target: { value: "On its way" } });
    await tap();
    expect(posted).toEqual(["On its way", "On its way", "On its way"]);
  });
});

describe("phone reply sheet: Ask Coach with no answer (sweep 2026-12-26)", () => {
  it("says no reply came back, announced, and keeps the draft", async () => {
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
      if (init?.method === "POST" && String(u).endsWith("/ask-coach")) throw new TypeError("Failed to fetch");
      if (String(u).startsWith("/api/care/agent/inbox")) return ok({ conversations: [{ id: "a", subject: "Order for Alpha", customer: { name: "Alpha" }, status: "open", priority: "normal" }] });
      return ok({});
    }));
    render(<CareRadialHome />);
    await screen.findByText("Tap the glowing center to begin.");
    fireEvent.click(screen.getByRole("button", { name: /Conversations — tap to activate/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Reply" }));
    fireEvent.change(screen.getByLabelText("Type your reply"), { target: { value: "draft words" } });
    fireEvent.click(screen.getByRole("button", { name: /Ask Coach to check this/ }));
    expect((await screen.findByRole("alert")).textContent).toBe("The server did not answer, so no reply came back.");
    expect((screen.getByLabelText("Type your reply") as HTMLTextAreaElement).value).toBe("draft words");
  });
});
