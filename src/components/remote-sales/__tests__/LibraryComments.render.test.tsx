// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { LibraryComments } from "../LibraryComments";

const ok = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }));
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("LibraryComments", () => {
  it("loads only when opened, then shows comments and adds a new one", async () => {
    fetchMock.mockImplementationOnce(() => ok({ comments: [{ id: "c1", body: "Great pause", createdAt: "2026-12-12T09:00:00Z", author: "Dana Lead", mine: false }] }));
    render(<LibraryComments itemId="i1" />);
    expect(fetchMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Comments" }));
    expect(await screen.findByText("Great pause")).toBeTruthy();
    expect(screen.getByText("Dana Lead")).toBeTruthy();

    fetchMock.mockImplementationOnce(() => ok({ comment: { id: "c2", body: "Trying it", createdAt: "2026-12-13T09:00:00Z", author: "You", mine: true } }, 201));
    fireEvent.change(screen.getByLabelText("Add a comment"), { target: { value: "Trying it" } });
    fireEvent.click(screen.getByRole("button", { name: "Post" }));
    expect(await screen.findByText("Trying it")).toBeTruthy();
    const [url, init] = fetchMock.mock.calls[1] ?? [];
    expect(url).toBe("/api/coach/remote/library/i1/comments");
    expect(JSON.parse(init.body)).toEqual({ body: "Trying it" });
    expect((screen.getByLabelText("Add a comment") as HTMLTextAreaElement).value).toBe("");
  });

  it("says so when the comments can't be loaded or a post fails", async () => {
    fetchMock.mockImplementationOnce(() => ok({ error: "x" }, 500));
    render(<LibraryComments itemId="i1" />);
    fireEvent.click(screen.getByRole("button", { name: "Comments" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/couldn.t be loaded/);
  });

  it("keeps the draft and shows the error when posting fails", async () => {
    fetchMock.mockImplementationOnce(() => ok({ comments: [] }));
    render(<LibraryComments itemId="i1" />);
    fireEvent.click(screen.getByRole("button", { name: "Comments" }));
    await screen.findByText(/No comments yet/);
    fetchMock.mockImplementationOnce(() => ok({ error: "A comment is 1 to 1000 characters." }, 400));
    fireEvent.change(screen.getByLabelText("Add a comment"), { target: { value: "hello" } });
    fireEvent.click(screen.getByRole("button", { name: "Post" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/1 to 1000/));
    expect((screen.getByLabelText("Add a comment") as HTMLTextAreaElement).value).toBe("hello");
  });
});
