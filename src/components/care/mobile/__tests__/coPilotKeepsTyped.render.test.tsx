// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * Supervisor round 30, phone console: Co-Pilot replaced the reply the agent had typed with no way back, and the Reply
 * button in the read sheet opened empty, so one key replaced the kept reply. Both now keep the agent's words.
 */
import { CareRadialHome } from "../CareRadialHome";
import { readKeptReplyDraft } from "@/lib/care/keptReplyDraft";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
});
const ok = (b: unknown) => new Response(JSON.stringify(b), { status: 200 });
const AI = "Co-Pilot reply for Alpha";
function stub() {
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
    const url = String(u);
    if (init?.method === "POST" && url.endsWith("/co-pilot")) return ok({ draft: AI });
    if (url.startsWith("/api/care/agent/inbox")) return ok({ conversations: [{ id: "a", subject: "Order for Alpha", customer: { name: "Alpha" }, status: "open", priority: "normal" }] });
    if (url === "/api/care/agent/conversations/a") return ok({ messages: [{ authorType: "customer", body: "Where is my order?" }] });
    return ok({});
  }));
}
async function start() {
  render(<CareRadialHome />);
  await screen.findByText("Tap the glowing center to begin.");
  fireEvent.click(screen.getByRole("button", { name: /Conversations — tap to activate/ }));
}
const box = () => screen.getByLabelText("Type your reply") as HTMLTextAreaElement;
async function typeAndClose(words: string) {
  fireEvent.click(await screen.findByRole("button", { name: "Reply" }));
  fireEvent.change(box(), { target: { value: words } });
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
}
const putBack = () => screen.queryByRole("button", { name: "Put back what you typed" });

describe("phone: Co-Pilot keeps what the agent typed", () => {
  it("kept from before the sheet closed: offered back and put back", async () => {
    stub();
    await start();
    await typeAndClose("My half reply");
    fireEvent.click(screen.getByRole("button", { name: "Co-Pilot" }));
    await waitFor(() => expect(box().value).toBe(AI));
    expect(readKeptReplyDraft("a")?.text).toBe(AI);
    fireEvent.click(putBack()!);
    expect(box().value).toBe("My half reply");
    expect(readKeptReplyDraft("a")?.text).toBe("My half reply");
    expect(putBack()).toBeNull();
  });

  it("offers nothing when nothing was typed", async () => {
    stub();
    await start();
    fireEvent.click(await screen.findByRole("button", { name: "Co-Pilot" }));
    await waitFor(() => expect(box().value).toBe(AI));
    expect(putBack()).toBeNull();
  });
});

describe("phone: Reply in the read sheet", () => {
  it("brings back the reply kept for this conversation", async () => {
    stub();
    await start();
    await typeAndClose("My half reply");
    fireEvent.click(screen.getByRole("button", { name: /Open to read/ }));
    await screen.findByText("Where is my order?");
    const replies = screen.getAllByRole("button", { name: "Reply" });
    fireEvent.click(replies[replies.length - 1]!);
    expect(box().value).toBe("My half reply");
  });
});
