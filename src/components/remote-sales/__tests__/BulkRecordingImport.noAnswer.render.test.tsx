// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * A create whose answer is lost may still have made the call. The page looks for it before saying anything, carries on
 * with it when found, and never makes a second one unasked when it cannot tell.
 */
const { upload } = vi.hoisted(() => ({ upload: vi.fn(async () => ({ error: null as null | { message: string } })) }));
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({ storage: { from: () => ({ uploadToSignedUrl: upload }) } }),
}));

import { BulkRecordingImport } from "@/components/remote-sales/BulkRecordingImport";

type Session = { id: string; clientLabel: string | null; status: string; startedAt: string };
type Opts = {
  /** What the first create answers with; later creates answer normally. */
  firstCreate: "throw" | "gateway" | "cutoff" | "refused" | "sentence500" | "bare4xx" | "timeout408";
  /** Every create gets no answer, not only the first. */
  allLost?: boolean;
  /** The rep's calls as GET returns them, or "fail" for an unreadable list. Built from the create the server received. */
  list?: (made: { label: string; startedAt: string | null }[]) => Session[] | "fail";
};

function stub(opts: Opts) {
  const creates: { label: string; startedAt: string | null }[] = [];
  const urls: string[] = [];
  let n = 0;
  const f = vi.fn(async (u: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    urls.push(`${method} ${u}`);
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null;
    if (u === "/api/coach/sales-session" && method === "POST") {
      n += 1;
      creates.push({ label: String(body?.clientLabel), startedAt: (body?.startedAt as string | undefined) ?? null });
      if (opts.allLost) throw new TypeError("Failed to fetch");
      if (n === 1) {
        if (opts.firstCreate === "throw") throw new TypeError("Failed to fetch");
        if (opts.firstCreate === "gateway") return new Response("<html>Bad gateway</html>", { status: 502 });
        if (opts.firstCreate === "cutoff") return new Response('{"session":{"id":"ca', { status: 200 });
        if (opts.firstCreate === "timeout408") return new Response("<html>Request timeout</html>", { status: 408 });
        if (opts.firstCreate === "bare4xx") return new Response("<html>Too many requests</html>", { status: 429 });
        if (opts.firstCreate === "refused") return new Response(JSON.stringify({ error: "Not authenticated." }), { status: 401 });
        return new Response(JSON.stringify({ error: "Couldn't start the session." }), { status: 500 });
      }
      return new Response(JSON.stringify({ session: { id: `call${n}` } }));
    }
    if (u === "/api/coach/sales-session" && method === "GET") {
      const l = opts.list ? opts.list(creates) : [];
      if (l === "fail") return new Response(JSON.stringify({ error: "Failed" }), { status: 500 });
      return new Response(JSON.stringify({ sessions: l }));
    }
    if (u.endsWith("/upload-recording/sign")) return new Response(JSON.stringify({ bucket: "b", storagePath: "p", token: "t" }));
    return new Response(JSON.stringify({ ok: true }));
  });
  vi.stubGlobal("fetch", f);
  return { creates, urls };
}

function file(name: string, daysAgo: number) {
  return new File(["x".repeat(2048)], name, { type: "audio/mpeg", lastModified: Date.now() - daysAgo * 24 * 60 * 60 * 1000 });
}

function start(files: File[]) {
  render(<BulkRecordingImport />);
  fireEvent.click(screen.getByRole("button", { name: "Import past recordings" }));
  fireEvent.change(screen.getByTestId("bulk-import-input"), { target: { files } });
  const consent = screen.getAllByRole("checkbox").find((b) => !b.closest("label")?.textContent?.includes("Not rubric calls"))!;
  fireEvent.click(consent);
}

const importButton = () => screen.getByRole("button", { name: /^Import \d+ recordings?$/ }) as HTMLButtonElement;
const NO_ANSWER = /The server did not answer, so this call may have been made/;

// The call the server made for the first create, as the list returns it.
const madeFirst = (made: { label: string; startedAt: string | null }[]): Session[] => [
  { id: "made1", clientLabel: made[0]!.label, status: "active", startedAt: made[0]!.startedAt ?? new Date().toISOString() },
];

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  upload.mockClear();
});

