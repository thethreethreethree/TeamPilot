// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { SuggestedRequests } from "../SuggestedRequests";

/**
 * Round 36: filing a possible request with no answer said it may have gone through and left File live with the same
 * words, so one more press filed it twice (append-only). The suggestions are read again: a filed line drops out, so
 * its absence means it was filed. Otherwise File waits until the words change.
 */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const LINE = { sessionId: "c1", seq: 2, t: 30, text: "Does it sync with Outlook?", category: "integration", label: "Acme", startedAt: "2026-12-01T10:00:00Z" };
function serve(post: "drop" | (() => Promise<Response>), stillListed: boolean) {
  const st = { posts: 0, reads: 0 };
  vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      st.posts += 1;
      if (post === "drop") throw new TypeError("Failed to fetch");
      return post();
    }
    st.reads += 1;
    return new Response(JSON.stringify({ available: true, calls: 3, more: false, suggestions: st.posts > 0 && !stillListed ? [] : [LINE] }));
  }));
  return st;
}
const onFiled = vi.fn();
async function fileIt(words: string) {
  render(<SuggestedRequests days={90} onFiled={onFiled} />);
  fireEvent.click(await screen.findByRole("button", { name: "File as a request" }));
  fireEvent.change(screen.getByLabelText("What they asked for"), { target: { value: words } });
  fireEvent.click(screen.getByRole("button", { name: "File" }));
}

describe("SuggestedRequests: filing with no answer", () => {
  it("holds File while the words are the ones sent, says so, and a change frees it", async () => {
    const st = serve("drop", true);
    await fileIt("Outlook sync");
    expect(await screen.findByText("The server did not answer, so this request may have been filed. Check the requests above, then change the words to file it again.")).toBeTruthy();
    expect(st.reads).toBe(2);
    const file = screen.getByRole("button", { name: "File" }) as HTMLButtonElement;
    expect(file.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("What they asked for"), { target: { value: "Outlook calendar sync" } });
    expect(file.disabled).toBe(false);
  });

  it("a re-read without the line means it was filed: the row goes and the notice says so", async () => {
    serve("drop", false);
    await fileIt("Outlook sync");
    expect(await screen.findByText("Filed. The answer was lost on the way back, but the line is no longer waiting here.")).toBeTruthy();
    expect(screen.queryByLabelText("What they asked for")).toBeNull();
  });

  it("a success files it once and closes the row", async () => {
    let answer: (r: Response) => void = () => {};
    const st = serve(() => new Promise<Response>((r) => (answer = r)), true);
    await fileIt("Outlook sync");
    fireEvent.click(screen.getByRole("button", { name: /File|Filing/ }));
    answer(new Response(JSON.stringify({ ok: true })));
    await waitFor(() => expect(screen.queryByLabelText("What they asked for")).toBeNull());
    expect(st.posts).toBe(1);
  });
});
