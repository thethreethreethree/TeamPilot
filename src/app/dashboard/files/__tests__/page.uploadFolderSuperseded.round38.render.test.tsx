// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, act } from "@testing-library/react";

// Cross-exam round 38: a folder upload whose record got no answer, and whose read of the list a newer search replaced,
// says to check the list, never that the list was read again or could not be.
const toasts = vi.hoisted(() => ({ error: [] as Array<[string, string?]> }));
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/lib/hooks/useCompany", () => ({ useCompanyName: () => "Co" }));
vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: () => null }));
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({ storage: { from: () => ({ uploadToSignedUrl: async () => ({ error: null }) }) } }),
}));
vi.mock("@/components/ui/toast", () => ({
  useToast: () => ({ success: vi.fn(), error: (t: string, d?: string) => toasts.error.push([t, d]), info: vi.fn() }),
}));
vi.mock("@/components/files/FileDropzone", () => ({
  FileDropzone: ({ onFilesSelected }: { onFilesSelected: (items: Array<{ file: File; path: string }>, folder: boolean) => void }) => (
    <button onClick={() => onFilesSelected([{ file: new File(["x"], "a.txt", { type: "text/plain" }), path: "Kit/a.txt" }, { file: new File(["y"], "b.txt", { type: "text/plain" }), path: "Kit/b.txt" }], true)}>pick</button>
  ),
}));
vi.mock("@/components/files/ClassificationModal", () => ({
  ClassificationModal: ({ onSubmitDraft, onClose }: { onSubmitDraft?: (d: unknown) => Promise<void>; onClose: () => void }) =>
    onSubmitDraft ? (
      <button onClick={() => void onSubmitDraft({ title: "kit", description: "", departmentIds: [], taskIds: [], tags: [], accessRole: "everyone" }).then(onClose, () => {})}>save</button>
    ) : null,
}));

import FilesPage from "../page";

const file = (id: string, title: string) => ({
  id, title, description: null, mimeType: "application/zip", sizeBytes: 10, classificationLane: "casual", accessRole: "everyone",
  uploaderId: "u1", createdAt: "2026-12-01T00:00:00Z", departmentIds: [], taskIds: [], tags: [], storagePath: "p/1",
});
const ok = (files: unknown[]) => new Response(JSON.stringify({ files }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); toasts.error.length = 0; });

describe("Files library: a folder upload's read replaced by a newer search (round 38)", () => {
  it("says to check the list, without claiming it was or could not be read", async () => {
    let releaseQuiet: () => void = () => {};
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
      const url = String(u);
      if (url === "/api/files/upload-url") return new Response(JSON.stringify({ bucket: "b", storagePath: "p/x", token: "t" }));
      if (url === "/api/files" && init?.method === "POST") throw new TypeError("Failed to fetch");
      if (url.startsWith("/api/files?")) {
        reads += 1;
        if (reads === 2) {
          await new Promise<void>((r) => { releaseQuiet = r; });
          return ok([file("1", "Old deck")]);
        }
        return ok(url.includes("q=zeta") ? [file("9", "Zeta plan")] : [file("1", "Old deck")]);
      }
      return new Response(JSON.stringify({ departments: [], tasks: [], members: [] }));
    }));
    render(<FilesPage />);
    await screen.findByText("Old deck");
    fireEvent.click(screen.getByText("pick"));
    fireEvent.click(await screen.findByText("save"));
    await waitFor(() => expect(reads).toBe(2));
    fireEvent.change(screen.getByPlaceholderText("Search title or description…"), { target: { value: "zeta" } });
    await screen.findByText("Zeta plan");
    await act(async () => { releaseQuiet(); });
    await waitFor(() => expect(toasts.error).toHaveLength(1));
    expect(toasts.error[0]?.[1]).toBe("The server did not answer, so the folder may have been uploaded. Check the list before uploading it again.");
    expect(screen.getByText("Zeta plan")).toBeTruthy();
  });
});
