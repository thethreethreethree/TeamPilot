// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

/**
 * The reply typed on the phone is never wiped (founder 2026-12-24): a stray tap on the dimmed area or the X closed the
 * sheet and threw the reply away, and Reply opened empty again. It is now kept for its own conversation in the same
 * store the desktop inbox uses, forgotten once it is sent, kept after a clear refusal, and never kept when the answer
 * never came (the customer may have it). A desktop internal note is never brought back here as a customer reply.
 */
import { CareRadialHome } from "../CareRadialHome";
import { keepReplyDraft, readKeptReplyDraft } from "@/lib/care/keptReplyDraft";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
});
const ok = (b: unknown) => new Response(JSON.stringify(b), { status: 200 });
function stub(post: () => Promise<Response> = async () => ok({ ok: true })) {
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
    if (init?.method === "POST" && String(u).endsWith("/messages")) return post();
    if (String(u).startsWith("/api/care/agent/inbox")) return ok({ conversations: [{ id: "a", subject: "Order for Alpha", customer: { name: "Alpha" }, status: "open", priority: "normal" }] });
    return ok({});
  }));
}
async function openReply() {
  fireEvent.click(await screen.findByRole("button", { name: "Reply" }));
  return screen.getByLabelText("Type your reply") as HTMLTextAreaElement;
}
async function start() {
  render(<CareRadialHome />);
  await screen.findByText("Tap the glowing center to begin.");
  fireEvent.click(screen.getByRole("button", { name: /Conversations — tap to activate/ }));
}

describe("phone reply: what was typed is kept", () => {
  it("closing the sheet and opening Reply again brings the reply back", async () => {
    stub();
    await start();
    fireEvent.change(await openReply(), { target: { value: "Your order ships Monday" } });
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByLabelText("Type your reply")).toBeNull();
    expect((await openReply()).value).toBe("Your order ships Monday");
  });

  it("survives the page going away (a sign-in, the desktop view): it is in the shared store for this conversation", async () => {
    stub();
    await start();
    fireEvent.change(await openReply(), { target: { value: "Your order ships Monday" } });
    expect(readKeptReplyDraft("a")).toMatchObject({ text: "Your order ships Monday", note: false });
    cleanup();
    await start();
    expect((await openReply()).value).toBe("Your order ships Monday");
  });

  it("is forgotten once sent", async () => {
    stub();
    await start();
    fireEvent.change(await openReply(), { target: { value: "Your order ships Monday" } });
    fireEvent.click(screen.getByRole("button", { name: /Send reply/ }));
    await screen.findByText("Sent.");
    expect(readKeptReplyDraft("a")).toBeNull();
  });

  it("a clear refusal keeps it; an answer that never came does not", async () => {
    stub(async () => new Response(JSON.stringify({ error: "This conversation is closed." }), { status: 409 }));
    await start();
    fireEvent.change(await openReply(), { target: { value: "Refused words" } });
    fireEvent.click(screen.getByRole("button", { name: /Send reply/ }));
    await screen.findByText("This conversation is closed.");
    expect(readKeptReplyDraft("a")?.text).toBe("Refused words");

    cleanup();
    window.sessionStorage.clear();
    stub(async () => { throw new TypeError("Failed to fetch"); });
    await start();
    fireEvent.change(await openReply(), { target: { value: "Maybe sent" } });
    fireEvent.click(screen.getByRole("button", { name: /Send reply/ }));
    await screen.findByText(/may have been sent/);
    expect(readKeptReplyDraft("a")).toBeNull();
  });

  it("a desktop internal note is not brought back as a reply, and typing here does not overwrite it", async () => {
    keepReplyDraft("a", "Internal: customer is a reseller", true);
    stub();
    await start();
    const box = await openReply();
    expect(box.value).toBe("");
    fireEvent.change(box, { target: { value: "Hello" } });
    expect(readKeptReplyDraft("a")).toMatchObject({ text: "Internal: customer is a reseller", note: true });
  });
});
