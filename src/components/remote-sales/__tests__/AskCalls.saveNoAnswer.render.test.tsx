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
  cleanup();
  vi.unstubAllGlobals();
});
const calls = [{ sessionId: "s0", label: "Call 0" }];
const ANSWER = "They want March.";
const doc = { id: "d1", title: "When do they decide?", sessionIds: ["s0"], createdAt: "x", versions: [{ version: 1, content: ANSWER, citations: [], instruction: null, createdAt: "x" }] };

function serve(post: "drop" | (() => Promise<Response>), docsAfter: unknown[]) {
  const st = { posts: 0, lists: 0 };
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
    if (String(u) === "/api/coach/remote/documents") {
      if (init?.method === "POST") {
        st.posts += 1;
        if (post === "drop") throw new TypeError("Failed to fetch");
        return post();
      }
      st.lists += 1;
      return new Response(JSON.stringify({ available: true, documents: st.posts > 0 ? docsAfter : [] }));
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
const saveBtn = () => screen.getByRole("button", { name: /Save as document|Saving/ }) as HTMLButtonElement;

describe("AskCalls: save as document with no answer", () => {
  it("holds Save while the title is the one sent, says so, and a new title frees it", async () => {
    const st = serve("drop", []);
    await askAndSave();
    expect(await screen.findByText("The server did not answer, so the document may have been saved. Check Documents, then change the title to save it again.")).toBeTruthy();
    expect(st.lists).toBe(2);
    expect(saveBtn().disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Document title"), { target: { value: "When do they decide? (March)" } });
    expect(saveBtn().disabled).toBe(false);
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
