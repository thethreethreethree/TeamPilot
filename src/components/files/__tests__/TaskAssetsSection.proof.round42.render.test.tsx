// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";

/**
 * Review round 42: Try again after an attach whose answer was lost took as proof that it landed any file of the same
 * title that was not on screen, which was every file when the first read had failed (the list was empty because it
 * failed), and anyone's new file. Only this person's own new file of this title is proof; a list never read proves
 * nothing. A new attach starts without the last one's line, and a Try again that fails again says so.
 */
const toasts = vi.hoisted(() => ({ error: [] as Array<[string, string?]> }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ success: () => {}, error: (t: string, d?: string) => toasts.error.push([t, d]) }) }));
vi.mock("../FileDropzone", () => ({
  FileDropzone: ({ onFileSelected }: { onFileSelected: (f: File) => void }) => (
    <button onClick={() => onFileSelected(new File(["x"], "brief.pdf", { type: "application/pdf" }))}>pick</button>
  ),
}));
vi.mock("../ClassificationModal", () => ({
  ClassificationModal: ({ onSubmitDraft, onClose }: { onSubmitDraft?: (d: unknown) => Promise<void>; onClose: () => void }) =>
    onSubmitDraft ? <button onClick={() => onSubmitDraft({ title: "brief", description: "", departmentIds: [], taskIds: [], tags: [], accessRole: "everyone" }).then(onClose, () => {})}>save</button> : null,
}));
vi.mock("../FileCard", () => ({ FileCard: ({ file }: { file: { title: string } }) => <div>{file.title}</div> }));
vi.mock("@/lib/hooks/useCurrentUserId", () => ({ useCurrentUserId: () => "me" }));
import { TaskAssetsSection } from "../TaskAssetsSection";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); toasts.error.length = 0; });
const row = (id: string, title: string, uploaderId = "me") => ({ id, title, description: null, mimeType: "text/plain", sizeBytes: 1, classificationLane: "casual", accessRole: "everyone", uploaderId, createdAt: "2026-12-01T00:00:00Z", departmentIds: [], taskIds: ["t1"], tags: [] });
type Read = "fail" | Array<ReturnType<typeof row>>;
/** reads: what each read of the files answers, in order; the last repeats. post: what each attach answers. */
function serve(reads: Read[], posts: Array<"lost" | "ok"> = ["lost"]) {
  let n = 0;
  let p = 0;
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
    const url = String(u);
    if (url === "/api/files" && init?.method === "POST") {
      const how = posts[Math.min(p++, posts.length - 1)];
      if (how === "lost") throw new TypeError("Failed to fetch");
      return new Response(JSON.stringify({ ok: true }), { status: 201 });
    }
    if (url.startsWith("/api/files")) {
      const r = reads[Math.min(n++, reads.length - 1)]!;
      if (r === "fail") throw new TypeError("Failed to fetch");
      return new Response(JSON.stringify({ files: r, casual: { remaining: 3 } }));
    }
    return new Response(JSON.stringify({ departments: [], tasks: [] }));
  }));
}
const ATTACHED = "The server did not answer, but the file was attached. It is in the list below.";
const FAILED = /could not be read again\. Press Try again to read them/;
async function attach() {
  fireEvent.click(screen.getByText("pick"));
  fireEvent.click(await screen.findByText("save"));
}

