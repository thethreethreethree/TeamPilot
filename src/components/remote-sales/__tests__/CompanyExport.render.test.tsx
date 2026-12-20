// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";

/** Protection → Export the company's calls (C-SEC-26): reads every page, builds one ZIP, stops on a failed page. */
const zipFiles = vi.hoisted(() => [] as string[]);
vi.mock("jszip", () => {
  class Zip {
    file(name: string) {
      zipFiles.push(name);
      return this;
    }
    folder(name: string) {
      return { file: (n: string) => zipFiles.push(`${name}/${n}`) };
    }
    async generateAsync() {
      return new Blob(["zip"]);
    }
  }
  return { default: Zip };
});
import { CompanyExport } from "../CompanyExport";

const call = (id: string, transcript: string | null) => ({
  id: `${id}0000000-1111-4222-8333-444455556666`,
  startedAt: "2026-12-18T10:00:00Z",
  endedAt: null,
  channel: "phone",
  rep: "Dana",
  clientLabel: "Acme",
  outcome: null,
  dealId: null,
  transcript,
  recording: { none: "no recording" },
});
let pages: Array<{ ok: boolean; body: unknown; status?: number; retryAfter?: string }>;
const urls: string[] = [];
let failRecords = false;

beforeEach(() => {
  zipFiles.length = 0;
  urls.length = 0;
  failRecords = false;
  pages = [
    { ok: true, body: { calls: [call("a", "Acme — 2026-12-18\n\nRep: hi\n")], next: "2026-12-18T10:00:00Z|a0000000-1111-4222-8333-444455556666", skippedHidden: 1 } },
    { ok: true, body: { calls: [call("b", null)], next: null, skippedHidden: 0 } },
  ];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (u: string) => {
      urls.push(u);
      if (u.includes("/export/records")) {
        if (failRecords && u.includes("kind=contacts")) return { ok: false, status: 500, headers: new Headers(), json: async () => ({ error: "Couldn't read the contacts." }) } as Response;
        const rows = u.includes("kind=deals") && !u.includes("after=") ? [{ id: "d1" }] : [];
        const next = u.includes("kind=deals") && !u.includes("after=") ? "d1" : null;
        return { ok: true, status: 200, headers: new Headers(), json: async () => ({ rows, next }) } as Response;
      }
      const p = pages.shift()!;
      return { ok: p.ok, status: p.status ?? (p.ok ? 200 : 500), headers: new Headers(p.retryAfter ? { "Retry-After": p.retryAfter } : {}), json: async () => p.body } as Response;
    }),
  );
  URL.createObjectURL = vi.fn(() => "blob:x");
  URL.revokeObjectURL = vi.fn();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("CompanyExport", () => {
  it("is folded by default", () => {
    render(<CompanyExport />);
    expect(screen.queryByRole("button", { name: "Export calls and records" })).toBeNull();
  });

  it("reads every page with the cursor, then downloads one ZIP and says what was left out", async () => {
    render(<CompanyExport />);
    fireEvent.click(screen.getByRole("button", { name: /Export the company's calls/ }));
    fireEvent.click(screen.getByRole("button", { name: "Export calls and records" }));
    await waitFor(() => expect(screen.getByRole("status").textContent).toContain("Downloaded 2 calls,"));
    expect(screen.getByRole("status").textContent).toContain("1 call is hidden from you and left out.");
    expect(urls.filter((u) => u.includes("/export/calls"))).toEqual(["/api/coach/remote/export/calls", `/api/coach/remote/export/calls?cursor=${encodeURIComponent("2026-12-18T10:00:00Z|a0000000-1111-4222-8333-444455556666")}`]);
    expect(zipFiles).toEqual(["README.txt", "calls.csv", "recordings.csv", "deals.csv", "accounts.csv", "contacts.csv", "deal_contacts.csv", "transcripts/2026-12-18-Acme-a0000000.txt"]);
  });

  it("reads every page of each record kind after the calls", async () => {
    render(<CompanyExport />);
    fireEvent.click(screen.getByRole("button", { name: /Export the company's calls/ }));
    fireEvent.click(screen.getByRole("button", { name: "Export calls and records" }));
    await waitFor(() => expect(screen.getByRole("status").textContent).toContain("Downloaded 2 calls, 1 deal, 0 accounts and 0 contacts."));
    expect(urls.filter((u) => u.includes("/export/records"))).toEqual([
      "/api/coach/remote/export/records?kind=deals",
      "/api/coach/remote/export/records?kind=deals&after=d1",
      "/api/coach/remote/export/records?kind=accounts",
      "/api/coach/remote/export/records?kind=contacts",
      "/api/coach/remote/export/records?kind=deal_contacts",
    ]);
  });

  it("a failed records page downloads nothing", async () => {
    failRecords = true;
    render(<CompanyExport />);
    fireEvent.click(screen.getByRole("button", { name: /Export the company's calls/ }));
    fireEvent.click(screen.getByRole("button", { name: "Export calls and records" }));
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe("Couldn't read the contacts. Nothing was downloaded."));
    expect(zipFiles).toEqual([]);
  });

  it("waits out a rate limit and asks for the same page again instead of failing", async () => {
    pages.splice(1, 0, { ok: false, status: 429, retryAfter: "1", body: { error: "Too many requests." } });
    render(<CompanyExport />);
    fireEvent.click(screen.getByRole("button", { name: /Export the company's calls/ }));
    fireEvent.click(screen.getByRole("button", { name: "Export calls and records" }));
    await waitFor(() => expect(screen.getByRole("status").textContent).toContain("Downloaded 2 calls,"), { timeout: 4000 });
    expect(urls[1]).toBe(urls[2]);
    expect(urls.filter((u) => u.includes("/export/calls"))).toHaveLength(3);
  });

  it("a failed page stops the export and downloads nothing", async () => {
    pages = [{ ok: false, body: { error: "Only a company admin can export the company's calls." } }];
    render(<CompanyExport />);
    fireEvent.click(screen.getByRole("button", { name: /Export the company's calls/ }));
    fireEvent.click(screen.getByRole("button", { name: "Export calls and records" }));
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe("Only a company admin can export the company's calls. Nothing was downloaded."));
    expect(zipFiles).toEqual([]);
    expect(URL.createObjectURL).not.toHaveBeenCalled();
  });
});
