// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act, waitFor, within } from "@testing-library/react";

/**
 * A trial balance whose staging got no answer: Stage waits until it changes, and lines typed while it staged are kept
 * when it answers (sweep 2026-12-25).
 */
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/finance/FinanceNav", () => ({ default: () => null }));
const toastApi = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => toastApi }));

import OpeningBalancesPage from "../page";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const accounts = [
  { id: "a1", code: "1000", name: "Cash", type: "asset", is_active: true },
  { id: "a3", code: "3100", name: "Equity", type: "equity", is_active: true },
];
const TB = "1000, 100, 0\n3100, 0, 100";

type Post = "ok" | "drop" | "drop-landed";
function stub(post: Post, opts: { failReadsAfterPost?: boolean } = {}) {
  const st = { posts: 0, release: () => {}, batches: [] as Array<Record<string, unknown>> };
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      st.posts += 1;
      const b = JSON.parse(String(init.body)) as { asOf: string; source?: string; lines: unknown[] };
      await new Promise<void>((r) => { st.release = r; });
      if (post !== "drop") {
        st.batches.push({ id: `b${st.posts}`, as_of: b.asOf, source: b.source ?? null, status: "staged", posted_at: null, summary: { line_count: b.lines.length, total_debits: 100, total_credits: 100, imbalance: 0 } });
      }
      if (post === "ok") return json({ ok: true, batchId: "x" });
      throw new TypeError("Failed to fetch");
    }
    if (opts.failReadsAfterPost && st.posts > 0) throw new TypeError("Failed to fetch");
    if (url.includes("/opening-balances")) return json({ batches: st.batches, imbalance: null });
    if (url.includes("/accounts")) return json({ accounts });
    if (url.includes("/periods")) return json({ periods: [] });
    return json({});
  }));
  render(<OpeningBalancesPage />);
  return st;
}
const box = () => screen.getByLabelText(/Opening balances, one account per line/) as HTMLTextAreaElement;
const stageBtn = () => screen.getByRole("button", { name: /Stage for review/ }) as HTMLButtonElement;
async function fill() {
  await waitFor(() => expect(screen.queryByLabelText(/Opening balances, one account per line/)).toBeTruthy());
  // The parser needs the accounts; wait until the preview reads both lines.
  fireEvent.change(box(), { target: { value: TB } });
  await waitFor(() => expect(stageBtn().disabled).toBe(false));
}

describe("Opening balances stage", () => {
  it("lines typed while it staged are kept when it answers", async () => {
    const st = stub("ok");
    await fill();
    fireEvent.click(stageBtn());
    fireEvent.change(box(), { target: { value: `${TB}\n1000, 5, 0` } });
    await act(async () => { st.release(); });
    await waitFor(() => expect(toastApi.success).toHaveBeenCalled());
    expect(box().value).toBe(`${TB}\n1000, 5, 0`);
  });

  // Supervisor round 39, broken 2: a record the list read again does not show could only be sent again by changing a box.
  it("no answer and not in the list: Stage again anyway sends the same values once; editing brings back Stage for review", async () => {
    const opts = { failReadsAfterPost: false };
    const st = stub("drop", opts);
    await fill();
    fireEvent.click(stageBtn());
    await act(async () => { st.release(); });
    expect((await screen.findByRole("status")).textContent).toBe(
      "The server did not answer, and this trial balance is not in the batches read just now, so it was probably not staged: pressing Stage again anyway sends it once more.",
    );
    const again = () => screen.getByRole("button", { name: "Stage again anyway" }) as HTMLButtonElement;
    expect(again().disabled).toBe(false);
    expect(box().value).toBe(TB);
    fireEvent.change(box(), { target: { value: `${TB}\n` } });
    expect(screen.getByRole("button", { name: "Stage for review" })).toBeTruthy();
    fireEvent.change(box(), { target: { value: TB } });
    const posts = () => vi.mocked(fetch).mock.calls.filter(([, i]) => (i as RequestInit | undefined)?.method === "POST");
    const pressed = again();
    fireEvent.click(pressed);
    fireEvent.click(pressed);
    await waitFor(() => expect(st.posts).toBe(2));
    expect(posts()[1]![1]?.body).toBe(posts()[0]![1]?.body);
    await act(async () => { st.release(); });
    expect(st.posts).toBe(2);
  });

  it("no answer and the list could not be read: Stage for review waits, never says read again, and Try again settles it", async () => {
    const opts = { failReadsAfterPost: false };
    const st = stub("drop", opts);
    await fill();
    fireEvent.click(stageBtn());
    opts.failReadsAfterPost = true;
    await act(async () => { st.release(); });
    const line = await screen.findByText("The server did not answer, so this trial balance may have been staged, and the batches could not be read again. Check in a moment: staging it again would stage it twice if the first one went.");
    expect(line.closest("[role]")?.getAttribute("role")).toBe("alert");
    expect(screen.queryByText(/read just now/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Stage again anyway" })).toBeNull();
    expect(stageBtn().disabled).toBe(true);
    opts.failReadsAfterPost = false;
    await act(async () => { fireEvent.click(within(line.closest("[role]") as HTMLElement).getByRole("button", { name: "Try again" })); });
    expect(await screen.findByRole("button", { name: "Stage again anyway" })).toBeTruthy();
    expect(st.posts).toBe(1);
  });


  it("no answer but the batch is below: the box clears", async () => {
    const st = stub("drop-landed");
    await fill();
    fireEvent.click(stageBtn());
    await act(async () => { st.release(); });
    await waitFor(() => expect(box().value).toBe(""));
    expect(screen.queryByRole("status")).toBeNull();
  });
});