describe("TaskAssetsSection: what proves a lost attach landed (review round 42)", () => {
  it("D1: the first read failed, and Try again finds an older file of this title: no claim, and the line asks to check it", async () => {
    serve(["fail", "fail", [row("old-1", "brief")]]);
    render(<TaskAssetsSection taskId="t1" />);
    await screen.findByText(/Couldn.t load this task.s files/);
    await attach();
    fireEvent.click(within(await screen.findByText(FAILED)).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/show a file named “brief”, but the files from before could not be read: check whether it is the one just attached before attaching it again\./)).toBeTruthy();
    expect(screen.queryByText(ATTACHED)).toBeNull();
  });

  it("D1: the first read failed, and the read right after finds a file of this title: the toast makes no claim either", async () => {
    serve(["fail", [row("old-1", "brief")]]);
    render(<TaskAssetsSection taskId="t1" />);
    await screen.findByText(/Couldn.t load this task.s files/);
    await attach();
    await waitFor(() => expect(toasts.error).toHaveLength(1));
    expect(toasts.error[0]?.[1]).toMatch(/show a file named “brief”, but the files from before could not be read/);
  });

  it("TA1: an older file of this title that was already on screen is not proof", async () => {
    serve([[row("old-1", "brief")], "fail", [row("old-1", "brief")]]);
    render(<TaskAssetsSection taskId="t1" />);
    await screen.findByText("brief");
    await attach();
    fireEvent.click(within(await screen.findByText(FAILED)).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/The files below were read again: check them before attaching it again\./)).toBeTruthy();
    expect(screen.queryByText(ATTACHED)).toBeNull();
  });

  it("TA5: a new file of another title is not proof", async () => {
    serve([[row("old-1", "Old deck")], "fail", [row("old-1", "Old deck"), row("n-2", "Pricing sheet")]]);
    render(<TaskAssetsSection taskId="t1" />);
    await screen.findByText("Old deck");
    await attach();
    fireEvent.click(within(await screen.findByText(FAILED)).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Pricing sheet")).toBeTruthy();
    expect(screen.queryByText(ATTACHED)).toBeNull();
  });

  it("TA5: a colleague's new file of this title is not proof", async () => {
    serve([[row("old-1", "Old deck")], "fail", [row("old-1", "Old deck"), row("n-2", "brief", "colleague")]]);
    render(<TaskAssetsSection taskId="t1" />);
    await screen.findByText("Old deck");
    await attach();
    fireEvent.click(within(await screen.findByText(FAILED)).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/The files below were read again: check them/)).toBeTruthy();
    expect(screen.queryByText(ATTACHED)).toBeNull();
  });

  it("this person's own new file of this title is proof", async () => {
    serve([[row("old-1", "Old deck")], "fail", [row("old-1", "Old deck"), row("n-2", "brief")]]);
    render(<TaskAssetsSection taskId="t1" />);
    await screen.findByText("Old deck");
    await attach();
    fireEvent.click(within(await screen.findByText(FAILED)).getByRole("button", { name: "Try again" }));
    expect((await screen.findByText(ATTACHED)).getAttribute("role")).toBe("status");
  });

  it("TA4: the next attach, which saves, leaves no line from the last one", async () => {
    serve([[row("old-1", "Old deck")], "fail"], ["lost", "ok"]);
    render(<TaskAssetsSection taskId="t1" />);
    await screen.findByText("Old deck");
    await attach();
    await screen.findByText(FAILED);
    await attach();
    await waitFor(() => expect(screen.queryByText(FAILED)).toBeNull());
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });

  it("D5: a Try again whose read fails again says it still did not load", async () => {
    serve([[row("old-1", "Old deck")], "fail"]);
    render(<TaskAssetsSection taskId="t1" />);
    await screen.findByText("Old deck");
    await attach();
    const line = await screen.findByText(FAILED);
    expect(line.textContent).not.toContain("It still did not load.");
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.getByText(FAILED).textContent).toContain("It still did not load."));
    expect(within(screen.getByText(FAILED)).getByRole("button", { name: "Try again" })).toBeTruthy();
  });

  it("D5: the Retry under a list that never loaded says when it failed again", async () => {
    serve(["fail"]);
    render(<TaskAssetsSection taskId="t1" />);
    const line = await screen.findByText(/Couldn.t load this task.s files\./);
    expect(line.textContent).not.toContain("It still did not load.");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(screen.getByText(/Couldn.t load this task.s files\./).textContent).toContain("It still did not load."));
  });
});
