// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/** Saved-clip download (Gong F9.13): a manager who can open the call gets it on a clip; a teammate, a whole call, or a call they can't open does not. */
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
import LibraryPage from "../page";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const item = (id: string, over: Record<string, unknown> = {}) => ({ id, folderId: "a", folderName: "Objections", sessionId: `s${id}`, callLabel: `Call ${id}`, channel: "phone", repName: "Rae", addedByName: "Mo", note: null, clip: { startMs: 65_000, endMs: 80_000, title: `Clip ${id}` }, audioUrl: null, canOpenCall: true, canRemove: false, approved: true, pitchId: null, heardBy: null, callStartedAt: "2026-12-01T10:00:00Z", addedAt: "2026-11-25T10:00:00Z", ...over });
const library = (isManager: boolean, items: unknown[]) => ({ ok: true, json: () => Promise.resolve({ available: true, isManager, items, folders: [{ id: "a", name: "Objections", parentId: null, archived: false, insideArchived: false, canArchive: false }] }) });

describe("Library — download a saved clip (F9.13)", () => {
  it("allowed: a manager gets Download clip on a clip they can open, and it asks for exactly that stretch", async () => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn((u: string) => {
      calls.push(String(u));
      return Promise.resolve(String(u).includes("kind=clip")
        ? { ok: false, json: () => Promise.resolve({ error: "This clip includes a trimmed section, so it can't be downloaded." }) }
        : library(true, [item("1")]));
    }));
    render(<LibraryPage />);
    fireEvent.click(await screen.findByRole("button", { name: /Download clip/ }));
    await waitFor(() => expect(screen.getByText(/includes a trimmed section/)).toBeTruthy());
    expect(calls.find((c) => c.includes("kind=clip"))).toBe("/api/coach/remote/s1/download?kind=clip&start=65000&end=80000");
  });
  it("refused: a teammate, a whole call, or a clip whose call they can't open shows no button", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(library(false, [item("1")]))));
    render(<LibraryPage />);
    await screen.findByText("Clip 1");
    expect(screen.queryByRole("button", { name: /Download clip/ })).toBeNull();
    cleanup();
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(library(true, [item("2", { clip: null }), item("3", { canOpenCall: false })]))));
    render(<LibraryPage />);
    await screen.findByText("Call 2");
    await screen.findByText("Clip 3");
    expect(screen.queryByRole("button", { name: /Download clip/ })).toBeNull();
  });
});
