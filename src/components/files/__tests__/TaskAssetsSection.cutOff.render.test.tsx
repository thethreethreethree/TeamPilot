// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, waitFor, cleanup, fireEvent } from "@testing-library/react";

/**
 * A task's asset panel says what happened when a read gets no answer or is cut off (2026-12-24). Before, no answer was a
 * rejection nobody saw (the panel kept its spinner state or an old list), a cut-off body threw the same way, and opening
 * a file with no answer did nothing.
 */
const toasts = vi.hoisted(() => ({ error: [] as Array<[string, string?]> }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ success: vi.fn(), error: (t: string, d?: string) => toasts.error.push([t, d]) }) }));
vi.mock("../FileDropzone", () => ({ FileDropzone: () => null }));
vi.mock("../ClassificationModal", () => ({ ClassificationModal: () => null }));
vi.mock("../FileCard", () => ({
  FileCard: ({ file, onOpen }: { file: { title: string }; onOpen?: () => void }) => <button type="button" onClick={onOpen}>{file.title}</button>,
}));

import { TaskAssetsSection } from "../TaskAssetsSection";

const FILE = {
  id: "f1", title: "Q3 pricing sheet", description: null, storagePath: "p/f1", mimeType: "application/pdf", sizeBytes: 10,
  uploaderId: "u1", uploaderName: "Ada", classificationLane: "classified", createdAt: "2026-01-01T00:00:00Z",
  departmentIds: [], taskIds: ["t1"], tags: [],
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  toasts.error.length = 0;
});

function stub(list: () => Promise<Response>, open: () => Promise<Response> = () => Promise.resolve(new Response("{}"))) {
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    const u = String(url);
    if (u.startsWith("/api/files?")) return list();
    if (u === "/api/files/f1") return open();
    return new Response(JSON.stringify({ departments: [], tasks: [] }));
  }));
}

describe("TaskAssetsSection: reads that get no answer or are cut off", () => {
  it.each([
    ["no answer", () => Promise.reject(new TypeError("Failed to fetch"))],
    ["a body cut off", () => Promise.resolve(new Response("{\"files\": [", { status: 200 }))],
  ] as Array<[string, () => Promise<Response>]>)("the list read: %s says it could not load, with Retry", async (_l, list) => {
    stub(list);
    render(<TaskAssetsSection taskId="t1" />);
    expect(await screen.findByText(/Couldn't load this task's files/)).toBeTruthy();
    expect(screen.getByText("Retry")).toBeTruthy();
    expect(screen.queryByText(/No files attached yet/)).toBeNull();
  });

  it.each([
    ["no answer", () => Promise.reject(new TypeError("Failed to fetch")), "Couldn't reach the server. Try again."],
    ["a body cut off", () => Promise.resolve(new Response("{\"downloadUrl\": \"ht", { status: 200 })), "No download link was returned."],
  ] as Array<[string, () => Promise<Response>, string]>)("opening a file: %s says so", async (_l, open, said) => {
    stub(() => Promise.resolve(new Response(JSON.stringify({ files: [FILE], casual: { remaining: 3 } }))), open);
    render(<TaskAssetsSection taskId="t1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Q3 pricing sheet" }));
    await waitFor(() => expect(toasts.error).toContainEqual(["Couldn't open file", said]));
  });
});
