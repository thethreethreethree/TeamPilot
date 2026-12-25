// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";

/**
 * Review round 42 on Revise after a lost answer. D6: a new version asked with other words (another tab) is not this
 * revision. D4: once Try again reads the versions, one line says so, not two. D5: a Try again whose read fails again,
 * on the note or on the done line, says it still did not load.
 */
vi.mock("@/components/layout/TopBar", () => ({ default: ({ title }: { title: string }) => <h1>{title}</h1> }));
import DocumentsPage from "../page";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
type Version = { version: number; content: string; citations: never[]; instruction: string | null; createdAt: string };
const V1: Version = { version: 1, content: "Long answer about the setup fee.", citations: [], instruction: null, createdAt: "2026-12-01T10:00:00Z" };
const doc = (...more: Version[]) => ({ id: "d1", title: "Pricing objections", sessionIds: ["s1"], createdAt: "2026-12-01T10:00:00Z", versions: [V1, ...more] });
const OTHER: Version = { version: 2, content: "With a part on pricing.", citations: [], instruction: "add a part on pricing", createdAt: "2026-12-02T10:00:00Z" };
type Read = "fail" | ReturnType<typeof doc>[];
function serve(reads: Read[], post: () => Promise<Response> = () => Promise.reject(new TypeError("Failed to fetch"))) {
  let n = 0;
  vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: { method?: string }) => {
    if (init?.method === "POST") return post();
    const r = reads[Math.min(n++, reads.length - 1)]!;
    if (r === "fail") throw new TypeError("Failed to fetch");
    return new Response(JSON.stringify({ documents: r }));
  }));
  return () => n;
}
const box = () => screen.getByPlaceholderText(/Make it shorter/) as HTMLInputElement;
async function revise(words = "shorter") {
  render(<DocumentsPage />);
  fireEvent.click(await screen.findByRole("button", { name: /Pricing objections/ }));
  fireEvent.change(box(), { target: { value: words } });
  fireEvent.click(screen.getByRole("button", { name: "Revise" }));
}
const FAILED = /a new version may have been made, and the versions could not be read again\. Press Try again to read them/;
const READ = "The server did not answer, and the document read again has no new version asked with these words, so it was probably not made. Press Revise again anyway to ask for it.";
const alertOf = (el: HTMLElement) => el.closest("[role=alert]") as HTMLElement;
const MADE = "The server did not answer, but the new version was made. It is open above.";

describe("Documents: Revise after a lost answer (review round 42)", () => {
  it("D6: a new version asked with other words is not this revision; the box keeps its words and Revise asks again on purpose", async () => {
    serve([[doc()], "fail", [doc(OTHER)]]);
    await revise();
    fireEvent.click(within(alertOf(await screen.findByText(FAILED))).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(READ)).toBeTruthy();
    expect(screen.queryByText(MADE)).toBeNull();
    expect(box().value).toBe("shorter");
    expect((screen.getByRole("button", { name: "Revise again anyway" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("D6: the read right after the press finding a version asked with other words makes no claim either", async () => {
    serve([[doc()], [doc(OTHER)]]);
    await revise();
    expect(await screen.findByText(READ)).toBeTruthy();
    expect(screen.queryByText(MADE)).toBeNull();
  });

  it("D4: once Try again reads the versions, one line says so, not two", async () => {
    serve([[doc()], "fail", [doc()]]);
    await revise();
    fireEvent.click(within(alertOf(await screen.findByText(FAILED))).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(READ)).toBeTruthy();
    expect(screen.getAllByText(/probably not made|may have been made/).length).toBe(1);
  });

  it("D5: the note's Try again, failing again, says it still did not load", async () => {
    const reads = serve([[doc()], "fail"]);
    await revise();
    const line = await screen.findByText(FAILED);
    expect(line.textContent).not.toContain("It still did not load.");
    fireEvent.click(within(alertOf(line)).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(reads()).toBe(3));
    await waitFor(() => expect(screen.getByText(FAILED).textContent).toContain("It still did not load."));
    expect(within(alertOf(screen.getByText(FAILED))).getByRole("button", { name: "Try again" })).toBeTruthy();
  });

  it("D5: the done line's Try again, failing again, says it still did not load", async () => {
    const V2: Version = { version: 2, content: "Short.", citations: [], instruction: "shorter", createdAt: "2026-12-02T10:00:00Z" };
    serve([[doc()], "fail"], async () => new Response(JSON.stringify({ version: V2 })));
    await revise();
    const DONE = /^Revised\. The new version was made, but the documents could not be read again\. Press Try again to read it\./;
    const line = await screen.findByText(DONE);
    expect(line.textContent).not.toContain("It still did not load.");
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.getByText(DONE).textContent).toContain("It still did not load."));
  });
});
