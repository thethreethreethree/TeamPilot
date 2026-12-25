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
  it("reads the comments again, shows the one that landed, and keeps the words", async () => {
    await openAndType();
    fetchMock.mockImplementationOnce(() => Promise.reject(new TypeError("Failed to fetch")));
    fetchMock.mockImplementationOnce(() => json({ comments: [saved] }));
    fireEvent.click(screen.getByRole("button", { name: "Post" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/may have been saved.*read again/));
    expect(screen.getByText("Nice close", { selector: "p, span, div" })).toBeTruthy();
    expect(fetchMock.mock.calls[2]![0]).toBe("/api/coach/remote/library/i1/comments");
    expect(box().value).toBe("Nice close");
  });

  it("treats a gateway page the same way, and says to reload when the second read fails too", async () => {
    await openAndType();
    fetchMock.mockImplementationOnce(gateway);
    fetchMock.mockImplementationOnce(gateway);
    fireEvent.click(screen.getByRole("button", { name: "Post" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/may have been saved.*Reload the page/));
    expect(box().value).toBe("Nice close");
  });

  it("a saved answer with no comment in it is not shown as a failure to save", async () => {
    await openAndType();
    fetchMock.mockImplementationOnce(() => json({}, 201));
    fetchMock.mockImplementationOnce(() => json({ comments: [saved] }));
    fireEvent.click(screen.getByRole("button", { name: "Post" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/may have been saved/));
    expect(box().value).toBe("Nice close");
  });

  it("a refusal shows the route's sentence and does not read again", async () => {
    await openAndType();
    fetchMock.mockImplementationOnce(() => json({ error: "A comment is 1 to 1000 characters." }, 400));
    fireEvent.click(screen.getByRole("button", { name: "Post" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/1 to 1000/));
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(box().value).toBe("Nice close");
  });
});
