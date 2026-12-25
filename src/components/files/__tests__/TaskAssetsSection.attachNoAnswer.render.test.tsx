// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";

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
// The person attaching: only a new file of theirs is taken as this attach (review round 42).
vi.mock("@/lib/hooks/useCurrentUserId", () => ({ useCurrentUserId: () => "u1" }));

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

  const row = (id: string, title: string) => ({ id, title, description: null, mimeType: "text/plain", sizeBytes: 1, classificationLane: "casual", accessRole: "everyone", uploaderId: "u1", createdAt: "2026-12-01T00:00:00Z", departmentIds: [], taskIds: ["t1"], tags: [] });
  /** reads: what each read of the files after the first answers ("fail" throws). */
  function serveReads(reads: Array<"fail" | Array<ReturnType<typeof row>>>) {
    let n = 0;
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
      const url = String(u);
      if (url === "/api/files" && init?.method === "POST") throw new TypeError("Failed to fetch");
      if (url.startsWith("/api/files")) {
        n += 1;
        if (n === 1) return new Response(JSON.stringify({ files: [row("1", "Old deck")], casual: { remaining: 3 } }));
        const r = reads[Math.min(n - 2, reads.length - 1)];
        if (r === "fail") throw new TypeError("Failed to fetch");
        return new Response(JSON.stringify({ files: r, casual: { remaining: 3 } }));
      }
      return new Response(JSON.stringify({ departments: [], tasks: [] }));
    }));
    return () => n;
  }
  async function attachOverOldDeck() {
    render(<TaskAssetsSection taskId="t1" />);
    await screen.findByText("Old deck");
    fireEvent.click(screen.getByText("pick"));
    fireEvent.click(screen.getByText("save"));
  }
  const FAILED = /^The server did not answer, so the file may have been attached, and the files could not be read again\. Press Try again to read them, and check them before attaching it again\./;

  it("no answer and a re-read that works: the toast says the files were read again, and the files on screen are the newest read", async () => {
    serveReads([[row("1", "Old deck"), row("2", "brief")]]);
    await attachOverOldDeck();
    await waitFor(() => expect(toasts.error[0]?.[1]).toBe("The server did not answer, so the file may have been attached. The files below were read again: check them before attaching it again."));
    expect(screen.getByText("brief")).toBeTruthy();
    expect(screen.getByText("Old deck")).toBeTruthy();
    expect(screen.queryByText(/Couldn.t load this task/)).toBeNull();
  });

  // Sweep 2026-12-25: the line said to reload the page, which threw away what was typed on the task.
  it("no answer and a re-read that fails: the line stays in the panel with Try again, and the files on screen are kept", async () => {
    serveReads(["fail"]);
    await attachOverOldDeck();
    const line = await screen.findByText(FAILED);
    expect(line.getAttribute("role")).toBe("status");
    expect(within(line).getByRole("button", { name: "Try again" })).toBeTruthy();
    expect(screen.getByText("Old deck")).toBeTruthy();
    expect(screen.queryByText(/Couldn.t load this task/)).toBeNull();
    expect(toasts.error).toHaveLength(0);
  });
  it("Try again with a read that finds the file says it was attached and shows it", async () => {
    const reads = serveReads(["fail", [row("1", "Old deck"), row("2", "brief")]]);
    await attachOverOldDeck();
    fireEvent.click(within(await screen.findByText(FAILED)).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("The server did not answer, but the file was attached. It is in the list below.")).toBeTruthy();
    expect(reads()).toBe(3);
    expect(screen.getByText("brief")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });
  it("Try again with a read that works but has no new file says the files were read again", async () => {
    serveReads(["fail", [row("1", "Old deck")]]);
    await attachOverOldDeck();
    fireEvent.click(within(await screen.findByText(FAILED)).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("The server did not answer, so the file may have been attached. The files below were read again: check them before attaching it again.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });
  it("Try again with a read that fails again keeps the line and Try again", async () => {
    const reads = serveReads(["fail", "fail"]);
    await attachOverOldDeck();
    fireEvent.click(within(await screen.findByText(FAILED)).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(reads()).toBe(3));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Reading…" })).toBeNull());
    expect(within(await screen.findByText(FAILED)).getByRole("button", { name: "Try again" })).toBeTruthy();
    expect(screen.getByText("Old deck")).toBeTruthy();
  });

  it("a refusal stays in the form with the route's sentence", async () => {
    serve(async () => new Response(JSON.stringify({ error: "That file type isn't allowed." }), { status: 400 }));
    await attach();
    expect(await screen.findByText(/modal error: That file type isn't allowed\./)).toBeTruthy();
    expect(toasts.error).toHaveLength(0);
  });
});