describe("BulkRecordingImport when the create's answer is lost", () => {
  it("finds the call it made and carries on with it, making no second one", async () => {
    const { creates, urls } = stub({ firstCreate: "throw", list: madeFirst });
    start([file("Acme.mp3", 3)]);
    fireEvent.click(importButton());
    const link = await screen.findByRole("link", { name: "Saved · open call" });
    expect(link.getAttribute("href")).toBe("/dashboard/remote-sales/calls/made1");
    expect(creates.length).toBe(1);
    expect(urls).toContain("POST /api/coach/sales-session/made1/upload-recording/sign");
    expect(urls).toContain("PATCH /api/coach/sales-session/made1");
  });

  it("treats a cut-off success and a gateway page the same way", async () => {
    for (const firstCreate of ["cutoff", "gateway"] as const) {
      const { creates } = stub({ firstCreate, list: madeFirst });
      start([file("Acme.mp3", 3)]);
      fireEvent.click(importButton());
      const link = await screen.findByRole("link", { name: "Saved · open call" });
      expect(link.getAttribute("href")).toBe("/dashboard/remote-sales/calls/made1");
      expect(creates.length).toBe(1);
      cleanup();
    }
  });

  it("a timeout (408) with no sentence is as unknown as a gateway page: it looks for the call instead of calling it refused", async () => {
    const { creates, urls } = stub({ firstCreate: "timeout408", list: madeFirst });
    start([file("Acme.mp3", 3)]);
    fireEvent.click(importButton());
    const link = await screen.findByRole("link", { name: "Saved · open call" });
    expect(link.getAttribute("href")).toBe("/dashboard/remote-sales/calls/made1");
    expect(urls).toContain("GET /api/coach/sales-session");
    expect(creates.length).toBe(1);
  });

  it("when the call is not found, says it may exist, does not send it again on Import, and sends it only on Import it anyway", async () => {
    const { creates } = stub({ firstCreate: "throw", list: () => [] });
    start([file("Acme.mp3", 3), file("Beta.mp3", 2)]);
    fireEvent.click(importButton());
    await waitFor(() => expect(screen.getAllByRole("link", { name: "Saved · open call" }).length).toBe(1));
    expect(screen.getByRole("alert").textContent).toMatch(NO_ANSWER);
    expect(creates.map((c) => c.label)).toEqual(["Acme", "Beta"]);
    // Nothing left to import: the unsure row is not counted.
    expect((screen.getByRole("button", { name: "Import 0 recordings" }) as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "Import it anyway" }));
    fireEvent.click(importButton());
    await waitFor(() => expect(screen.getAllByRole("link", { name: "Saved · open call" }).length).toBe(2));
    expect(creates.map((c) => c.label)).toEqual(["Acme", "Beta", "Acme"]);
  });

  it("Import it anyway sends only the row it was pressed on, not every unsure row", async () => {
    const { creates } = stub({ firstCreate: "throw", allLost: true, list: () => [] });
    start([file("Acme.mp3", 3), file("Beta.mp3", 2)]);
    fireEvent.click(importButton());
    await waitFor(() => expect(screen.getAllByRole("button", { name: "Import it anyway" }).length).toBe(2));
    expect(creates.map((c) => c.label)).toEqual(["Acme", "Beta"]);
    fireEvent.click(screen.getAllByRole("button", { name: "Import it anyway" })[1]!);
    fireEvent.click(importButton());
    await waitFor(() => expect(screen.getAllByRole("button", { name: "Import it anyway" }).length).toBe(2));
    expect(creates.map((c) => c.label)).toEqual(["Acme", "Beta", "Beta"]);
  });

  it("a refusal with a sentence says it and stays retryable, without looking for a call", async () => {
    for (const firstCreate of ["refused", "sentence500", "bare4xx"] as const) {
      const { urls } = stub({ firstCreate, list: madeFirst });
      start([file("Acme.mp3", 3)]);
      fireEvent.click(importButton());
      const alert = await screen.findByRole("alert");
      expect(alert.textContent).not.toMatch(NO_ANSWER);
      expect(alert.textContent).toMatch(
        firstCreate === "refused" ? /Not authenticated\./ : firstCreate === "sentence500" ? /Couldn't start the session\./ : /Couldn't create the call\./
      );
      expect(urls).not.toContain("GET /api/coach/sales-session");
      expect(screen.queryByRole("button", { name: "Import it anyway" })).toBeNull();
      expect(importButton().disabled).toBe(false);
      cleanup();
    }
  });

  it("does not take a finished call, a call with another title or date, or one another row already has", async () => {
    const { creates } = stub({
      firstCreate: "throw",
      list: (made) => [
        { id: "old-import", clientLabel: made[0]!.label, status: "ended", startedAt: made[0]!.startedAt! },
        { id: "other-title", clientLabel: "Someone else", status: "active", startedAt: made[0]!.startedAt! },
        { id: "other-date", clientLabel: made[0]!.label, status: "active", startedAt: new Date(Date.parse(made[0]!.startedAt!) - 60_000).toISOString() },
      ],
    });
    start([file("Acme.mp3", 3)]);
    fireEvent.click(importButton());
    expect((await screen.findByRole("alert")).textContent).toMatch(NO_ANSWER);
    expect(creates.length).toBe(1);
  });

  it("never matches a lost answer to a call another row made", async () => {
    // Two files with the same title and date: the second create is lost, and the only open match is the first row's call.
    const sameDay = Date.now() - 3 * 24 * 60 * 60 * 1000;
    const a = new File(["x".repeat(2048)], "Acme.mp3", { type: "audio/mpeg", lastModified: sameDay });
    const b = new File(["y".repeat(2048)], "Acme.mp3", { type: "audio/mpeg", lastModified: sameDay });
    let n = 0;
    const creates: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (u: string, init?: RequestInit) => {
        const method = init?.method ?? "GET";
        const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null;
        if (u === "/api/coach/sales-session" && method === "POST") {
          n += 1;
          creates.push(String(body?.startedAt));
          if (n === 2) throw new TypeError("Failed to fetch");
          return new Response(JSON.stringify({ session: { id: "first" } }));
        }
        if (u === "/api/coach/sales-session") {
          return new Response(JSON.stringify({ sessions: [{ id: "first", clientLabel: "Acme", status: "active", startedAt: creates[0] }] }));
        }
        if (u.endsWith("/upload-recording/sign")) return new Response(JSON.stringify({ bucket: "b", storagePath: "p", token: "t" }));
        return new Response(JSON.stringify({ ok: true }));
      })
    );
    start([a, b]);
    fireEvent.click(importButton());
    expect((await screen.findByRole("alert")).textContent).toMatch(NO_ANSWER);
    expect(screen.getAllByRole("link", { name: "Saved · open call" }).length).toBe(1);
  });

  it("an unreadable list is treated as not knowing: no second call unasked", async () => {
    const { creates } = stub({ firstCreate: "throw", list: () => "fail" });
    start([file("Acme.mp3", 3)]);
    fireEvent.click(importButton());
    expect((await screen.findByRole("alert")).textContent).toMatch(NO_ANSWER);
    expect(screen.getByRole("button", { name: "Import it anyway" })).toBeTruthy();
    expect(creates.length).toBe(1);
  });

  it("a call with no date of its own is matched by the server clock, recently", async () => {
    // Older than 90 days: dated today, so the create carries no startedAt.
    const { creates } = stub({
      firstCreate: "throw",
      list: (made) => [{ id: "made1", clientLabel: made[0]!.label, status: "active", startedAt: new Date(Date.now() - 30_000).toISOString() }],
    });
    start([file("Old.mp3", 200)]);
    fireEvent.click(importButton());
    const link = await screen.findByRole("link", { name: "Saved · open call" });
    expect(link.getAttribute("href")).toBe("/dashboard/remote-sales/calls/made1");
    expect(creates[0]!.startedAt).toBeNull();
  });

  it("a call with no date is not matched to one started long ago", async () => {
    stub({
      firstCreate: "throw",
      list: (made) => [{ id: "stale", clientLabel: made[0]!.label, status: "active", startedAt: new Date(Date.now() - 60 * 60_000).toISOString() }],
    });
    start([file("Old.mp3", 200)]);
    fireEvent.click(importButton());
    expect((await screen.findByRole("alert")).textContent).toMatch(NO_ANSWER);
  });
});
