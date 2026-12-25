// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act, waitFor, within } from "@testing-library/react";

/**
 * Supervisor round 36 on Revise: an instruction typed during the rewrite was wiped when it answered, a revision that
 * worked followed by a failed read said only "Couldn't reach the server.", and after a lost answer Revise stayed live,
 * so a second press wrote (and paid for) another version.
 */
vi.mock("@/components/layout/TopBar", () => ({ default: ({ title }: { title: string }) => <h1>{title}</h1> }));
import DocumentsPage from "../page";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

type Version = { version: number; content: string; citations: never[]; instruction: string | null; createdAt: string };
const DOC: { id: string; title: string; sessionIds: string[]; createdAt: string; versions: Version[] } = {
  id: "d1",
  title: "Pricing objections",
  sessionIds: ["s1"],
  createdAt: "2026-12-01T10:00:00Z",
  versions: [{ version: 1, content: "Long answer about the setup fee.", citations: [], instruction: null, createdAt: "2026-12-01T10:00:00Z" }],
};
const V2: Version = { version: 2, content: "Short: setup fee.", citations: [], instruction: "shorter", createdAt: "2026-12-02T10:00:00Z" };
const box = () => screen.getByPlaceholderText(/Make it shorter/) as HTMLInputElement;
const reviseBtn = () => screen.getByRole("button", { name: /Revise|Revising/ }) as HTMLButtonElement;
async function openDoc() {
  render(<DocumentsPage />);
  fireEvent.click(await screen.findByRole("button", { name: /Pricing objections/ }));
}

describe("Documents: Revise (round 36)", () => {
  it("an instruction typed during the rewrite stays when it answers", async () => {
    let release: () => void = () => {};
    let docs = [DOC];
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: { method?: string }) => {
      if (init?.method === "POST") {
        await new Promise<void>((r) => { release = r; });
        docs = [{ ...DOC, versions: [...DOC.versions, V2] }];
        return new Response(JSON.stringify({ version: V2 }));
      }
      return new Response(JSON.stringify({ documents: docs }));
    }));
    await openDoc();
    fireEvent.change(box(), { target: { value: "shorter" } });
    fireEvent.click(reviseBtn());
    fireEvent.change(box(), { target: { value: "add a part on pricing" } });
    await act(async () => { release(); });
    expect(await screen.findByText("Short: setup fee.")).toBeTruthy();
    expect(box().value).toBe("add a part on pricing");
  });

  it("a revision that worked, then a read that failed, says the version was made and keeps the document", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: { method?: string }) => {
      if (init?.method === "POST") return new Response(JSON.stringify({ version: V2 }));
      reads += 1;
      if (reads > 1) throw new TypeError("Failed to fetch");
      return new Response(JSON.stringify({ documents: [DOC] }));
    }));
    await openDoc();
    fireEvent.change(box(), { target: { value: "shorter" } });
    fireEvent.click(reviseBtn());
    expect((await screen.findByText(/^Revised\. The new version was made, but the documents could not be read again\. Press Try again to read it\./)).getAttribute("role")).toBe("status");
    expect(screen.queryByText("Couldn't reach the server.")).toBeNull();
    expect(screen.getByText("Long answer about the setup fee.")).toBeTruthy();
  });

  // Sweep 2026-12-25: the line said to reload, which threw away a newly typed instruction. Try again reads in place.
  it("Try again after the failed read: a read that works opens the new version and settles the line", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: { method?: string }) => {
      if (init?.method === "POST") return new Response(JSON.stringify({ version: V2 }));
      reads += 1;
      if (reads === 2) throw new TypeError("Failed to fetch");
      return new Response(JSON.stringify({ documents: reads === 1 ? [DOC] : [{ ...DOC, versions: [...DOC.versions, V2] }] }));
    }));
    await openDoc();
    fireEvent.change(box(), { target: { value: "shorter" } });
    fireEvent.click(reviseBtn());
    const line = await screen.findByText(/documents could not be read again/);
    fireEvent.change(box(), { target: { value: "next idea" } });
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    expect((await screen.findByText("Revised. The new version is open above.")).getAttribute("role")).toBe("status");
    // The new version opens a render after the line (check 1286 failed here at a load of 71).
    expect(await screen.findByText("Short: setup fee.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    expect(box().value).toBe("next idea");
  });

  it("Try again after the failed read: a read that fails again keeps the line and its Try again", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: { method?: string }) => {
      if (init?.method === "POST") return new Response(JSON.stringify({ version: V2 }));
      reads += 1;
      if (reads > 1) throw new TypeError("Failed to fetch");
      return new Response(JSON.stringify({ documents: [DOC] }));
    }));
    await openDoc();
    fireEvent.change(box(), { target: { value: "shorter" } });
    fireEvent.click(reviseBtn());
    const line = await screen.findByText(/documents could not be read again/);
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(reads).toBe(3));
    await waitFor(() => expect(within(screen.getByText(/documents could not be read again/)).getByRole("button", { name: "Try again" })).toBeTruthy());
  });

  it("no answer and no new version in the read: says so, and Revise turns into a deliberate again-anyway (sweep 2026-12-25)", async () => {
    let posts = 0;
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: { method?: string }) => {
      if (init?.method === "POST") { posts += 1; throw new TypeError("Failed to fetch"); }
      return new Response(JSON.stringify({ documents: [DOC] }));
    }));
    await openDoc();
    fireEvent.change(box(), { target: { value: "shorter" } });
    fireEvent.click(reviseBtn());
    expect(await screen.findByText(/so it was probably not made\. Press Revise again anyway to ask for it\./)).toBeTruthy();
    expect(reviseBtn().textContent).toBe("Revise again anyway");
    fireEvent.submit(reviseBtn().closest("form")!);
    await waitFor(() => expect(posts).toBe(2));
    fireEvent.change(box(), { target: { value: "shorter, please" } });
    expect(reviseBtn().textContent).toBe("Revise");
    expect(screen.queryByText(/probably not made/)).toBeNull();
  });
});
