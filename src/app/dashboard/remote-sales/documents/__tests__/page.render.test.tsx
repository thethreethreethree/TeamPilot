// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/** Documents (Phase 22b, F13.11): list, open, read an earlier version, revise; an empty list says how to make one. */
vi.mock("@/components/layout/TopBar", () => ({ default: ({ title }: { title: string }) => <h1>{title}</h1> }));
import DocumentsPage from "../page";

const json = (body: unknown, status = 200) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) });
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
