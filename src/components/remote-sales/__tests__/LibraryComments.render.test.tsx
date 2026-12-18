// @vitest-environment jsdom
import type React from "react";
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

describe("LibraryComments — a moment of the call (C-ENAB-41)", () => {
  // The item's row holds its player, as on the Library page.
  const withPlayer = (ui: React.ReactElement, at: number) => {
    const r = render(<ul><li id="library-item-i1"><audio />{ui}</li></ul>);
    const a = r.container.querySelector("audio")!;
    Object.defineProperty(a, "currentTime", { value: at, writable: true, configurable: true });
    a.play = vi.fn(() => Promise.resolve());
    return a;
  };
  const open = async () => {
    fireEvent.click(screen.getByRole("button", { name: "Comments" }));
    await screen.findByLabelText("Add a comment");
  };

  it("pins the moment playing, on the call's clock, and sends it with the comment", async () => {
    fetchMock.mockImplementationOnce(() => ok({ comments: [] }));
    // A clip-only recording starts at the clip: 15s in is 1:15 of the call.
    withPlayer(<LibraryComments itemId="i1" clip={{ startMs: 60000, endMs: 90000 }} clipOnly />, 15);
    await open();
    fireEvent.click(screen.getByRole("button", { name: "Pin to the moment playing" }));
    expect(screen.getByText(/At 1:15/)).toBeTruthy();
    fetchMock.mockImplementationOnce(() => ok({ comment: { id: "c2", body: "Here", createdAt: "2026-12-13T09:00:00Z", author: "You", mine: true, atMs: 75000 } }, 201));
    fireEvent.change(screen.getByLabelText("Add a comment"), { target: { value: "Here" } });
    fireEvent.click(screen.getByRole("button", { name: "Post" }));
    await screen.findByText("Here");
    expect(JSON.parse(fetchMock.mock.calls[1]![1].body)).toEqual({ body: "Here", atMs: 75000 });
    expect(screen.getByRole("button", { name: "Pin to the moment playing" })).toBeTruthy(); // cleared after posting
  });

  it("asks to play first when nothing has played; a moment can be removed", async () => {
    fetchMock.mockImplementationOnce(() => ok({ comments: [] }));
    const a = withPlayer(<LibraryComments itemId="i1" />, 0);
    await open();
    fireEvent.click(screen.getByRole("button", { name: "Pin to the moment playing" }));
    expect(screen.getByText(/Play the recording first/)).toBeTruthy();
    a.currentTime = 42;
    fireEvent.click(screen.getByRole("button", { name: "Pin to the moment playing" }));
    expect(screen.getByText(/At 0:42/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Remove the moment" }));
    expect(screen.queryByText(/At 0:42/)).toBeNull();
  });

  it("a pinned comment plays the recording from its moment", async () => {
    fetchMock.mockImplementationOnce(() => ok({ comments: [{ id: "c1", body: "Listen", createdAt: "2026-12-12T09:00:00Z", author: "Dana", mine: false, atMs: 75000 }, { id: "c2", body: "Whole", createdAt: "2026-12-12T09:00:00Z", author: "Dana", mine: false, atMs: null }] }));
    const a = withPlayer(<LibraryComments itemId="i1" clip={{ startMs: 60000, endMs: 90000 }} clipOnly />, 0);
    await open();
    fireEvent.click(screen.getByRole("button", { name: "Play from 1:15" }));
    expect(a.currentTime).toBe(15);
    expect(a.play).toHaveBeenCalled();
    expect(screen.getAllByRole("button", { name: /^Play from/ })).toHaveLength(1);
  });
});
