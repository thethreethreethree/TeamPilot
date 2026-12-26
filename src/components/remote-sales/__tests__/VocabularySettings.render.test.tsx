// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

import { VocabularySettings } from "../VocabularySettings";

/**
 * Protection → Transcription vocabulary (0306). Pinned 2026-11-23: empty is "off"; a rep reads the list and can't edit;
 * an admin edits and saves the list; clearing it is a "Turn off"; a failed load says so (never "off").
 */
const fetchMock = vi.fn();
const serve = (vocab: unknown, put: unknown = { terms: ["AT&T Fiber", "Spectrum"] }) =>
  fetchMock.mockImplementation(async (_u: string, init?: { method?: string }) =>
    init?.method === "PUT" ? { ok: true, json: async () => put } : vocab === "FAIL" ? { ok: false, json: async () => ({}) } : { ok: true, json: async () => vocab },
  );

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(cleanup);

describe("transcription vocabulary", () => {
  it("an empty list is 'off'", async () => {
    serve({ terms: [], canManage: true, max: 100 });
    render(<VocabularySettings />);
    expect(await screen.findByText(/now: off/i)).toBeTruthy();
  });

  it("a rep reads the list and cannot edit it", async () => {
    serve({ terms: ["AT&T Fiber", "Spectrum"], canManage: false, max: 100 });
    render(<VocabularySettings />);
    expect(await screen.findByText("AT&T Fiber · Spectrum")).toBeTruthy();
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("an admin saves one term per line", async () => {
    serve({ terms: [], canManage: true, max: 100 });
    render(<VocabularySettings />);
    fireEvent.change(await screen.findByRole("textbox"), { target: { value: "AT&T Fiber\n  Spectrum \n\n" } });
    fireEvent.click(screen.getByRole("button", { name: /save/i }));
    await waitFor(() => expect(fetchMock.mock.calls.some(([, i]) => i?.method === "PUT")).toBe(true));
    const put = fetchMock.mock.calls.find(([, i]) => i?.method === "PUT")!;
    expect(JSON.parse(String(put[1].body))).toEqual({ terms: ["AT&T Fiber", "Spectrum"], corrections: [] });
  });

  it("clearing the list offers 'Turn off'", async () => {
    serve({ terms: ["Spectrum"], canManage: true, max: 100 });
    render(<VocabularySettings />);
    fireEvent.change(await screen.findByRole("textbox"), { target: { value: "" } });
    expect(screen.getByRole("button", { name: /turn off/i })).toBeTruthy();
  });

  it("a failed load says so — never 'off'", async () => {
    serve("FAIL");
    render(<VocabularySettings />);
    expect(await screen.findByText(/couldn.t load the vocabulary/i)).toBeTruthy();
    expect(screen.queryByText(/now: off/i)).toBeNull();
  });

  it("0354: \"Term = heard, heard\" saves the term and what it's heard as; existing ones load the same way", async () => {
    serve({ terms: ["Spectrum"], corrections: [{ term: "Spectrum", heard: ["spec trum"] }], canManage: true, max: 100 }, { terms: ["Spectrum", "AT&T Fiber"] });
    render(<VocabularySettings />);
    const box = (await screen.findByRole("textbox")) as HTMLTextAreaElement;
    expect(box.value).toBe("Spectrum = spec trum");
    fireEvent.change(box, { target: { value: "Spectrum = spec trum, spektrum\nAT&T Fiber" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(fetchMock.mock.calls.some((c) => c[1]?.method === "PUT")).toBe(true));
    const put = fetchMock.mock.calls.find((c) => c[1]?.method === "PUT")!;
    expect(JSON.parse(String(put[1].body))).toEqual({ terms: ["Spectrum", "AT&T Fiber"], corrections: [{ term: "Spectrum", heard: ["spec trum", "spektrum"] }] });
    expect(await screen.findByText(/and 2 mis-hearings to fix/)).toBeTruthy();
  });

  it("a mis-hearing claimed by two terms is shown before saving, and Save stays off", async () => {
    serve({ terms: [], canManage: true, max: 100 });
    render(<VocabularySettings />);
    const box = (await screen.findByRole("textbox")) as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: "Spectrum = spec\nSpecter = spec" } });
    expect(screen.getByRole("alert").textContent).toMatch(/listed for both/);
    expect((screen.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(true);
  });
});


describe("transcription vocabulary — past calls (F8.9, founder picker 2026-11-26)", () => {
  it("an admin checks first (the count and the AI cost), confirms, then fixes", async () => {
    const posts: Array<{ apply?: boolean }> = [];
    fetchMock.mockImplementation(async (u: string, init?: { method?: string; body?: string }) => {
      if (u.endsWith("/reapply")) {
        const b = JSON.parse(init?.body ?? "{}");
        posts.push(b);
        return { ok: true, json: async () => (b.apply ? { fixed: 3, skipped: 0, remaining: 0 } : { calls: 3, lines: 5, scanned: 40, capped: false, batch: 3 }) };
      }
      return { ok: true, json: async () => ({ terms: ["Spectrum"], corrections: [{ term: "Spectrum", heard: ["spec trum"] }], canManage: true, max: 100 }) };
    });
    render(<VocabularySettings />);
    fireEvent.click(await screen.findByRole("button", { name: "Check past calls" }));
    expect(await screen.findByText(/3 calls \(5 lines\) would change.*one AI pass per call/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Fix 3 calls" }));
    // The product's own dialog names the cost before anything runs.
    expect(screen.getByRole("dialog").textContent).toMatch(/Fix 3 calls now\?.*3 AI passes/);
    fireEvent.click(screen.getByRole("button", { name: "Fix now" }));
    await screen.findByText(/Fixed 3 calls; their notes are being redone now/);
    expect(posts).toEqual([{ apply: false }, { apply: true }]);
  });
});

describe("transcription vocabulary — no answer (sweep 2026-12-26)", () => {
  const LIST = { terms: ["Spectrum"], corrections: [{ term: "Spectrum", heard: ["spec trum"] }], canManage: true, max: 100 };
  it("a save with no answer says it may have been saved, saving again is safe, and the list typed stays", async () => {
    fetchMock.mockImplementation(async (_u: string, init?: { method?: string }) => {
      if (init?.method === "PUT") throw new TypeError("Failed to fetch");
      return { ok: true, json: async () => LIST };
    });
    render(<VocabularySettings />);
    const box = (await screen.findByRole("textbox")) as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: "Spectrum = spec trum\nAT&T Fiber" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("The server did not answer, so the vocabulary may or may not have been saved. Saving it again is safe.")).toBeTruthy();
    expect(screen.getByText(/may or may not have been saved/).getAttribute("role")).toBe("status");
    expect(box.value).toBe("Spectrum = spec trum\nAT&T Fiber");
  });
  it("a gateway page with no sentence on save says the same", async () => {
    fetchMock.mockImplementation(async (_u: string, init?: { method?: string }) =>
      init?.method === "PUT" ? { ok: false, status: 502, json: async () => { throw new SyntaxError("html"); } } : { ok: true, json: async () => LIST });
    render(<VocabularySettings />);
    fireEvent.change(await screen.findByRole("textbox"), { target: { value: "Spectrum\nAT&T Fiber" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText(/^The server did not answer, so the vocabulary may or may not have been saved/)).toBeTruthy();
  });
  it("a check with no answer says the count did not come back", async () => {
    fetchMock.mockImplementation(async (u: string) => {
      if (u.endsWith("/reapply")) throw new TypeError("Failed to fetch");
      return { ok: true, json: async () => LIST };
    });
    render(<VocabularySettings />);
    fireEvent.click(await screen.findByRole("button", { name: "Check past calls" }));
    expect(await screen.findByText("The server did not answer, so the count did not come back. Checking again is safe.")).toBeTruthy();
  });
  it("a fix with no answer drops the count, says calls may have been fixed, and Check past calls comes back", async () => {
    fetchMock.mockImplementation(async (u: string, init?: { body?: string }) => {
      if (u.endsWith("/reapply")) {
        if (JSON.parse(init?.body ?? "{}").apply) return { ok: false, status: 504, json: async () => ({}) };
        return { ok: true, json: async () => ({ calls: 3, lines: 5, scanned: 40, capped: false, batch: 3 }) };
      }
      return { ok: true, json: async () => LIST };
    });
    render(<VocabularySettings />);
    fireEvent.click(await screen.findByRole("button", { name: "Check past calls" }));
    fireEvent.click(await screen.findByRole("button", { name: "Fix 3 calls" }));
    fireEvent.click(screen.getByRole("button", { name: "Fix now" }));
    expect(await screen.findByText(/^The server did not answer, so past calls may or may not have been fixed\. Checking past calls again is safe/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Fix 3 calls" })).toBeNull();
    expect(screen.getByRole("button", { name: "Check past calls" })).toBeTruthy();
  });
  it("a fix whose request never answered also drops the count, so Fix 3 calls cannot be pressed on an old count", async () => {
    fetchMock.mockImplementation(async (u: string, init?: { body?: string }) => {
      if (u.endsWith("/reapply")) {
        if (JSON.parse(init?.body ?? "{}").apply) throw new TypeError("Failed to fetch");
        return { ok: true, json: async () => ({ calls: 3, lines: 5, scanned: 40, capped: false, batch: 3 }) };
      }
      return { ok: true, json: async () => LIST };
    });
    render(<VocabularySettings />);
    fireEvent.click(await screen.findByRole("button", { name: "Check past calls" }));
    fireEvent.click(await screen.findByRole("button", { name: "Fix 3 calls" }));
    fireEvent.click(screen.getByRole("button", { name: "Fix now" }));
    expect(await screen.findByText(/^The server did not answer, so past calls may or may not have been fixed/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Fix 3 calls" })).toBeNull();
  });
});
