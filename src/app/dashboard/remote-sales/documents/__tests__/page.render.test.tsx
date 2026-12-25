// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";

/** Documents (Phase 22b, F13.11): list, open, read an earlier version, revise; an empty list says how to make one. */
vi.mock("@/components/layout/TopBar", () => ({ default: ({ title }: { title: string }) => <h1>{title}</h1> }));
import DocumentsPage from "../page";

const json = (body: unknown, status = 200) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body), text: () => Promise.resolve(JSON.stringify(body)) });
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const DOC = {
  id: "d1",
  title: "Pricing objections",
  sessionIds: ["s1", "s2"],
  createdAt: "2026-12-01T10:00:00Z",
  versions: [
    { version: 1, content: "Long answer about the setup fee.", citations: [], instruction: null, createdAt: "2026-12-01T10:00:00Z" },
    { version: 2, content: "Short: setup fee.", citations: [], instruction: "shorter", createdAt: "2026-12-02T10:00:00Z" },
  ],
};

describe("Documents page", () => {
  it("no documents: says how to make one", async () => {
    vi.stubGlobal("fetch", vi.fn(() => json({ available: true, documents: [] })));
    render(<DocumentsPage />);
    expect(await screen.findByText(/No documents yet/)).toBeTruthy();
  });
  it("a failed load is said, never shown as 'no documents'", async () => {
    vi.stubGlobal("fetch", vi.fn(() => json({ available: false, error: "Couldn't load your documents — try again." }, 500)));
    render(<DocumentsPage />);
    expect((await screen.findByRole("alert")).textContent).toMatch(/Couldn't load/);
    expect(screen.queryByText(/No documents yet/)).toBeNull();
  });
  it("opens on the latest version; an earlier one is readable; Revise posts the instruction and reloads", async () => {
    const posts: Array<{ url: string; body: unknown }> = [];
    let docs = [DOC];
    vi.stubGlobal("fetch", vi.fn((url: string, init?: { method?: string; body?: string }) => {
      if (init?.method === "POST") {
        posts.push({ url, body: JSON.parse(init.body!) });
        docs = [{ ...DOC, versions: [...DOC.versions, { version: 3, content: "With pricing part.", citations: [], instruction: "add pricing", createdAt: "2026-12-05T10:00:00Z" }] }];
        return json({ version: { version: 3 } });
      }
      return json({ available: true, documents: docs });
    }));
    render(<DocumentsPage />);
    fireEvent.click(await screen.findByRole("button", { name: /Pricing objections/ }));
    expect(screen.getByText("Short: setup fee.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "v1" }));
    expect(screen.getByText("Long answer about the setup fee.")).toBeTruthy();
    fireEvent.change(screen.getByPlaceholderText(/Make it shorter/), { target: { value: "add pricing" } });
    fireEvent.click(screen.getByRole("button", { name: "Revise" }));
    await waitFor(() => expect(screen.getByText("With pricing part.")).toBeTruthy());
    expect(posts).toEqual([{ url: "/api/coach/remote/documents/d1/revise", body: { instruction: "add pricing" } }]);
  });
});

/**
 * 2026-12-24 sweep: a revision with no answer. "Couldn't reach the server." invited a second revision that made (and
 * paid for) another version. It now says a version may have been made, reads the document again (a version that was
 * made opens) and keeps the instruction.
 */
describe("Documents page: a revision with no answer", () => {
  const serve = (post: "drop" | { status: number; body: unknown }, madeOne: boolean) => {
    let reads = 0;
    let docs = [DOC];
    vi.stubGlobal("fetch", vi.fn((_url: string, init?: { method?: string }) => {
      if (init?.method === "POST") {
        if (madeOne) docs = [{ ...DOC, versions: [...DOC.versions, { version: 3, content: "With pricing part.", citations: [], instruction: "add pricing", createdAt: "2026-12-05T10:00:00Z" }] }];
        if (post === "drop") return Promise.reject(new TypeError("Failed to fetch"));
        return json(post.body, post.status);
      }
      reads += 1;
      return json({ available: true, documents: docs });
    }));
    return () => reads;
  };
  const ask = async () => {
    render(<DocumentsPage />);
    fireEvent.click(await screen.findByRole("button", { name: /Pricing objections/ }));
    fireEvent.change(screen.getByPlaceholderText(/Make it shorter/), { target: { value: "add pricing" } });
    fireEvent.click(screen.getByRole("button", { name: "Revise" }));
  };
  // Supervisor round 36: a version the read finds, asked with these words, was made: the box clears and says so.
  it("no answer and the read finds the new version: it opens, the box clears and says it was made", async () => {
    const reads = serve("drop", true);
    await ask();
    expect((await screen.findByText("The server did not answer, but the new version was made. It is open above.")).getAttribute("role")).toBe("status");
    await waitFor(() => expect(reads()).toBe(2));
    expect(await screen.findByText("With pricing part.")).toBeTruthy();
    expect((screen.getByPlaceholderText(/Make it shorter/) as HTMLInputElement).value).toBe("");
  });
  it("no answer and a re-read that fails: says the versions could not be read, and keeps the document on screen", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn((_url: string, init?: { method?: string }) => {
      if (init?.method === "POST") return Promise.reject(new TypeError("Failed to fetch"));
      reads += 1;
      if (reads > 1) return Promise.reject(new TypeError("Failed to fetch"));
      return json({ available: true, documents: [DOC] });
    }));
    await ask();
    expect((await screen.findByText(/^The server did not answer, so a new version may have been made, and the versions could not be read again\. Press Try again to read them; Revise waits until then, so it is not made twice\./)).closest("[role=alert]")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Revise" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByText(/were read again|Reload/)).toBeNull();
    expect(screen.getByText("Short: setup fee.")).toBeTruthy();
    expect((screen.getByPlaceholderText(/Make it shorter/) as HTMLInputElement).value).toBe("add pricing");
  });

  // Sweep 2026-12-25: the line said to reload the page, which threw away the instruction. Try again reads in place.
  const failThenRead = (afterRetry: "found" | "notFound" | "fail") => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn((_url: string, init?: { method?: string }) => {
      if (init?.method === "POST") return Promise.reject(new TypeError("Failed to fetch"));
      reads += 1;
      if (reads === 2 || (reads > 2 && afterRetry === "fail")) return Promise.reject(new TypeError("Failed to fetch"));
      const docs = reads > 2 && afterRetry === "found"
        ? [{ ...DOC, versions: [...DOC.versions, { version: 3, content: "With pricing part.", citations: [], instruction: "add pricing", createdAt: "2026-12-05T10:00:00Z" }] }]
        : [DOC];
      return json({ available: true, documents: docs });
    }));
    return () => reads;
  };
  const pressTryAgain = async () => {
    const line = (await screen.findByText(/the versions could not be read again/)).closest("[role=alert]") as HTMLElement;
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
  };
  it("Try again: a read that finds the new version opens it, clears the box, releases the hold and says so", async () => {
    failThenRead("found");
    await ask();
    await pressTryAgain();
    expect((await screen.findByText("The server did not answer, but the new version was made. It is open above.")).getAttribute("role")).toBe("status");
    expect(await screen.findByText("With pricing part.")).toBeTruthy();
    expect((screen.getByPlaceholderText(/Make it shorter/) as HTMLInputElement).value).toBe("");
    expect(screen.queryByText(/may have been made/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });
  it("Try again: a read that works without the version says so, and Revise again anyway asks with the same words", async () => {
    const reads = failThenRead("notFound");
    await ask();
    await pressTryAgain();
    expect((await screen.findByText("The server did not answer, and the document read again has no new version asked with these words, so it was probably not made. Press Revise again anyway to ask for it.")).getAttribute("role")).toBe("status");
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    const again = screen.getByRole("button", { name: "Revise again anyway" }) as HTMLButtonElement;
    expect(again.disabled).toBe(false);
    expect((screen.getByPlaceholderText(/Make it shorter/) as HTMLInputElement).value).toBe("add pricing");
    const posts = () => (fetch as unknown as { mock: { calls: Array<[string, { method?: string; body?: string } | undefined]> } }).mock.calls.filter(([, i]) => i?.method === "POST");
    expect(posts().length).toBe(1);
    fireEvent.click(again);
    await waitFor(() => expect(posts().length).toBe(2));
    expect(posts()[1]![1]!.body).toBe(posts()[0]![1]!.body);
    expect(reads()).toBeGreaterThanOrEqual(3);
  });
  it("Try again: a read that fails again keeps the line, its Try again and the hold", async () => {
    const reads = failThenRead("fail");
    await ask();
    await pressTryAgain();
    await waitFor(() => expect(reads()).toBe(3));
    await waitFor(() => expect(screen.getByText(/the versions could not be read again/).textContent).toContain("It still did not load."));
    expect(within(screen.getByText(/the versions could not be read again/).closest("[role=alert]") as HTMLElement).getByRole("button", { name: "Try again" })).toBeTruthy();
    expect((screen.getByPlaceholderText(/Make it shorter/) as HTMLInputElement).value).toBe("add pricing");
    expect((screen.getByRole("button", { name: "Revise" }) as HTMLButtonElement).disabled).toBe(true);
  });
  it("a gateway failure with no sentence reads the same way", async () => {
    const reads = serve({ status: 504, body: {} }, false);
    await ask();
    expect(await screen.findByText(/did not answer, and the document read again has no new version asked with these words/)).toBeTruthy();
    await waitFor(() => expect(reads()).toBe(2));
  });
  it("a refusal shows the route's sentence; signed out reads the shared sentence", async () => {
    serve({ status: 429, body: { error: "Too many revisions — wait a minute." } }, false);
    await ask();
    expect(await screen.findByText("Too many revisions — wait a minute.")).toBeTruthy();
    cleanup();
    serve({ status: 401, body: { error: "Not authenticated." } }, false);
    await ask();
    expect(await screen.findByText("Your sign-in has ended. Sign in again.")).toBeTruthy();
  });
});
