// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, act, within } from "@testing-library/react";

/**
 * Review round 42: the line after an upload with no answer whose read failed. F2: its Try again, replaced by a newer read
 * (a search typed meanwhile), proves nothing about the list, so it must not say the list was read again. F3: the next
 * upload starts without the last one's line. D5: a Try again whose read fails again says it still did not load.
 */
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/lib/hooks/useCompany", () => ({ useCompanyName: () => "Co" }));
vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: () => null }));
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({ storage: { from: () => ({ uploadToSignedUrl: async () => ({ error: null }) }) } }),
}));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }) }));
vi.mock("@/components/files/FileDropzone", () => ({
  FileDropzone: ({ onFilesSelected }: { onFilesSelected: (items: Array<{ file: File; path: string }>, folder: boolean) => void }) => (
    <button onClick={() => onFilesSelected([{ file: new File(["x"], "brief.pdf", { type: "application/pdf" }), path: "brief.pdf" }], false)}>pick</button>
  ),
}));
vi.mock("@/components/files/ClassificationModal", () => ({
  ClassificationModal: ({ onSubmitDraft, onClose }: { onSubmitDraft?: (d: unknown) => Promise<void>; onClose: () => void }) =>
    onSubmitDraft ? (
      <button onClick={() => void onSubmitDraft({ title: "brief", description: "", departmentIds: [], taskIds: [], tags: [], accessRole: "everyone" }).then(onClose, () => {})}>save</button>
    ) : null,
}));
import FilesPage from "../page";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const file = (id: string, title: string) => ({
  id, title, description: null, mimeType: "text/plain", sizeBytes: 10, classificationLane: "casual", accessRole: "everyone",
  uploaderId: "u1", createdAt: "2026-12-01T00:00:00Z", departmentIds: [], taskIds: [], tags: [], storagePath: "p/1",
});
const ok = (files: unknown[]) => new Response(JSON.stringify({ files }));
function serve(list: (url: string, n: number) => Promise<Response>, posts: Array<"lost" | "ok"> = ["lost"]) {
  let n = 0;
  let p = 0;
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
    const url = String(u);
    if (url === "/api/files/upload-url") return new Response(JSON.stringify({ bucket: "b", storagePath: "p/x", token: "t" }));
    if (url === "/api/files" && init?.method === "POST") {
      if (posts[Math.min(p++, posts.length - 1)] === "lost") throw new TypeError("Failed to fetch");
      return new Response(JSON.stringify({ id: "f9" }), { status: 201 });
    }
    if (url.startsWith("/api/files?")) return list(url, ++n);
    return new Response(JSON.stringify({ departments: [], tasks: [], members: [] }));
  }));
  return () => n;
}
const FAILED = /a file may have been saved, and the list could not be read again\. Press Try again to read it/;
async function upload() {
  fireEvent.click(screen.getByText("pick"));
  fireEvent.click(await screen.findByText("save"));
}

describe("Files library: the line after a lost upload (review round 42)", () => {
  it("F2: a Try again replaced by a newer search does not say the list was read again", async () => {
    let releaseRetry: () => void = () => {};
    const reads = serve(async (url, n) => {
      if (n === 2) throw new TypeError("Failed to fetch");
      if (n === 3) {
        await new Promise<void>((r) => { releaseRetry = r; });
        return ok([file("1", "Old deck")]);
      }
      return ok(url.includes("q=zeta") ? [file("9", "Zeta plan")] : [file("1", "Old deck")]);
    });
    render(<FilesPage />);
    await screen.findByText("Old deck");
    await upload();
    fireEvent.click(within(await screen.findByText(FAILED)).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(reads()).toBe(3));
    fireEvent.change(screen.getByPlaceholderText("Search title or description…"), { target: { value: "zeta" } });
    await screen.findByText("Zeta plan");
    await act(async () => { releaseRetry(); });
    expect(await screen.findByText("The server did not answer, so a file may have been saved. Check the list before uploading it again.")).toBeTruthy();
    expect(screen.queryByText(/The list was read again/)).toBeNull();
  });

  it("F3: the next upload, which saves, leaves no line from the last one", async () => {
    serve(async (_u, n) => (n === 2 ? Promise.reject(new TypeError("Failed to fetch")) : ok([file("1", "Old deck")])), ["lost", "ok"]);
    render(<FilesPage />);
    await screen.findByText("Old deck");
    await upload();
    await screen.findByText(FAILED);
    await upload();
    await waitFor(() => expect(screen.queryByText(FAILED)).toBeNull());
  });

  it("D5: a Try again whose read fails again says it still did not load", async () => {
    serve(async (_u, n) => (n >= 2 ? Promise.reject(new TypeError("Failed to fetch")) : ok([file("1", "Old deck")])));
    render(<FilesPage />);
    await screen.findByText("Old deck");
    await upload();
    const line = await screen.findByText(FAILED);
    expect(line.textContent).not.toContain("It still did not load.");
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.getByText(FAILED).textContent).toContain("It still did not load."));
    expect(within(screen.getByText(FAILED)).getByRole("button", { name: "Try again" })).toBeTruthy();
  });
});
