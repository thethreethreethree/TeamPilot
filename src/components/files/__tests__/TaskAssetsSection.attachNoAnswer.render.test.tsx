// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

// A file attached with no answer may be saved: saving again uploaded a second copy (round 30 sweep).
const toasts = vi.hoisted(() => ({ error: [] as Array<[string, string?]>, success: [] as string[] }));
vi.mock("@/components/ui/toast", () => ({
  useToast: () => ({ success: (t: string) => toasts.success.push(t), error: (t: string, d?: string) => toasts.error.push([t, d]) }),
}));
vi.mock("../FileDropzone", () => ({
  FileDropzone: ({ onFileSelected }: { onFileSelected: (f: File) => void }) => (
    <button onClick={() => onFileSelected(new File(["x"], "brief.pdf", { type: "application/pdf" }))}>pick</button>
  ),
}));
// The real modal closes when onSubmitDraft resolves and shows the error when it throws.
vi.mock("../ClassificationModal", async () => {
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
vi.mock("../FileCard", () => ({ FileCard: ({ file }: { file: { title: string } }) => <div>{file.title}</div> }));

import { TaskAssetsSection } from "../TaskAssetsSection";

let filesReads = 0;
function serve(post: () => Promise<Response>) {
  filesReads = 0;
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
    const url = String(u);
    if (url === "/api/files" && init?.method === "POST") return post();
    if (url.startsWith("/api/files")) { filesReads += 1; return new Response(JSON.stringify({ files: [], casual: { remaining: 3 } })); }
    return new Response(JSON.stringify({ departments: [], tasks: [] }));
  }));
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); toasts.error.length = 0; toasts.success.length = 0; });

async function attach() {
  render(<TaskAssetsSection taskId="t1" />);
  await waitFor(() => expect(filesReads).toBe(1));
  fireEvent.click(screen.getByText("pick"));
  fireEvent.click(screen.getByText("save"));
}

describe("TaskAssetsSection: attaching with no answer", () => {
  it.each([
    ["no answer", () => Promise.reject(new TypeError("Failed to fetch"))],
    ["a gateway page", async () => new Response("<html>504</html>", { status: 504 })],
  ])("%s: closes the form, says it may be attached, and reads the files again", async (_n, post) => {
    serve(post);
    await attach();
    await waitFor(() => expect(toasts.error[0]?.[0]).toBe("Not sure it went through"));
    expect(toasts.error[0]?.[1]).toMatch(/may have been attached/);
    await waitFor(() => expect(filesReads).toBe(2));
    expect(screen.queryByText("save")).toBeNull();
    expect(screen.queryByText(/modal error/)).toBeNull();
  });

  it.each([
    ["works", "The server did not answer, so the file may have been attached. The files below were read again: check them before attaching it again.", "brief"],
    ["fails", "The server did not answer, so the file may have been attached, and the files could not be read again. Reload the page in a moment and check them before attaching it again.", "Old deck"],
  ])("no answer and a re-read that %s: the toast says which, and the files on screen are the newest read", async (second, line, shown) => {
    let reads = 0;
    const row = (id: string, title: string) => ({ id, title, description: null, mimeType: "text/plain", sizeBytes: 1, classificationLane: "casual", accessRole: "everyone", uploaderId: "u1", createdAt: "2026-12-01T00:00:00Z", departmentIds: [], taskIds: ["t1"], tags: [] });
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
      const url = String(u);
      if (url === "/api/files" && init?.method === "POST") throw new TypeError("Failed to fetch");
      if (url.startsWith("/api/files")) {
        reads += 1;
        if (reads === 1) return new Response(JSON.stringify({ files: [row("1", "Old deck")], casual: { remaining: 3 } }));
        if (second === "fails") throw new TypeError("Failed to fetch");
        return new Response(JSON.stringify({ files: [row("1", "Old deck"), row("2", "brief")], casual: { remaining: 3 } }));
      }
      return new Response(JSON.stringify({ departments: [], tasks: [] }));
    }));
    render(<TaskAssetsSection taskId="t1" />);
    await screen.findByText("Old deck");
    fireEvent.click(screen.getByText("pick"));
    fireEvent.click(screen.getByText("save"));
    await waitFor(() => expect(toasts.error[0]?.[1]).toBe(line));
    expect(screen.getByText(shown)).toBeTruthy();
    expect(screen.getByText("Old deck")).toBeTruthy();
    expect(screen.queryByText(/Couldn.t load this task/)).toBeNull();
  });

  it("a refusal stays in the form with the route's sentence", async () => {
    serve(async () => new Response(JSON.stringify({ error: "That file type isn't allowed." }), { status: 400 }));
    await attach();
    expect(await screen.findByText(/modal error: That file type isn't allowed\./)).toBeTruthy();
    expect(toasts.error).toHaveLength(0);
  });
});
