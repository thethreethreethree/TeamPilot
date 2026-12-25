// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * Uploading a file (supervisor round 28). An upload whose answer never came back said "Network error." (or "Upload
 * failed."), so the person uploaded the same file again and the library held it twice. The request that files the file
 * now reads a lost answer, or a gateway page with no sentence, as "may have been uploaded", and tells the caller so it
 * can read its list again. A failure before that request (signing) files nothing and keeps its own message.
 */
vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: ({ children }: { children?: React.ReactNode }) => <>{children}</> }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn() }) }));
const { uploadToSignedUrl } = vi.hoisted(() => ({ uploadToSignedUrl: vi.fn(async () => ({ error: null })) }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ storage: { from: () => ({ uploadToSignedUrl }) } }) }));

import { FileDropzone, type UploadResult } from "../FileDropzone";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const MAY = "The server did not answer, so “notes.pdf” may have been uploaded. Check before uploading it again, so it is not added twice.";

function pick(container: HTMLElement) {
  const input = container.querySelector('input[type="file"]') as HTMLInputElement;
  fireEvent.change(input, { target: { files: [new File(["x"], "notes.pdf", { type: "application/pdf" })] } });
}

function mount(props: Partial<React.ComponentProps<typeof FileDropzone>> = {}) {
  const results: UploadResult[] = [];
  const view = render(<FileDropzone hiddenLabel onUploadComplete={(r) => results.push(r)} {...props} />);
  return { ...view, results };
}

describe("FileDropzone: an upload with no clear answer", () => {
  it("no answer says it may have been uploaded and tells the caller, never 'Network error'", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
    const { container, results } = mount();
    pick(container);
    expect((await screen.findByRole("alert")).textContent).toContain(MAY);
    expect(screen.queryByText(/Network error/)).toBeNull();
    expect(results).toEqual([{ ok: false, unknown: true, error: MAY }]);
  });

  it("a gateway page with no sentence is treated the same way", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<html>Gateway timeout</html>", { status: 504 })));
    const { container, results } = mount();
    pick(container);
    expect((await screen.findByRole("alert")).textContent).toContain(MAY);
    expect(results[0]).toMatchObject({ ok: false, unknown: true });
  });

  it("a refusal in the route's words is a refusal", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "Casual cap reached today (3/3)." }), { status: 429 })));
    const { container, results } = mount();
    pick(container);
    expect((await screen.findByRole("alert")).textContent).toContain("Casual cap reached today (3/3).");
    expect(results[0]).toEqual({ ok: false, error: "Casual cap reached today (3/3)." });
  });

  it("a filed upload whose answer was cut off says it was uploaded and tells the caller to read again", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response('{"file":{"id":"f', { status: 200 })));
    const { container, results } = mount();
    pick(container);
    expect((await screen.findByRole("alert")).textContent).toContain("“notes.pdf” was uploaded, but the answer was cut off.");
    expect(results[0]).toMatchObject({ ok: false, unknown: true });
  });

  it("direct upload: a lost answer to signing files nothing and is not called a maybe", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
    const { container, results } = mount({ endpoint: "/api/care/conversations/c1/agent-upload", signEndpoint: "/api/care/conversations/c1/agent-upload/sign" });
    pick(container);
    await waitFor(() => expect(results).toHaveLength(1));
    expect(results[0]!.unknown).toBeUndefined();
    expect(screen.getByRole("alert").textContent).not.toContain("may have been uploaded");
  });

  it("direct upload: a lost answer to the finalize step, after the bytes are stored, is a maybe", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.endsWith("/sign")) return new Response(JSON.stringify({ bucket: "b", storagePath: "p", token: "t" }));
      throw new TypeError("Failed to fetch");
    }));
    const { container, results } = mount({ endpoint: "/api/care/conversations/c1/agent-upload", signEndpoint: "/api/care/conversations/c1/agent-upload/sign" });
    pick(container);
    expect((await screen.findByRole("alert")).textContent).toContain(MAY);
    expect(results[0]).toMatchObject({ ok: false, unknown: true });
  });
});
