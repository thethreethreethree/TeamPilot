// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { LiveTipBox } from "../LiveTipBox";
import { LIVE_TIP_SENT } from "../CallLiveTips";

/**
 * The listener's tip box (C-CI-34, 2027-01-02): one key per press, reused when the same words are sent again after an
 * unclear answer; words typed while sending are kept; a refusal says why; an ended call closes the box.
 */
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
type Sent = { text: string; key: string };
function stub(answers: Array<() => Response | Promise<Response>>) {
  const sent: Sent[] = [];
  let i = 0;
  vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
    sent.push(JSON.parse(String(init?.body)) as Sent);
    const a = answers[Math.min(i, answers.length - 1)]!;
    i += 1;
    return a();
  }));
  return sent;
}
const ok = () => new Response(JSON.stringify({ tip: { id: 1 } }), { status: 201 });
const box = () => screen.getByLabelText(/Tip for the rep/) as HTMLInputElement;
const type = (v: string) => fireEvent.change(box(), { target: { value: v } });
const send = () => fireEvent.click(screen.getByRole("button", { name: /Send/ }));

describe("the live tip box", () => {
  it("sends the trimmed words with a key, clears the box, says so and tells the list", async () => {
    const sent = stub([ok]);
    const heard = vi.fn();
    window.addEventListener(LIVE_TIP_SENT, heard);
    render(<LiveTipBox sessionId="s1" />);
    type("  Ask about their timeline ");
    send();
    await waitFor(() => expect(screen.getByRole("status").textContent).toMatch(/^Sent to the rep\. It shows on their call screen, or on the call.s page if their screen is from before an update\.$/));
    window.removeEventListener(LIVE_TIP_SENT, heard);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.text).toBe("Ask about their timeline");
    expect(sent[0]!.key).toMatch(/^[0-9a-f-]{36}$/);
    expect(box().value).toBe("");
    expect(heard).toHaveBeenCalledTimes(1);
  });
  it("words typed while it was sending are kept", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    stub([async () => { await gate; return ok(); }]);
    render(<LiveTipBox sessionId="s1" />);
    type("Slow down");
    send();
    type("Slow down and ask about budget");
    release();
    await waitFor(() => expect(screen.getByRole("status").textContent).toMatch(/^Sent to the rep\. It shows on their call screen, or on the call.s page if their screen is from before an update\.$/));
    expect(box().value).toBe("Slow down and ask about budget");
  });
  it("an unclear answer keeps the words and says a resend won't double; the resend carries the same key", async () => {
    const sent = stub([() => new Response("{}", { status: 503 }), ok]);
    render(<LiveTipBox sessionId="s1" />);
    type("Name the next step");
    send();
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/won't send it twice/));
    expect(box().value).toBe("Name the next step");
    send();
    await waitFor(() => expect(screen.getByRole("status").textContent).toMatch(/^Sent to the rep\. It shows on their call screen, or on the call.s page if their screen is from before an update\.$/));
    expect(sent.map((s) => s.key)).toEqual([sent[0]!.key, sent[0]!.key]);
  });
  it("a network failure is unclear too; words changed afterwards are a new press with a new key", async () => {
    const sent: Sent[] = [];
    let n = 0;
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
      sent.push(JSON.parse(String(init?.body)) as Sent);
      n += 1;
      if (n === 1) throw new TypeError("offline");
      return ok();
    }));
    render(<LiveTipBox sessionId="s1" />);
    type("Pause");
    send();
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/Couldn't tell/));
    type("Pause here");
    send();
    await waitFor(() => expect(screen.getByRole("status").textContent).toMatch(/^Sent to the rep\. It shows on their call screen, or on the call.s page if their screen is from before an update\.$/));
    expect(sent[1]!.key).not.toBe(sent[0]!.key);
  });
  it("a refusal says why and keeps the words; a busy server says nothing was sent", async () => {
    stub([
      () => new Response(JSON.stringify({ error: "Tips go to the rep from someone listening to the call. Press Listen first." }), { status: 403 }),
      () => new Response("{}", { status: 429 }),
    ]);
    render(<LiveTipBox sessionId="s1" />);
    type("Hi");
    send();
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/Press Listen first/));
    expect(box().value).toBe("Hi");
    send();
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/busy right now, so the tip wasn't sent/));
  });
  it("an ended call says so and closes the box, keeping the words", async () => {
    stub([() => new Response(JSON.stringify({ ended: true, error: "The call has ended, so the tip wasn't sent." }), { status: 409 })]);
    render(<LiveTipBox sessionId="s1" />);
    type("Too late");
    send();
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/has ended/));
    expect(box().disabled).toBe(true);
    expect(box().value).toBe("Too late");
  });
});

describe("cross-exam round 69: a busy answer keeps the press's key", () => {
  it("the same words sent again after a 429 carry the same key, so the rep gets one tip", async () => {
    const sent = stub([() => new Response("{}", { status: 429 }), ok]);
    render(<LiveTipBox sessionId="s1" />);
    type("Ask about their timeline");
    send();
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/busy right now/));
    send();
    await waitFor(() => expect(screen.getByRole("status").textContent).toMatch(/^Sent to the rep\. It shows on their call screen, or on the call.s page if their screen is from before an update\.$/));
    expect(sent).toHaveLength(2);
    expect(sent[1]!.key).toBe(sent[0]!.key);
  });
});

describe("cross-exam round 70: a network failure keeps the press's key", () => {
  it("the same words sent again after a thrown fetch carry the same key, so the rep gets one tip", async () => {
    const sent: Sent[] = [];
    let n = 0;
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
      sent.push(JSON.parse(String(init?.body)) as Sent);
      n += 1;
      if (n === 1) throw new TypeError("offline");
      return ok();
    }));
    render(<LiveTipBox sessionId="s1" />);
    type("Pause");
    send();
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/Couldn't tell/));
    send();
    await waitFor(() => expect(screen.getByRole("status").textContent).toMatch(/^Sent to the rep\./));
    expect(sent).toHaveLength(2);
    expect(sent[1]!.key).toBe(sent[0]!.key);
  });
});
