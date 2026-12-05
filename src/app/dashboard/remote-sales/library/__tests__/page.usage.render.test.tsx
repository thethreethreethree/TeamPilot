// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

/** Folder usage download (F12.9): a manager on Company with counts gets it; a teammate, or a failed count read, does not. */
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
import LibraryPage from "../page";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const item = (id: string, heardBy: number | null) => ({ id, folderId: "a", folderName: "Objections", sessionId: `s${id}`, callLabel: `Call ${id}`, channel: "phone", repName: "Rae", addedByName: "Mo", note: null, clip: null, audioUrl: null, canOpenCall: true, canRemove: false, approved: true, pitchId: null, heardBy, callStartedAt: "2026-12-01T10:00:00Z", addedAt: "2026-11-25T10:00:00Z" });
const serve = (isManager: boolean, items: unknown[]) =>
  vi.stubGlobal("fetch", vi.fn(() => Promise.resolve({ ok: true, json: () => Promise.resolve({ available: true, isManager, items, folders: [{ id: "a", name: "Objections", parentId: null, archived: false, insideArchived: false, canArchive: false }] }) })));

async function openCompany() {
  render(<LibraryPage />);
  fireEvent.click(screen.getByRole("tab", { name: "Company" }));
  await screen.findByText("Call 1");
}

describe("Library — folder usage download (F12.9)", () => {
  it("allowed: a manager on Company with counts loaded can download, and the file is built", async () => {
    serve(true, [item("1", 2), item("2", 0)]);
    const made: Blob[] = [];
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: (b: Blob) => (made.push(b), "blob:x"), revokeObjectURL: () => {} }));
    await openCompany();
    fireEvent.click(screen.getByRole("button", { name: /Download usage/ }));
    expect(made.length).toBe(1);
    const text = await made[0]!.text();
    expect(text).toMatch(/Teammates who played it/);
    expect(text).not.toMatch(/Call 1/);
  });
  it("refused: a teammate (not a manager) gets no download", async () => {
    serve(false, [item("1", null)]);
    await openCompany();
    expect(screen.queryByRole("button", { name: /Download usage/ })).toBeNull();
  });
  it("refused: when the counts couldn't be read (null), no download — never zeros", async () => {
    serve(true, [item("1", null)]);
    await openCompany();
    expect(screen.queryByRole("button", { name: /Download usage/ })).toBeNull();
  });
});
