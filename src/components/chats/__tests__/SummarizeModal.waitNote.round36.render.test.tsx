// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { sseSummary } from "@/test/sse";
import { render, screen, cleanup, fireEvent, act, waitFor } from "@testing-library/react";

/**
 * Cross-exam round 36 (M33): a note from Escape pressed during the post must not show again when the thread is
 * checked afterwards, as nobody tried to close during the check.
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

describe("the summary's wait note (round 36)", () => {
  it("a check after a post does not repeat the post's note", async () => {
    let finish: (v: "unsure") => void = () => {};
    const onPost = vi.fn(() => new Promise<"unsure">((r) => { finish = r; }));
    const onCheck = vi.fn(() => new Promise<"not-posted">(() => {}));
    await openModal(<SummarizeModal topic={topic} messages={[]} onClose={vi.fn()} onPost={onPost} onCheck={onCheck} />);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: /Post to conversation/ })); });
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.getByText("Posting the summary. It can be closed once that is done.")).toBeTruthy();
    await act(async () => { finish("unsure"); });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Check the thread again" })); });
    expect(onCheck).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Checking…" })).toBeTruthy();
    expect(screen.queryByText(/It can be closed once that is done/)).toBeNull();
  });
});
