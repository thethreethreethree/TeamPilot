// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { LibraryComments } from "../LibraryComments";

// A comment whose answer never came may already be saved: sending it again posted it twice (round 30 sweep).
const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }));
const gateway = () => Promise.resolve(new Response("<html>Bad gateway</html>", { status: 502, headers: { "content-type": "text/html" } }));
let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => { fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const saved = { id: "c9", body: "Nice close", createdAt: "2026-12-13T09:00:00Z", author: "You", mine: true };
async function openAndType() {
  fetchMock.mockImplementationOnce(() => json({ comments: [] }));
  render(<LibraryComments itemId="i1" />);
  fireEvent.click(screen.getByRole("button", { name: "Comments" }));
  await screen.findByText(/No comments yet/);
  fireEvent.change(screen.getByLabelText("Add a comment"), { target: { value: "Nice close" } });
}
const box = () => screen.getByLabelText("Add a comment") as HTMLTextAreaElement;

describe("LibraryComments: a post with no answer", () => {
  // Round 32: the comments read again decide. A new copy of my words there means it posted: the box clears, nothing is held.
  it("reads the comments again; the one that landed is shown and the box clears", async () => {
    await openAndType();
    fetchMock.mockImplementationOnce(() => Promise.reject(new TypeError("Failed to fetch")));
    fetchMock.mockImplementationOnce(() => json({ comments: [saved] }));
    fireEvent.click(screen.getByRole("button", { name: "Post" }));
    await waitFor(() => expect(box().value).toBe(""));
    expect(screen.getByText("Nice close", { selector: "p, span, div" })).toBeTruthy();
    expect(fetchMock.mock.calls[2]![0]).toBe("/api/coach/remote/library/i1/comments");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("not in the comments read again: says it may have been saved, keeps the words, and holds Post until they change", async () => {
    await openAndType();
    fetchMock.mockImplementationOnce(() => Promise.reject(new TypeError("Failed to fetch")));
    fetchMock.mockImplementationOnce(() => json({ comments: [] }));
    fireEvent.click(screen.getByRole("button", { name: "Post" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/may have been saved.*change the words to post it again/));
    expect(box().value).toBe("Nice close");
    const post = screen.getByRole("button", { name: "Post" }) as HTMLButtonElement;
    expect(post.disabled).toBe(true);
    fireEvent.submit(post.closest("form")!);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    fireEvent.change(box(), { target: { value: "Nice close!" } });
    expect(post.disabled).toBe(false);
  });

  it("treats a gateway page the same way, and says to reload when the second read fails too", async () => {
    await openAndType();
    fetchMock.mockImplementationOnce(gateway);
    fetchMock.mockImplementationOnce(gateway);
    fireEvent.click(screen.getByRole("button", { name: "Post" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/may have been saved.*Reload the page/));
    expect(box().value).toBe("Nice close");
  });

  it("a saved answer with no comment in it is settled by the comments read again, not shown as a failure", async () => {
    await openAndType();
    fetchMock.mockImplementationOnce(() => json({}, 201));
    fetchMock.mockImplementationOnce(() => json({ comments: [saved] }));
    fireEvent.click(screen.getByRole("button", { name: "Post" }));
    await waitFor(() => expect(box().value).toBe(""));
    expect(screen.queryByText(/couldn.t be saved/)).toBeNull();
  });

  it("a refusal shows the route's sentence and does not read again", async () => {
    await openAndType();
    fetchMock.mockImplementationOnce(() => json({ error: "A comment is 1 to 1000 characters." }, 400));
    fireEvent.click(screen.getByRole("button", { name: "Post" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/1 to 1000/));
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(box().value).toBe("Nice close");
  });

  // Supervisor round 33, broken 6 (cross-exam D6): adding a line under held words kept Post off, against its own line.
  // Cross-exam round 34 survivor: the clear-only-what-was-sent compare had no test.
  it("a post that answers keeps words typed while it was saving", async () => {
    await openAndType();
    let answer: (r: Response) => void = () => {};
    fetchMock.mockImplementationOnce(() => new Promise<Response>((r) => { answer = r; }));
    fireEvent.click(screen.getByRole("button", { name: "Post" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    fireEvent.change(box(), { target: { value: "And the follow-up too" } });
    answer(new Response(JSON.stringify({ comment: saved }), { status: 200 }));
    await screen.findByText("Nice close", { selector: "p, span, div" });
    expect(box().value).toBe("And the follow-up too");
  });

  it("a line added under the held words frees Post, as the alert says", async () => {
    await openAndType();
    fetchMock.mockImplementationOnce(() => Promise.reject(new TypeError("Failed to fetch")));
    fetchMock.mockImplementationOnce(() => json({ comments: [] }));
    fireEvent.click(screen.getByRole("button", { name: "Post" }));
    await waitFor(() => expect(screen.getByRole("alert")).toBeTruthy());
    const post = screen.getByRole("button", { name: "Post" }) as HTMLButtonElement;
    expect(post.disabled).toBe(true);
    fireEvent.change(box(), { target: { value: "Nice close\nAlso the opener at 0:40 was strong" } });
    expect(post.disabled).toBe(false);
  });
});
