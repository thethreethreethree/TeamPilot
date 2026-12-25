// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

// Supervisor round 31: a batch where one file got no answer and the others were refused reported only the unsure
// one, so the refused files vanished without a word. The toast now says both.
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
    <button
      onClick={() =>
        onFilesSelected(
          [
            { file: new File(["x"], "brief.pdf", { type: "application/pdf" }), path: "brief.pdf" },
            { file: new File(["y"], "notes.pdf", { type: "application/pdf" }), path: "notes.pdf" },
          ],
          false,
        )
      }
    >
      pick
    </button>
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

function serve() {
  let metas = 0;
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
    const url = String(u);
    if (url === "/api/files/upload-url") return new Response(JSON.stringify({ bucket: "b", storagePath: "p/x", token: "t" }));
    if (url === "/api/files" && init?.method === "POST") {
      metas += 1;
      if (metas === 1) throw new TypeError("Failed to fetch");
      return new Response(JSON.stringify({ error: "Storage is full." }), { status: 400 });
    }
    if (url.startsWith("/api/files?")) return new Response(JSON.stringify({ files: [] }));
    return new Response(JSON.stringify({ departments: [], tasks: [], members: [] }));
  }));
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); toasts.error.length = 0; toasts.success.length = 0; });

describe("Files library: a batch with one unsure file and one refused", () => {
  it("says the unsure one may be saved and names the refused one", async () => {
    serve();
    render(<FilesPage />);
    fireEvent.click(await screen.findByText("pick"));
    fireEvent.click(await screen.findByText("save"));
    await waitFor(() => expect(toasts.error[0]?.[0]).toBe("Not sure it went through"));
    expect(toasts.error[0]?.[1]).toMatch(/a file may have been saved/);
    expect(toasts.error[0]?.[1]).toMatch(/notes\.pdf was not uploaded: Storage is full\.$/); // Supervisor round 33: no ".." and no "e.g." for one file.
    expect(toasts.error[0]?.[1]).not.toMatch(/\.\.|e\.g\./);
  });
});
