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
    expect(screen.getByRole("status").textContent).toBe("The server did not answer, but the comment was posted. It is in the comments above.");
  });

  // Sweep 2026-12-25: a read that worked and does not show it offers the same words again, on an explicit press.
  it("not in the comments read again: says it probably was not posted, keeps the words, and offers Post again anyway", async () => {
    await openAndType();
    fetchMock.mockImplementationOnce(() => Promise.reject(new TypeError("Failed to fetch")));
    fetchMock.mockImplementationOnce(() => json({ comments: [] }));
    fireEvent.click(screen.getByRole("button", { name: "Post" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("The server did not answer, and the comments read again do not show this comment, so it probably was not posted. Press Post again anyway to post it."));
    expect(box().value).toBe("Nice close");
    const post = screen.getByRole("button", { name: "Post again anyway" }) as HTMLButtonElement;
    expect(post.disabled).toBe(false);
    fetchMock.mockImplementationOnce(() => json({ comment: saved }));
    fireEvent.click(post);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(4));
    expect(JSON.parse(String(fetchMock.mock.calls[3]![1]!.body))).toEqual({ body: "Nice close" });
    await waitFor(() => expect(box().value).toBe(""));
  });

  // An earlier comment of mine with the same words was on screen at the press: it is not this press.
  it("an earlier comment of mine with the same words does not count as this press", async () => {
    fetchMock.mockImplementationOnce(() => json({ comments: [saved] }));
    render(<LibraryComments itemId="i1" />);
    fireEvent.click(screen.getByRole("button", { name: "Comments" }));
    fireEvent.change(await screen.findByLabelText("Add a comment"), { target: { value: "Nice close" } });
    fetchMock.mockImplementationOnce(() => Promise.reject(new TypeError("Failed to fetch")));
    fetchMock.mockImplementationOnce(() => json({ comments: [saved] }));
    fireEvent.click(screen.getByRole("button", { name: "Post" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/probably was not posted/));
    expect(box().value).toBe("Nice close");
  });

  it("treats a gateway page the same way, and offers Try again when the second read fails too", async () => {
    await openAndType();
    fetchMock.mockImplementationOnce(gateway);
    fetchMock.mockImplementationOnce(gateway);
    fireEvent.click(screen.getByRole("button", { name: "Post" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/may have been posted, and the comments could not be read again\. Press Try again to read them/));
    expect(screen.getByRole("alert").textContent).not.toMatch(/Reload/);
    expect(box().value).toBe("Nice close");
  });

  // (sweep 2026-12-25) The line said to reload the page, which threw away the held words; Try again reads in place.
  it("Try again finds the comment: the box clears, the hold is released, and the line says it was posted", async () => {
    await openAndType();
    fetchMock.mockImplementationOnce(() => Promise.reject(new TypeError("Failed to fetch")));
    fetchMock.mockImplementationOnce(() => Promise.reject(new TypeError("Failed to fetch")));
    fireEvent.click(screen.getByRole("button", { name: "Post" }));
    const tryAgain = await screen.findByRole("button", { name: "Try again" });
    expect((screen.getByRole("button", { name: "Post" }) as HTMLButtonElement).disabled).toBe(true);
    fetchMock.mockImplementationOnce(() => json({ comments: [saved] }));
    fireEvent.click(tryAgain);
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe("The server did not answer, but the comment was posted. It is in the comments above."));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(box().value).toBe("");
    expect(screen.getByText("Nice close", { selector: "p, span, div" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    fireEvent.change(box(), { target: { value: "Nice close" } });
    expect((screen.getByRole("button", { name: "Post" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("Try again whose read works but finds nothing: the words stay and Post offers them again anyway", async () => {
    await openAndType();
    fetchMock.mockImplementationOnce(() => Promise.reject(new TypeError("Failed to fetch")));
    fetchMock.mockImplementationOnce(() => Promise.reject(new TypeError("Failed to fetch")));
    fireEvent.click(screen.getByRole("button", { name: "Post" }));
    fetchMock.mockImplementationOnce(() => json({ comments: [] }));
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("The server did not answer, and the comments read again do not show this comment, so it probably was not posted. Press Post again anyway to post it."));
    expect(box().value).toBe("Nice close");
    expect((screen.getByRole("button", { name: "Post again anyway" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("Try again whose read fails again keeps the line, the words, the hold and Try again", async () => {
    await openAndType();
    fetchMock.mockImplementationOnce(() => Promise.reject(new TypeError("Failed to fetch")));
    fetchMock.mockImplementationOnce(() => Promise.reject(new TypeError("Failed to fetch")));
    fireEvent.click(screen.getByRole("button", { name: "Post" }));
    fetchMock.mockImplementationOnce(() => Promise.reject(new TypeError("Failed to fetch")));
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(4));
    await waitFor(() => expect((screen.getByRole("button", { name: "Try again" }) as HTMLButtonElement).disabled).toBe(false));
    expect(screen.getByRole("alert").textContent).toMatch(/could not be read again\. Press Try again/);
    expect(box().value).toBe("Nice close");
    expect((screen.getByRole("button", { name: "Post" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("a saved answer with no comment in it clears the box and reads the comments again to show it", async () => {
    await openAndType();
    fetchMock.mockImplementationOnce(() => json({}, 201));
    fetchMock.mockImplementationOnce(() => json({ comments: [saved] }));
    fireEvent.click(screen.getByRole("button", { name: "Post" }));
    await waitFor(() => expect(box().value).toBe(""));
    await screen.findByText("Nice close", { selector: "p, span, div" });
    expect(screen.queryByText(/couldn.t be saved/)).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("a saved answer with no comment, and a read that fails: says it posted and is not shown yet", async () => {
    await openAndType();
    fetchMock.mockImplementationOnce(() => json({}, 201));
    fetchMock.mockImplementationOnce(() => Promise.reject(new TypeError("Failed to fetch")));
    fireEvent.click(screen.getByRole("button", { name: "Post" }));
    expect((await screen.findByRole("status")).textContent).toBe("Posted. The comments could not be read again, so it is not shown yet.");
    expect(box().value).toBe("");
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

  it("a line added under the held words frees Post", async () => {
    await openAndType();
    fetchMock.mockImplementationOnce(() => Promise.reject(new TypeError("Failed to fetch")));
    fetchMock.mockImplementationOnce(() => Promise.reject(new TypeError("Failed to fetch")));
    fireEvent.click(screen.getByRole("button", { name: "Post" }));
    await waitFor(() => expect(screen.getByRole("alert")).toBeTruthy());
    const post = screen.getByRole("button", { name: "Post" }) as HTMLButtonElement;
    expect(post.disabled).toBe(true);
    fireEvent.change(box(), { target: { value: "Nice close\nAlso the opener at 0:40 was strong" } });
    expect(post.disabled).toBe(false);
  });
});
