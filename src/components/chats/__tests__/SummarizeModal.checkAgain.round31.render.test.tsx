// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";

/**
 * Cross-exam round 31: after a summary post with no answer, Post stayed off for good and the only way to check the
 * thread was to close the modal, which threw the summary away. The thread is now read again from inside the modal.
 */
vi.mock("@/lib/hooks/useSseStream", () => ({
  useSseStream: () => ({ status: { state: "done", text: "Ship on Friday; Ana owns QA." }, run: vi.fn(), abort: vi.fn() }),
}));
import { SummarizeModal } from "../SummarizeModal";
import type { ChatTopic } from "@/lib/data/chats";

afterEach(cleanup);

const topic = { id: "t1", title: "Launch", description: null } as unknown as ChatTopic;
type Found = "posted" | "not-posted" | "unsure";

function openUnsure(onCheck: () => Promise<Found>) {
  const onPost = vi.fn(async () => "unsure" as const);
  render(<SummarizeModal topic={topic} messages={[]} onClose={() => {}} onPost={onPost} onCheck={onCheck} />);
  return onPost;
}
const post = () => screen.getByRole("button", { name: /Post to conversation/ }) as HTMLButtonElement;

async function pressPost() {
  await act(async () => {
    fireEvent.click(post());
  });
}

describe("summary post with no answer", () => {
  it("the thread read again without it frees Post and says it was not posted", async () => {
    const onCheck = vi.fn(async (): Promise<Found> => "not-posted");
    const onPost = openUnsure(onCheck);
    await pressPost();
    expect(post().disabled).toBe(true);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Check the thread again" }));
    });
    expect(onCheck).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/not in the thread, so it was not posted/)).toBeTruthy();
    expect(post().disabled).toBe(false);
    expect(screen.getByText("Ship on Friday; Ana owns QA.")).toBeTruthy();
    await pressPost();
    expect(onPost).toHaveBeenCalledTimes(2);
  });

  it("a read that fails again keeps Post off and says so", async () => {
    openUnsure(async () => "unsure");
    await pressPost();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Check the thread again" }));
    });
    expect(screen.getByText(/still could not be read/)).toBeTruthy();
    expect(post().disabled).toBe(true);
    expect(screen.getByRole("button", { name: "Check the thread again" })).toBeTruthy();
  });

  it("without a check the button is not offered", async () => {
    render(<SummarizeModal topic={topic} messages={[]} onClose={() => {}} onPost={async () => "unsure" as const} />);
    await pressPost();
    expect(screen.queryByRole("button", { name: "Check the thread again" })).toBeNull();
  });
});
