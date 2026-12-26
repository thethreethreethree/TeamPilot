// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { AskCalls } from "../AskCalls";

/**
 * Round 36: saving an answer as a document with no answer said it may have been saved, and left "Save as document"
 * live with the same title, so one more press kept it twice. The documents are counted before and after: one more means
 * it was saved; otherwise Save waits until the title changes.
 */
afterEach(() => {
  // Holds are kept in this tab's sessionStorage (review round 49): each test starts with none.
  window.sessionStorage.clear();
  cleanup();
  vi.unstubAllGlobals();
});
const calls = [{ sessionId: "s0", label: "Call 0" }];
const ANSWER = "They want March.";
const doc = { id: "d1", title: "When do they decide?", sessionIds: ["s0"], createdAt: "x", versions: [{ version: 1, content: ANSWER, citations: [], instruction: null, createdAt: "x" }] };

function serve(
  post: "drop" | (() => Promise<Response>),
  docsAfter: unknown[],
  o: { failListAfterPost?: number; failFirstList?: boolean; docsBefore?: unknown[] } = {},
) {
  const st = { posts: 0, lists: 0, sent: [] as unknown[] };
  let failsLeft = o.failListAfterPost ?? 0;
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
    if (String(u) === "/api/coach/remote/documents") {
      if (init?.method === "POST") {
        st.posts += 1;
        st.sent.push(JSON.parse(String(init.body)));
        if (post === "drop") throw new TypeError("Failed to fetch");
        return post();
      }
      st.lists += 1;
      if (st.posts === 0 && o.failFirstList) return new Response("{}", { status: 500 });
      if (st.posts > 0 && failsLeft > 0) {
        failsLeft -= 1;
        return new Response("{}", { status: 500 });
      }
      return new Response(JSON.stringify({ available: true, documents: st.posts > 0 ? docsAfter : (o.docsBefore ?? []) }));
    }
    return new Response(JSON.stringify({ answer: ANSWER, citations: [] }));
  }));
  return st;
}
async function askAndSave() {
  render(<AskCalls title="Ask" calls={calls} starters={["When do they decide?"]} />);
  fireEvent.click(screen.getByRole("button", { name: "When do they decide?" }));
  fireEvent.click(await screen.findByRole("button", { name: "Save as document" }));
}
const saveBtn = () => screen.getByRole("button", { name: /Save as document|Save again anyway|Saving/ }) as HTMLButtonElement;

describe("AskCalls: save as document with no answer", () => {
  it("the documents read again do not show it: Save again anyway sends the same title once more", async () => {
    const st = serve("drop", []);
    await askAndSave();
    const line = await screen.findByText("The server did not answer, and your documents read again do not show this one, so it was probably not saved. Press Save again anyway to save it.");
    expect(line.getAttribute("role")).toBe("status");
    expect(st.lists).toBe(2);
    expect(st.posts).toBe(1);
    const again = screen.getByRole("button", { name: "Save again anyway" }) as HTMLButtonElement;
    expect(again.disabled).toBe(false);
    expect((screen.getByLabelText("Document title") as HTMLInputElement).value).toBe("When do they decide?");
    fireEvent.click(again);
    await waitFor(() => expect(st.posts).toBe(2));
    expect(st.sent[1]).toEqual(st.sent[0]);
  });

  it("a new title is a fresh save: the button reads Save as document again", async () => {
    serve("drop", []);
    await askAndSave();
    await screen.findByRole("button", { name: "Save again anyway" });
    fireEvent.change(screen.getByLabelText("Document title"), { target: { value: "When do they decide? (March)" } });
    expect(saveBtn().disabled).toBe(false);
    expect(screen.queryByText(/probably not saved/)).toBeNull();
  });

  it("the documents could not be read again: Save stays off, Try again only reads, and a second failure says so", async () => {
    const st = serve("drop", [], { failListAfterPost: 2 });
    await askAndSave();
    const line = await screen.findByText(/your documents could not be read again\. Save waits until Try again reads them/);
    expect(line.closest("[role=alert]")).toBeTruthy();
    expect(saveBtn().disabled).toBe(true);
    expect(saveBtn().textContent).toBe("Save as document");
    expect((screen.getByLabelText("Document title") as HTMLInputElement).value).toBe("When do they decide?");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/It still did not load\./)).toBeTruthy();
    expect(st.posts).toBe(1);
    expect(saveBtn().disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("button", { name: "Save again anyway" })).toBeTruthy();
    expect(st.posts).toBe(1);
    expect(st.lists).toBe(4);
  });

  it("the list from before never loaded: a match made since the press is this save", async () => {
    serve("drop", [{ ...doc, createdAt: new Date().toISOString() }], { failFirstList: true });
    await askAndSave();
    expect(await screen.findByText(/Saved\./)).toBeTruthy();
  });

  it("the list from before never loaded: a match made long before the press is an earlier one", async () => {
    serve("drop", [{ ...doc, createdAt: "2020-01-01T00:00:00Z" }], { failFirstList: true });
    await askAndSave();
    expect(await screen.findByText(/it was saved before this press/)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Save again anyway" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("the list from before never loaded and the match's time cannot be read: says it may be an earlier one", async () => {
    serve("drop", [{ ...doc, createdAt: "x" }], { failFirstList: true });
    await askAndSave();
    expect(await screen.findByText(/it may be this save or an earlier one/)).toBeTruthy();
  });

  it("an older matching document seen before the press does not count as this save", async () => {
    serve("drop", [doc], { docsBefore: [doc] });
    await askAndSave();
    expect(await screen.findByText(/probably not saved/)).toBeTruthy();
    expect(screen.queryByText(/Saved\./)).toBeNull();
  });

  it("one more document with this title and answer means it was saved", async () => {
    serve("drop", [doc]);
    await askAndSave();
    expect(await screen.findByText(/Saved\./)).toBeTruthy();
    expect(screen.queryByText(/may have been saved/)).toBeNull();
  });

  it("a double click sends one save", async () => {
    let answer: (r: Response) => void = () => {};
    const st = serve(() => new Promise<Response>((r) => (answer = r)), []);
    await askAndSave();
    fireEvent.click(saveBtn());
    await waitFor(() => expect(st.posts).toBe(1));
    answer(new Response(JSON.stringify({ id: "d1" }), { status: 201 }));
    expect(await screen.findByText(/Saved\./)).toBeTruthy();
    expect(st.posts).toBe(1);
  });
});
