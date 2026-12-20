// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/** C-CI-98: importing past recordings, one call per file, saved without transcribing, each row honest about where it got to. */
const { upload } = vi.hoisted(() => ({ upload: vi.fn(async () => ({ error: null as null | { message: string } })) }));
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({ storage: { from: () => ({ uploadToSignedUrl: upload }) } }),
}));

import { BulkRecordingImport } from "@/components/remote-sales/BulkRecordingImport";

type Call = { url: string; method: string; body: Record<string, unknown> | null };

function stub(opts: { failSignFor?: string } = {}) {
  const calls: Call[] = [];
  let n = 0;
  const f = vi.fn(async (u: string, init?: RequestInit) => {
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null;
    calls.push({ url: u, method: init?.method ?? "GET", body });
    if (u === "/api/coach/sales-session") {
      n += 1;
      return new Response(JSON.stringify({ session: { id: `call${n}` } }));
    }
    if (u.endsWith("/upload-recording/sign")) {
      if (opts.failSignFor && body?.filename === opts.failSignFor) return new Response(JSON.stringify({ error: "Recording too large (max 100MB)." }), { status: 413 });
      return new Response(JSON.stringify({ bucket: "b", storagePath: "p", token: "t" }));
    }
    return new Response(JSON.stringify({ ok: true }));
  });
  vi.stubGlobal("fetch", f);
  return calls;
}

function file(name: string, type: string, daysAgo: number) {
  return new File(["x".repeat(2048)], name, { type, lastModified: Date.now() - daysAgo * 24 * 60 * 60 * 1000 });
}

function openAndPick(files: File[]) {
  render(<BulkRecordingImport />);
  const fold = screen.getByRole("button", { name: "Import past recordings" });
  expect(fold.getAttribute("aria-expanded")).toBe("false");
  fireEvent.click(fold);
  fireEvent.change(screen.getByTestId("bulk-import-input"), { target: { files } });
}

// The consent box (ConsentCheck); the other is "Not rubric calls".
const consentBox = () => screen.getAllByRole("checkbox").find((b) => !b.closest("label")?.textContent?.includes("Not rubric calls"))!;

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  upload.mockClear();
});

describe("BulkRecordingImport", () => {
  it("makes one call per file, dated from the file, saves the audio without transcribing, and ends the call", async () => {
    const calls = stub();
    openAndPick([file("Acme_intro.m4a", "audio/mp4", 3), file("Old call.mp3", "audio/mpeg", 200), file("notes.pdf", "application/pdf", 1)]);
    expect(screen.getByRole("status").textContent).toContain("notes.pdf (not a recording)");
    const list = screen.getByRole("list", { name: "Recordings to import" });
    expect(list.textContent).toContain("older than 90 days, dated today");
    expect((screen.getByLabelText("Title for Acme_intro.m4a") as HTMLInputElement).value).toBe("Acme intro");

    const go = screen.getByRole("button", { name: "Import 2 recordings" }) as HTMLButtonElement;
    expect(go.disabled).toBe(true); // consent first
    fireEvent.click(consentBox());
    fireEvent.click(go);
    await waitFor(() => expect(screen.getAllByRole("link", { name: "Saved · open call" }).length).toBe(2));

    const creates = calls.filter((c) => c.url === "/api/coach/sales-session");
    expect(creates.map((c) => c.body?.clientLabel)).toEqual(["Acme intro", "Old call"]);
    expect(typeof creates[0]?.body?.startedAt).toBe("string");
    expect(creates[1]?.body?.startedAt).toBeUndefined();
    expect(creates.every((c) => c.body?.context === "phone")).toBe(true);
    expect(creates.every((c) => c.body?.rubric === undefined)).toBe(true); // scored as usual unless marked
    const saves = calls.filter((c) => c.url.endsWith("/upload-recording"));
    expect(saves.every((c) => c.body?.persistOnly === true)).toBe(true);
    expect(calls.filter((c) => c.url.endsWith("/consent")).length).toBe(2);
    expect(calls.filter((c) => c.method === "PATCH").map((c) => c.body)).toEqual([{ status: "ended" }, { status: "ended" }]);
    expect(upload).toHaveBeenCalledTimes(2);
    // Order: the first call is created, uploaded and ended before the second starts.
    const firstEnd = calls.findIndex((c) => c.method === "PATCH");
    const secondCreate = calls.findIndex((c, i) => i > 0 && c.url === "/api/coach/sales-session" && c.body?.clientLabel === "Old call");
    expect(firstEnd).toBeLessThan(secondCreate);
  });

  it("marked as not rubric calls, every call is created that way; unmarked, none is (supervisor 2026-12-20)", async () => {
    const calls = stub();
    openAndPick([file("Intro one.m4a", "audio/mp4", 3), file("Intro two.m4a", "audio/mp4", 4)]);
    fireEvent.click(screen.getByLabelText(/Not rubric calls/));
    fireEvent.click(consentBox());
    fireEvent.click(screen.getByRole("button", { name: "Import 2 recordings" }));
    await waitFor(() => expect(screen.getAllByRole("link", { name: "Saved · open call" }).length).toBe(2));
    const creates = calls.filter((c) => c.url === "/api/coach/sales-session");
    expect(creates.map((c) => c.body?.rubric)).toEqual([false, false]);
  });

  it("says why a file failed, links its call, and does not make a second call for it", async () => {
    const calls = stub({ failSignFor: "big.wav" });
    openAndPick([file("big.wav", "audio/wav", 1), file("ok.mp3", "audio/mpeg", 1)]);
    fireEvent.click(consentBox());
    fireEvent.click(screen.getByRole("button", { name: "Import 2 recordings" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Recording too large (max 100MB).");
    await waitFor(() => expect(screen.getByRole("link", { name: "Saved · open call" })).toBeTruthy());
    expect(screen.getByRole("link", { name: "Open call" }).getAttribute("href")).toBe("/dashboard/remote-sales/calls/call1");
    const again = screen.getByRole("button", { name: /Import 0 recordings/ }) as HTMLButtonElement;
    expect(again.disabled).toBe(true);
    expect(calls.filter((c) => c.url === "/api/coach/sales-session").length).toBe(2);
  });

  it("takes at most 20 files and names the ones left out", () => {
    stub();
    openAndPick(Array.from({ length: 22 }, (_, i) => file(`c${i}.mp3`, "audio/mpeg", 1)));
    expect(screen.getByRole("button", { name: "Import 20 recordings" })).toBeTruthy();
    expect(screen.getByRole("status").textContent).toContain("c21.mp3 (over 20 files)");
  });
});
