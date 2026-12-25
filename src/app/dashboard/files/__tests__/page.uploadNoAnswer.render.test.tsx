// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";

// The file record saved with no answer may exist: saving again made a second copy (round 30 sweep).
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
    <button onClick={() => onFilesSelected([{ file: new File(["x"], "brief.pdf", { type: "application/pdf" }), path: "brief.pdf" }], false)}>pick</button>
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
  id, title, description: null, mimeType: "text/plain", sizeBytes: 10, classificationLane: "casual", accessRole: "everyone",
  uploaderId: "u1", createdAt: "2026-12-01T00:00:00Z", departmentIds: [], taskIds: [], tags: [], storagePath: "p/1",
});

let listReads = 0;
function serve(meta: () => Promise<Response>) {
  listReads = 0;
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
    const url = String(u);
    if (url === "/api/files/upload-url") return new Response(JSON.stringify({ bucket: "b", storagePath: "p/x", token: "t" }));
    if (url === "/api/files" && init?.method === "POST") return meta();
    if (url.startsWith("/api/files?")) { listReads += 1; return new Response(JSON.stringify({ files: [] })); }
    return new Response(JSON.stringify({ departments: [], tasks: [], members: [] }));
  }));
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); toasts.error.length = 0; toasts.success.length = 0; });

describe("Files library: an upload whose file record had no answer", () => {
  it.each([
    ["no answer", () => Promise.reject(new TypeError("Failed to fetch"))],
    ["a gateway page", async () => new Response("<html>504</html>", { status: 504 })],
  ])("%s: closes the form, says it may be saved, and reads the list again", async (_n, meta) => {
    serve(meta);
    render(<FilesPage />);
    await waitFor(() => expect(listReads).toBeGreaterThan(0));
    const before = listReads;
    fireEvent.click(screen.getByText("pick"));
    fireEvent.click(await screen.findByText("save"));
    await waitFor(() => expect(toasts.error[0]?.[0]).toBe("Not sure it went through"));
    expect(toasts.error[0]?.[1]).toMatch(/a file may have been saved/);
    await waitFor(() => expect(listReads).toBeGreaterThan(before));
    expect(screen.queryByText("save")).toBeNull();
    expect(screen.queryByText(/modal error/)).toBeNull();
  });

  it("no answer and a re-read that works: says the list was read again, and shows the file the read found", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
      const url = String(u);
      if (url === "/api/files/upload-url") return new Response(JSON.stringify({ bucket: "b", storagePath: "p/x", token: "t" }));
      if (url === "/api/files" && init?.method === "POST") throw new TypeError("Failed to fetch");
      if (url.startsWith("/api/files?")) {
        reads += 1;
        return new Response(JSON.stringify({ files: reads === 1 ? [file("1", "Old deck")] : [file("1", "Old deck"), file("2", "brief")] }));
      }
      return new Response(JSON.stringify({ departments: [], tasks: [], members: [] }));
    }));
    render(<FilesPage />);
    await screen.findByText("Old deck");
    fireEvent.click(screen.getByText("pick"));
    fireEvent.click(await screen.findByText("save"));
    await waitFor(() => expect(toasts.error[0]?.[1]).toBe("The server did not answer, so a file may have been saved. The list was read again: check it before uploading it again."));
    expect(await screen.findByText("brief")).toBeTruthy();
  });

  it("no answer and a re-read that fails: says the list could not be read, and keeps the files on screen", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
      const url = String(u);
      if (url === "/api/files/upload-url") return new Response(JSON.stringify({ bucket: "b", storagePath: "p/x", token: "t" }));
      if (url === "/api/files" && init?.method === "POST") throw new TypeError("Failed to fetch");
      if (url.startsWith("/api/files?")) {
        reads += 1;
        if (reads > 1) throw new TypeError("Failed to fetch");
        return new Response(JSON.stringify({ files: [file("1", "Old deck")] }));
      }
      return new Response(JSON.stringify({ departments: [], tasks: [], members: [] }));
    }));
    render(<FilesPage />);
    await screen.findByText("Old deck");
    fireEvent.click(screen.getByText("pick"));
    fireEvent.click(await screen.findByText("save"));
    // Sweep 2026-12-25: said on the page with Try again (a toast cannot hold the button), never "Reload the page".
    const line = await screen.findByText(
      /^The server did not answer, so a file may have been saved, and the list could not be read again\. Press Try again to read it, and check it before uploading it again\./,
    );
    expect(within(line).getByRole("button", { name: "Try again" })).toBeTruthy();
    expect(screen.queryByText(/Reload/)).toBeNull();
    expect(reads).toBe(2);
    expect(screen.getByText("Old deck")).toBeTruthy();
    expect(screen.queryByText(/Couldn.t load your files/)).toBeNull();
  });

  it("Try again after the failed read: a read that works settles the line and shows the file the read found", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
      const url = String(u);
      if (url === "/api/files/upload-url") return new Response(JSON.stringify({ bucket: "b", storagePath: "p/x", token: "t" }));
      if (url === "/api/files" && init?.method === "POST") throw new TypeError("Failed to fetch");
      if (url.startsWith("/api/files?")) {
        reads += 1;
        if (reads === 2) throw new TypeError("Failed to fetch");
        return new Response(JSON.stringify({ files: reads === 1 ? [file("1", "Old deck")] : [file("1", "Old deck"), file("2", "brief")] }));
      }
      return new Response(JSON.stringify({ departments: [], tasks: [], members: [] }));
    }));
    render(<FilesPage />);
    await screen.findByText("Old deck");
    fireEvent.click(screen.getByText("pick"));
    fireEvent.click(await screen.findByText("save"));
    const line = await screen.findByText(/a file may have been saved, and the list could not be read again/);
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("The server did not answer, so a file may have been saved. The list was read again: check it before uploading it again.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    expect(await screen.findByText("brief")).toBeTruthy();
    expect(reads).toBe(3);
  });

  it("a refusal stays in the form with the route's sentence", async () => {
    serve(async () => new Response(JSON.stringify({ error: "Storage is full." }), { status: 400 }));
    render(<FilesPage />);
    await waitFor(() => expect(listReads).toBeGreaterThan(0));
    fireEvent.click(screen.getByText("pick"));
    fireEvent.click(await screen.findByText("save"));
    expect(await screen.findByText(/modal error: .*Storage is full\./)).toBeTruthy();
    expect(toasts.error).toHaveLength(0);
  });
});
