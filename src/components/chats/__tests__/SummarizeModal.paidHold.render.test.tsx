// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { useState } from "react";
import { render, screen, cleanup, fireEvent, act, waitFor } from "@testing-library/react";
import { freedRunLine, heldRunLine, usePaidRunHold } from "@/lib/http/usePaidRunHold";
import { sseResponse, sseSummary } from "@/test/sse";
import { CHAT_SUMMARIZE_MAX_S } from "@/lib/http/webRunWindows";

/**
 * The chat summary runs when the modal opens and is never saved until posted (sweep 2026-12-26). Opening it again while a
 * lost run may still be going paid for a second summary. The page keeps the hold (usePaidRunHold, keyed by topic): a
 * lost answer or a cut stream, or the route's busy answer, shows a role="status" line and asks for nothing, across
 * closing and opening the modal, until the route's minute plus the margin; then one role="alert" sentence offers
 * Summarize again. A refusal says the route's sentence. Closing while it streams stops the stream and holds nothing.
 */
import { SummarizeModal } from "../SummarizeModal";
import type { ChatTopic } from "@/lib/data/chats";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const topic = { id: "t1", title: "Launch", description: null } as unknown as ChatTopic;
const held = (busy: boolean) => heldRunLine({ busy }, "The summary", "it is not asked for again");

/** The chat page, as far as the summary goes: the hold, and a Summarize button that opens the modal. */
function Page() {
  const run = usePaidRunHold(CHAT_SUMMARIZE_MAX_S);
  const [open, setOpen] = useState(true);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>Open summary</button>
      {open && <SummarizeModal topic={topic} messages={[]} onClose={() => setOpen(false)} onPost={vi.fn()} run={run} />}
    </>
  );
}
function serve(post: () => Promise<Response>) {
  const paid: unknown[] = [];
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
    if (String(u) === "/api/chat/summarize") {
      paid.push(init?.body);
      return post();
    }
    return new Response("{}");
  }));
  return paid;
}
// Closed, then opened again a moment later (a person cannot press twice inside one microtask).
const reopen = async () => {
  fireEvent.click(screen.getByRole("button", { name: "Discard" }));
  await act(async () => {});
  fireEvent.click(screen.getByRole("button", { name: "Open summary" }));
};
const postButton = () => screen.getByRole("button", { name: /Post to conversation/ }) as HTMLButtonElement;

describe("the chat summary's paid-run hold", () => {
  // Review round 48: a stream the platform cuts off at maxDuration never gives its run claim back, so it is held until
  // that claim goes stale ((60 + 60) s from the press, plus the margin), with the stopped sentence.
  it("a stream cut off is held across closing and opening until the server lets go of the run, then freed with Summarize again", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let cut = true;
    const paid = serve(async () => (cut ? sseResponse([["delta", { text: "Ship on Fri" }]], { cut: true }) : sseSummary("Ship on Friday.")));
    const stopped = heldRunLine({ busy: false, stopped: true }, "The summary", "it is not asked for again");
    render(<Page />);
    expect((await screen.findByText(stopped, { exact: false })).getAttribute("role")).toBe("status");
    expect(postButton().disabled).toBe(true);
    expect(screen.queryByText("Ship on Fri")).toBeNull();
    await reopen();
    expect(await screen.findByText(stopped, { exact: false })).toBeTruthy();
    expect(paid).toHaveLength(1);
    await act(async () => { vi.advanceTimersByTime(76_000); });
    expect(screen.queryByText(stopped, { exact: false })).toBeTruthy();
    await act(async () => { vi.advanceTimersByTime(58_000); });
    expect(screen.queryByText(stopped, { exact: false })).toBeTruthy();
    await act(async () => { vi.advanceTimersByTime(2_000); });
    const freed = await screen.findByText((_, el) => el?.tagName === "P" && (el.textContent ?? "").startsWith(freedRunLine("The summary")));
    expect(freed.getAttribute("role")).toBe("alert");
    cut = false;
    fireEvent.click(screen.getByRole("button", { name: "Summarize again" }));
    expect(await screen.findByText("Ship on Friday.")).toBeTruthy();
    await waitFor(() => expect(postButton().disabled).toBe(false));
    expect(paid).toHaveLength(2);
  });

  it("no answer at all is held the same way", async () => {
    const paid = serve(async () => { throw new TypeError("Failed to fetch"); });
    render(<Page />);
    expect(await screen.findByText(held(false))).toBeTruthy();
    await reopen();
    expect(await screen.findByText(held(false))).toBeTruthy();
    expect(paid).toHaveLength(1);
  });

  it("the route's busy answer holds it with the busy line, and opening it again pays for nothing", async () => {
    const paid = serve(async () => new Response(JSON.stringify({ error: "This is still being worked on. Check again in a minute.", building: true }), { status: 409 }));
    render(<Page />);
    expect((await screen.findByText(held(true))).getAttribute("role")).toBe("status");
    await reopen();
    expect(await screen.findByText(held(true))).toBeTruthy();
    expect(paid).toHaveLength(1);
  });

  it("a refusal says the route's sentence and holds nothing", async () => {
    const paid = serve(async () => new Response(JSON.stringify({ error: "This thread is too long to summarize in one go." }), { status: 413 }));
    render(<Page />);
    expect((await screen.findByText("This thread is too long to summarize in one go.")).getAttribute("role")).toBe("alert");
    expect(screen.queryByText(held(false))).toBeNull();
    await reopen();
    await waitFor(() => expect(paid).toHaveLength(2));
  });

  it("closed while it streams: the stream is stopped and nothing is held, so opening it again asks again", async () => {
    let signal: AbortSignal | undefined;
    const paid: unknown[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
      paid.push(init?.body);
      if (paid.length === 1) {
        signal = init?.signal ?? undefined;
        return new Promise<Response>((_, reject) => signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError"))));
      }
      return sseSummary("Ship on Friday.");
    }));
    render(<Page />);
    await waitFor(() => expect(paid).toHaveLength(1));
    await reopen();
    expect(signal?.aborted).toBe(true);
    expect(await screen.findByText("Ship on Friday.")).toBeTruthy();
    expect(paid).toHaveLength(2);
    expect(screen.queryByText(held(false))).toBeNull();
  });
});
