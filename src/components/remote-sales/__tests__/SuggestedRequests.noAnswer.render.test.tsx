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

  // Cross-exam round 37: nothing failed when "a filed line drops out" was trusted on a list cut at 40.
  it("a re-read cut short (more lines than shown) without the line is not taken as filed", async () => {
    let posts = 0;
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
      if (init?.method === "POST") { posts += 1; throw new TypeError("Failed to fetch"); }
      return new Response(JSON.stringify({ available: true, calls: 3, more: posts > 0, suggestions: posts > 0 ? [] : [LINE] }));
    }));
    await fileIt("Outlook sync");
    expect(await screen.findByText(/this request may have been filed\. Check the requests above/)).toBeTruthy();
    expect(screen.queryByText(/Filed\. The answer was lost/)).toBeNull();
  });

  // Cross-exam round 37: nothing failed when a success cleared words typed while it filed.
  it("a success keeps words typed while it filed, and says what was filed", async () => {
    let answer: (r: Response) => void = () => {};
    serve(() => new Promise<Response>((r) => (answer = r)), true);
    await fileIt("Outlook sync");
    fireEvent.change(screen.getByLabelText("What they asked for"), { target: { value: "Outlook calendar sync" } });
    answer(new Response(JSON.stringify({ ok: true })));
    expect(await screen.findByText(/Filed as “Outlook sync”\. What you typed since is kept/)).toBeTruthy();
    expect((screen.getByLabelText("What they asked for") as HTMLInputElement).value).toBe("Outlook calendar sync");
  });

  // Cross-exam round 37, D13: opening another line wiped the words typed on the first, and its "may have been filed" line.
  it("opening another line keeps the first line's words and its reason", async () => {
    const OTHER = { ...LINE, seq: 5, text: "Any plans for a mobile app?" };
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
      if (init?.method === "POST") throw new TypeError("Failed to fetch");
      return new Response(JSON.stringify({ available: true, calls: 3, more: false, suggestions: [LINE, OTHER] }));
    }));
    render(<SuggestedRequests days={90} onFiled={onFiled} />);
    const opens = await screen.findAllByRole("button", { name: "File as a request" });
    fireEvent.click(opens[0]!);
    fireEvent.change(screen.getByLabelText("What they asked for"), { target: { value: "Outlook sync" } });
    fireEvent.click(screen.getByRole("button", { name: "File" }));
    await screen.findByText(/this request may have been filed/);
    fireEvent.click(screen.getByRole("button", { name: "File as a request" }));
    expect((screen.getByLabelText("What they asked for") as HTMLInputElement).value).toBe("");
    expect(screen.getByText(/this request may have been filed/)).toBeTruthy();
    fireEvent.click(screen.getAllByRole("button", { name: "File as a request" })[0]!);
    expect((screen.getByLabelText("What they asked for") as HTMLInputElement).value).toBe("Outlook sync");
    expect((screen.getByRole("button", { name: "File" }) as HTMLButtonElement).disabled).toBe(true);
  });
});
