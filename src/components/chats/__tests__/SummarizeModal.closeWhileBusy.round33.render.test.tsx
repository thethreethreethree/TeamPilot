// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { sseSummary } from "@/test/sse";
import { render, screen, cleanup, fireEvent, act, waitFor } from "@testing-library/react";

/**
 * 2026-12-25: Escape, the backdrop or Discard while the summary was posting (or the thread was being checked) closed the
 * modal and threw the summary away; a post that then failed had nothing to post again but a new AI run. They wait now.
 */
// The summary streams from a stubbed route (sweep 2026-12-26: the modal reads the stream itself, for its paid-run hold).
beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(async () => sseSummary("Ship on Friday; Ana owns QA.")));
});
import { SummarizeModal } from "../SummarizeModal";
import type { ChatTopic } from "@/lib/data/chats";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
/** Rendered, with the summary streamed in and Post on. */
async function openModal(ui: React.ReactElement) {
  render(ui);
  await waitFor(() => expect((screen.getByRole("button", { name: /Post to conversation/ }) as HTMLButtonElement).disabled).toBe(false));
}
const topic = { id: "t1", title: "Launch", description: null } as unknown as ChatTopic;

describe("closing the summary while it is out", () => {
  it("Escape and Discard do nothing while the post is out, and work again once it is back", async () => {
    let finish: (v: "unsure" | void) => void = () => {};
    const onPost = vi.fn(() => new Promise<"unsure" | void>((r) => { finish = r; }));
    const onClose = vi.fn();
    await openModal(<SummarizeModal topic={topic} messages={[]} onClose={onClose} onPost={onPost} />);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: /Post to conversation/ })); });
    fireEvent.keyDown(document, { key: "Escape" });
    // Supervisor round 34: the key that did nothing is explained.
    expect(screen.getByText("Posting the summary. It can be closed once that is done.").getAttribute("role")).toBe("status");
    const discard = screen.getByRole("button", { name: "Discard" }) as HTMLButtonElement;
    expect(discard.disabled).toBe(true);
    fireEvent.click(discard);
    expect(onClose).not.toHaveBeenCalled();
    await act(async () => { finish(undefined); });
    expect(discard.disabled).toBe(false);
    fireEvent.click(discard);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("Escape does nothing while the thread is being checked", async () => {
    let found: (v: "not-posted") => void = () => {};
    const onCheck = vi.fn(() => new Promise<"not-posted">((r) => { found = r; }));
    const onClose = vi.fn();
    await openModal(<SummarizeModal topic={topic} messages={[]} onClose={onClose} onPost={async () => "unsure" as const} onCheck={onCheck} />);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: /Post to conversation/ })); });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Check the thread again" })); });
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByText("Checking the thread. It can be closed once that is done.")).toBeTruthy();
    await act(async () => { found("not-posted"); });
    expect(screen.queryByText(/It can be closed once that is done/)).toBeNull();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  // Supervisor round 35: the note from one refused close showed again on the next post, though nobody had tried to close.
  it("the next post does not repeat a note from an earlier refused close", async () => {
    let found: (v: "not-posted") => void = () => {};
    const onCheck = vi.fn(() => new Promise<"not-posted">((r) => { found = r; }));
    let calls = 0;
    const onPost = vi.fn(() => (++calls === 1 ? Promise.resolve("unsure" as const) : new Promise<void>(() => {})));
    await openModal(<SummarizeModal topic={topic} messages={[]} onClose={vi.fn()} onPost={onPost} onCheck={onCheck} />);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: /Post to conversation/ })); });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Check the thread again" })); });
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.getByText(/It can be closed once that is done/)).toBeTruthy();
    await act(async () => { found("not-posted"); });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: /Post to conversation/ })); });
    expect(onPost).toHaveBeenCalledTimes(2);
    expect(screen.queryByText(/It can be closed once that is done/)).toBeNull();
  });
});
