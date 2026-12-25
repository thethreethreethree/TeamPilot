// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

// A folder upload whose record got no answer: the toast says whether the list was read again (a failed read keeps the cards).
const toasts = vi.hoisted(() => ({ error: [] as Array<[string, string?]>, success: [] as string[] }));
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/lib/hooks/useCompany", () => ({ useCompanyName: () => "Co" }));
vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: () => null }));
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({ storage: { from: () => ({ uploadToSignedUrl: async () => ({ error: null }) }) } }),
}));
vi.mock("@/components/ui/toast", () => ({
  useToast: () => ({ success: (t: string) => toasts.success.push(t), error: (t: string, d?: string) => toasts.error.push([t, d]), info: vi.fn() }),
}));
vi.mock("@/components/files/FileDropzone", () => ({
  FileDropzone: ({ onFilesSelected }: { onFilesSelected: (items: Array<{ file: File; path: string }>, folder: boolean) => void }) => (
    <button onClick={() => onFilesSelected([{ file: new File(["x"], "a.txt", { type: "text/plain" }), path: "Kit/a.txt" }, { file: new File(["y"], "b.txt", { type: "text/plain" }), path: "Kit/b.txt" }], true)}>pick</button>
  ),
}));
vi.mock("@/components/files/ClassificationModal", async () => {
  const { useState } = await import("react");
  return {
    ClassificationModal: ({ onSubmitDraft, onClose }: { onSubmitDraft?: (d: unknown) => Promise<void>; onClose: () => void }) => {
      const [err, setErr] = useState<string | null>(null);
      if (!onSubmitDraft) return null;
      return (
        <div>
          <button onClick={() => onSubmitDraft({ title: "brief", description: "", departmentIds: [], taskIds: [], tags: [], accessRole: "everyone" }).then(onClose, (e: Error) => setErr(e.message))}>save</button>
          {err && <p>modal error: {err}</p>}
        </div>
      );
    },
  };
});

import FilesPage from "../page";

const file = (id: string, title: string) => ({
  id, title, description: null, mimeType: "application/zip", sizeBytes: 10, classificationLane: "casual", accessRole: "everyone",
  uploaderId: "u1", createdAt: "2026-12-01T00:00:00Z", departmentIds: [], taskIds: [], tags: [], storagePath: "p/1",
});
function serve(second: "works" | "fails") {
  let reads = 0;
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
    const url = String(u);
    if (url === "/api/files/upload-url") return new Response(JSON.stringify({ bucket: "b", storagePath: "p/x", token: "t" }));
    if (url === "/api/files" && init?.method === "POST") throw new TypeError("Failed to fetch");
    if (url.startsWith("/api/files?")) {
      reads += 1;
      if (reads === 1) return new Response(JSON.stringify({ files: [file("1", "Old deck")] }));
      if (second === "fails") throw new TypeError("Failed to fetch");
      return new Response(JSON.stringify({ files: [file("1", "Old deck"), file("2", "brief")] }));
    }
    return new Response(JSON.stringify({ departments: [], tasks: [], members: [] }));
  }));
  return () => reads;
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); toasts.error.length = 0; toasts.success.length = 0; });

describe("Files library: a folder upload whose record had no answer", () => {
  it("a re-read that works: says the list was read again, and shows what the read found", async () => {
    serve("works");
    render(<FilesPage />);
    await screen.findByText("Old deck");
    fireEvent.click(screen.getByText("pick"));
    fireEvent.click(await screen.findByText("save"));
    await waitFor(() => expect(toasts.error[0]?.[1]).toBe("The server did not answer, so the folder may have been uploaded. The list was read again: check it before uploading it again."));
    expect(await screen.findByText("brief")).toBeTruthy();
  });

  it("a re-read that fails: says the list could not be read, and keeps the files on screen", async () => {
    const reads = serve("fails");
    render(<FilesPage />);
    await screen.findByText("Old deck");
    fireEvent.click(screen.getByText("pick"));
    fireEvent.click(await screen.findByText("save"));
    await waitFor(() => expect(toasts.error[0]?.[1]).toBe(
      "The server did not answer, so the folder may have been uploaded, and the list could not be read again. Reload the page in a moment and check it before uploading it again.",
    ));
    expect(reads()).toBe(2);
    expect(screen.getByText("Old deck")).toBeTruthy();
    expect(screen.queryByText(/Couldn.t load your files/)).toBeNull();
  });
});
