// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * Opening a file from the library says what happened when its read fails (2026-12-24). Before, no answer or a body
 * cut off was an unhandled rejection and the click did nothing.
 */
const toasts = vi.hoisted(() => ({ error: [] as Array<[string, string?]> }));
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/lib/hooks/useCompany", () => ({ useCompanyName: () => "Co" }));
vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: () => null }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({}) }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ success: vi.fn(), error: (t: string, d?: string) => toasts.error.push([t, d]), info: vi.fn() }) }));

import FilesPage from "../page";

const FILE = {
  id: "f1", title: "Acme deck", description: null, mimeType: "text/plain", sizeBytes: 10, classificationLane: "casual", accessRole: "everyone",
  uploadedBy: "u1", createdAt: "2026-12-01T00:00:00Z", departmentIds: [], taskIds: [], tags: [],
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  toasts.error.length = 0;
});

function serve(open: () => Promise<Response>) {
  vi.stubGlobal("fetch", vi.fn(async (u: string) => {
    const url = String(u);
    if (url.startsWith("/api/files?")) return new Response(JSON.stringify({ files: [FILE] }));
    if (url === "/api/files/f1") return open();
    return new Response(JSON.stringify({ departments: [], tasks: [], members: [] }));
  }));
}

describe("Files library: opening a file", () => {
  it.each([
    ["no answer", () => Promise.reject(new TypeError("Failed to fetch")), "Couldn't reach the server. Try again."],
    ["a body cut off", () => Promise.resolve(new Response("{\"downloadUrl\": \"ht", { status: 200 })), "No download link was returned."],
  ] as Array<[string, () => Promise<Response>, string]>)("%s says so", async (_l, answer, said) => {
    serve(answer);
    render(<FilesPage />);
    fireEvent.click(await screen.findByText("Acme deck"));
    await waitFor(() => expect(toasts.error).toContainEqual(["Couldn't open file", said]));
  });
});
