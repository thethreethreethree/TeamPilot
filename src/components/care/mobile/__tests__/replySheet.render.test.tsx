// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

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
function stub(post: () => Promise<Response>) {
  posted.length = 0;
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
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

  it("no answer says the reply may have been sent, and keeps the text", async () => {
    stub(async () => { throw new TypeError("Failed to fetch"); });
    await typeAndSend("On its way");
    expect((await screen.findByRole("alert")).textContent).toBe("Couldn't reach the server, so this reply may have been sent. Check the conversation before sending it again.");
    expect((screen.getByLabelText("Type your reply") as HTMLTextAreaElement).value).toBe("On its way");
  });

  // Cross-exam round 16.
  it("a gateway timeout with no sentence says the reply may have been sent", async () => {
    stub(async () => new Response("<html>504</html>", { status: 504 }));
    await typeAndSend("On its way");
    expect((await screen.findByRole("alert")).textContent).toBe("Couldn't reach the server, so this reply may have been sent. Check the conversation before sending it again.");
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

describe("phone reply sheet: a reply that may already have been sent (cross-exam round 19)", () => {
  const tap = async () => {
    fireEvent.click(screen.getByRole("button", { name: /Send (reply|again)/ }));
    await new Promise((r) => setTimeout(r, 30));
  };

  it("after no answer, the next tap asks instead of posting the same words again", async () => {
    stub(async () => { throw new TypeError("Failed to fetch"); });
    await typeAndSend("On its way");
    await screen.findByRole("alert");
    await tap();
    expect(posted).toEqual(["On its way"]);
    expect(screen.getByRole("alert").textContent).toMatch(/customer may already have them/);
    expect(screen.getByRole("button", { name: "Send again" })).toBeTruthy();
  });

  it("the route's may-have-landed 500 asks too, and Send again then sends", async () => {
    stub(async () => new Response(JSON.stringify({ error: "Couldn't confirm the message was posted. Check the conversation before sending it again.", mayHaveLanded: true }), { status: 500 }));
    await typeAndSend("On its way");
    await screen.findByRole("alert");
    await tap();
    expect(posted).toEqual(["On its way"]);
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
    stub(async () => { throw new TypeError("Failed to fetch"); });
    await typeAndSend("On its way");
    await screen.findByRole("alert");
    await tap();
    fireEvent.change(screen.getByLabelText("Type your reply"), { target: { value: "On its way!" } });
    fireEvent.change(screen.getByLabelText("Type your reply"), { target: { value: "On its way" } });
    await tap();
    expect(posted).toEqual(["On its way"]);
  });

  it("no answer, Send again, and that send is refused: the next tap still asks (cross-exam round 21)", async () => {
    let n = 0;
    stub(async () => {
      n += 1;
      if (n === 1) throw new TypeError("Failed to fetch");
      return new Response(JSON.stringify({ error: "Not authenticated." }), { status: 401 });
    });
    await typeAndSend("On its way");
    await screen.findByRole("alert");
    await tap(); // asks
    await tap(); // Send again: refused for the ended sign-in
    expect(posted).toEqual(["On its way", "On its way"]);
    await tap(); // still asks: the first send may have reached the customer
    expect(posted).toEqual(["On its way", "On its way"]);
    expect(screen.getByRole("alert").textContent).toMatch(/customer may already have them/);
  });

  it("once sent again on purpose and answered, the same words later go without the question", async () => {
    let n = 0;
    stub(async () => (++n === 1 ? new Response(JSON.stringify({ error: "x", mayHaveLanded: true }), { status: 500 }) : ok({ ok: true })));
    await typeAndSend("On its way");
    await screen.findByRole("alert");
    await tap();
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
