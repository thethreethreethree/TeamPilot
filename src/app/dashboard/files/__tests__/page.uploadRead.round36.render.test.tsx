// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, act } from "@testing-library/react";

// Cross-exam round 36: the read after an upload with no answer. M2: a 5xx read keeps the cards. D6: a read replaced by
// a newer search is not a failed read. D8: that read uses the filters as they are when it runs, not as they were when
// the upload started.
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

const file = (id: string, title: string) => ({
  id, title, description: null, mimeType: "text/plain", sizeBytes: 10, classificationLane: "casual", accessRole: "everyone",
  uploaderId: "u1", createdAt: "2026-12-01T00:00:00Z", departmentIds: [], taskIds: [], tags: [], storagePath: "p/1",
});
const ok = (files: unknown[]) => new Response(JSON.stringify({ files }));

type ListServe = (url: string, n: number) => Promise<Response>;
function serve(list: ListServe, post: () => Promise<Response> = () => Promise.reject(new TypeError("Failed to fetch"))) {
  const urls: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
    const url = String(u);
    if (url === "/api/files/upload-url") return new Response(JSON.stringify({ bucket: "b", storagePath: "p/x", token: "t" }));
    if (url === "/api/files" && init?.method === "POST") return post();
    if (url.startsWith("/api/files?")) { urls.push(url); return list(url, urls.length); }
    return new Response(JSON.stringify({ departments: [], tasks: [], members: [] }));
  }));
  return urls;
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); toasts.error.length = 0; });

describe("Files library: the read after an upload with no answer (round 36)", () => {
  it("M2: a read refused with a 5xx keeps the cards and says the list could not be read", async () => {
    serve(async (_u, n) => (n === 1 ? ok([file("1", "Old deck")]) : new Response("{}", { status: 503 })));
    render(<FilesPage />);
    await screen.findByText("Old deck");
    fireEvent.click(screen.getByText("pick"));
    fireEvent.click(await screen.findByText("save"));
    // Sweep 2026-12-25: said on the page with Try again rather than in a toast.
    expect(await screen.findByText(/the list could not be read again\. Press Try again/)).toBeTruthy();
    expect(screen.getByText("Old deck")).toBeTruthy();
    expect(screen.queryByText(/Couldn.t load your files/)).toBeNull();
  });

  it("D6: a read replaced by a newer search makes no claim that the list could not be read", async () => {
    let releaseQuiet: () => void = () => {};
    serve(async (url, n) => {
      if (n === 2) {
        await new Promise<void>((r) => { releaseQuiet = r; });
        return ok([file("1", "Old deck")]);
      }
      return ok(url.includes("q=zeta") ? [file("9", "Zeta plan")] : [file("1", "Old deck")]);
    });
    render(<FilesPage />);
    await screen.findByText("Old deck");
    fireEvent.click(screen.getByText("pick"));
    fireEvent.click(await screen.findByText("save"));
    await waitFor(() => expect(fetch).toHaveBeenCalledWith(expect.stringMatching(/^\/api\/files\?$/)));
    await waitFor(() => expect((fetch as unknown as { mock: { calls: unknown[][] } }).mock.calls.filter((c) => String(c[0]).startsWith("/api/files?")).length).toBe(2));
    fireEvent.change(screen.getByPlaceholderText("Search title or description…"), { target: { value: "zeta" } });
    await screen.findByText("Zeta plan");
    await act(async () => { releaseQuiet(); });
    await waitFor(() => expect(toasts.error).toHaveLength(1));
    expect(toasts.error[0]?.[1]).toBe("The server did not answer, so a file may have been saved. Check the list before uploading it again.");
    expect(screen.getByText("Zeta plan")).toBeTruthy();
  });

  it("D8: the read after a slow upload uses the search typed while it was out", async () => {
    let answerPost: () => void = () => {};
    const urls = serve(
      async (url) => ok(url.includes("q=zeta") ? [file("9", "Zeta plan")] : [file("1", "Old deck")]),
      () => new Promise<Response>((_r, reject) => { answerPost = () => reject(new TypeError("Failed to fetch")); }),
    );
    render(<FilesPage />);
    await screen.findByText("Old deck");
    fireEvent.click(screen.getByText("pick"));
    fireEvent.click(await screen.findByText("save"));
    await waitFor(() => expect(fetch).toHaveBeenCalledWith("/api/files", expect.objectContaining({ method: "POST" })));
    fireEvent.change(screen.getByPlaceholderText("Search title or description…"), { target: { value: "zeta" } });
    await screen.findByText("Zeta plan");
    const before = urls.length;
    await act(async () => { answerPost(); });
    await waitFor(() => expect(toasts.error).toHaveLength(1));
    expect(urls.length).toBeGreaterThan(before);
    expect(urls[urls.length - 1]).toContain("q=zeta");
    expect(screen.getByText("Zeta plan")).toBeTruthy();
    expect(screen.queryByText("Old deck")).toBeNull();
  });
});
