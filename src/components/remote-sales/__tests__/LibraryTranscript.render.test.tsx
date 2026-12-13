// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { LibraryTranscript } from "../LibraryTranscript";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const stub = (body: unknown, ok = true) => {
  const fn = vi.fn(async () => ({ ok, json: async () => body }));
  vi.stubGlobal("fetch", fn);
  return fn;
};
const W = { clip: { startMs: 10_000, endMs: 30_000 }, lines: [
  { speaker: "customer", text: "I'm not interested", atMs: 12_000 },
  { speaker: "rep", text: "Totally fair", atMs: 15_000 },
], untimed: 1, cutOut: 1 };

describe("LibraryTranscript", () => {
  it("loads only when opened, then shows the lines with the rep's name and time", async () => {
    const fn = stub(W);
    render(<LibraryTranscript itemId="i1" repName="John" />);
    expect(fn).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Transcript" }));
    await screen.findByText("I'm not interested");
    expect(fn).toHaveBeenCalledWith("/api/coach/remote/library/i1/transcript");
    expect(screen.getByText("John:")).toBeTruthy();
    expect(screen.getByText("0:12")).toBeTruthy();
    expect(screen.getByText(/cut by a manager/)).toBeTruthy();
    expect(screen.getByText(/1 line has no time/)).toBeTruthy();
  });
  it("opens by itself on the item a link pointed at", async () => {
    stub(W);
    render(<LibraryTranscript itemId="i1" repName="John" defaultOpen />);
    expect(await screen.findByText("Totally fair")).toBeTruthy();
  });
  it("a failed or malformed answer says it couldn't load, never crashes", async () => {
    stub({ nope: true });
    render(<LibraryTranscript itemId="i1" repName={null} defaultOpen />);
    expect((await screen.findByRole("alert")).textContent).toMatch(/couldn.t be loaded/);
  });
  it("an empty clip says so", async () => {
    stub({ ...W, lines: [], untimed: 0, cutOut: 0 });
    render(<LibraryTranscript itemId="i1" repName={null} defaultOpen />);
    expect(await screen.findByText(/No timed lines fall inside this clip/)).toBeTruthy();
  });
});
