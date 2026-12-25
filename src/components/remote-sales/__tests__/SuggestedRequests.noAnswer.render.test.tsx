// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, act, within } from "@testing-library/react";
import { SuggestedRequests } from "../SuggestedRequests";

/**
 * Round 36: filing a possible request with no answer said it may have gone through and left File live with the same
 * words, so one more press filed it twice (append-only). The suggestions are read again: a filed line drops out, so
 * its absence means it was filed. A line still listed offers "File again anyway"; a failed read holds File with Try
 * again (supervisor round 39, broken 2).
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
  // Supervisor round 39, broken 2: a line still listed (so not filed) could only be filed again in other words.
  it("a re-read still listing the line offers File again anyway, which sends the same request once", async () => {
    const st = serve("drop", true);
    await fileIt("Outlook sync");
    expect(await screen.findByText("The server did not answer, and this line is still waiting in the suggestions read just now, so the request was probably not filed: pressing File again anyway sends it once more.")).toBeTruthy();
    expect(st.reads).toBe(2);
    fireEvent.change(screen.getByLabelText("What they asked for"), { target: { value: "Outlook calendar sync" } });
    expect(screen.getByRole("button", { name: "File" })).toBeTruthy();
    fireEvent.change(screen.getByLabelText("What they asked for"), { target: { value: "Outlook sync" } });
    const again = screen.getByRole("button", { name: "File again anyway" }) as HTMLButtonElement;
    expect(again.disabled).toBe(false);
    fireEvent.click(again);
    fireEvent.click(again);
    await waitFor(() => expect(st.posts).toBe(2));
    const posts = vi.mocked(fetch).mock.calls.filter(([, i]) => (i as RequestInit | undefined)?.method === "POST");
    expect(posts[1]![1]?.body).toBe(posts[0]![1]?.body);
    await screen.findByText("The server did not answer, and this line is still waiting in the suggestions read just now, so the request was probably not filed: pressing File again anyway sends it once more.");
    expect(st.posts).toBe(2);
  });

  it("a failed re-read keeps File held, claims no read, and Try again settles it", async () => {
    let posts = 0;
    let readFails = true;
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
      if (init?.method === "POST") { posts += 1; throw new TypeError("Failed to fetch"); }
      if (posts > 0 && readFails) return new Response("{}", { status: 500 });
      return new Response(JSON.stringify({ available: true, calls: 3, more: false, suggestions: [LINE] }));
    }));
    await fileIt("Outlook sync");
    const line = await screen.findByText(/and the list could not be read again\. Check in a moment: filing it again would file it twice if the first one went\./);
    expect(line.closest("[role]")?.getAttribute("role")).toBe("alert");
    expect(screen.queryByText(/read just now/)).toBeNull();
    // Review round 41: waiting on a failed read, the button does not offer "again anyway".
    expect(screen.queryByRole("button", { name: "File again anyway" })).toBeNull();
    expect((screen.getByRole("button", { name: "File" }) as HTMLButtonElement).disabled).toBe(true);
    readFails = false;
    await act(async () => { fireEvent.click(within(line.closest("[role]") as HTMLElement).getByRole("button", { name: "Try again" })); });
    expect(await screen.findByText("The server did not answer, and this line is still waiting in the suggestions read just now, so the request was probably not filed: pressing File again anyway sends it once more.")).toBeTruthy();
    expect((screen.getByRole("button", { name: "File again anyway" }) as HTMLButtonElement).disabled).toBe(false);
    expect(posts).toBe(1);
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
    expect(await screen.findByText(/this request may have been filed, and the suggestions read just now show only the newest lines/)).toBeTruthy();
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
    await screen.findByText(/the request was probably not filed/);
    fireEvent.click(screen.getByRole("button", { name: "File as a request" }));
    expect((screen.getByLabelText("What they asked for") as HTMLInputElement).value).toBe("");
    expect(screen.getByText(/the request was probably not filed/)).toBeTruthy();
    fireEvent.click(screen.getAllByRole("button", { name: "File as a request" })[0]!);
    expect((screen.getByLabelText("What they asked for") as HTMLInputElement).value).toBe("Outlook sync");
    expect((screen.getByRole("button", { name: "File again anyway" }) as HTMLButtonElement).disabled).toBe(false);
  });
});
