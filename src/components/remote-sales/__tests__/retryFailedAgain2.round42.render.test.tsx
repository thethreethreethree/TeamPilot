// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within, act } from "@testing-library/react";

/**
 * Review round 42: a hand-rolled Try again whose read failed again left the same sentence, so nothing new was announced.
 * Each now says " It still did not load." And Plan my day's lost save: only a new plan in the words sent proves it
 * (TD1, TD4), and the form closes only while it still holds those words (TD2).
 */
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), useSearchParams: () => new URLSearchParams("") }));
vi.mock("next/link", () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => false, useCurrentUserRole: () => "Member", isCompanyAdminRole: () => false }));
vi.mock("@/components/sales-coach/StartSessionPanel", () => ({ StartSessionPanel: () => null }));
vi.mock("../RemoteMacroToggle", () => ({ RemoteMacroToggle: () => null }));
import { LibraryComments } from "../LibraryComments";
import { RemotePipeline } from "../RemotePipeline";
import { RemoteToday } from "../RemoteToday";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const STILL = "It still did not load.";

describe("LibraryComments: a held comment's Try again", () => {
  it("D5: failing again says it still did not load", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
      if (init?.method === "POST") throw new TypeError("Failed to fetch");
      reads += 1;
      if (reads > 1) throw new TypeError("Failed to fetch");
      return new Response(JSON.stringify({ comments: [] }));
    }));
    render(<LibraryComments itemId="i1" />);
    fireEvent.click(screen.getByRole("button", { name: "Comments" }));
    await screen.findByText(/No comments yet/);
    fireEvent.change(screen.getByLabelText("Add a comment"), { target: { value: "Nice close" } });
    fireEvent.click(screen.getByRole("button", { name: "Post" }));
    const FAILED = /the comments could not be read again\. Press Try again to read them/;
    const line = await screen.findByText(FAILED);
    expect(line.textContent).not.toContain(STILL);
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(reads).toBe(3));
    await waitFor(() => expect(screen.getByText(FAILED).textContent).toContain(STILL));
    expect(within(screen.getByText(FAILED)).getByRole("button", { name: "Try again" })).toBeTruthy();
  });
});

describe("RemotePipeline: a held prospect's Try again", () => {
  const list = () => new Response(JSON.stringify({ prospects: [], totals: { open: { count: 0, amount: 0 }, won: { count: 0, amount: 0 }, lost: { count: 0, amount: 0 } }, viewerId: "r" }));
  it("D5: failing again says it still did not load", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: { method?: string }) => {
      if (url === "/api/coach/remote/prospects" && init?.method === "POST") throw new TypeError("Failed to fetch");
      if (url.startsWith("/api/coach/remote/prospects")) {
        reads += 1;
        if (reads > 1) throw new TypeError("Failed to fetch");
        return list();
      }
      return new Response(JSON.stringify({}));
    }));
    render(<RemotePipeline />);
    fireEvent.click(await screen.findByRole("button", { name: /New prospect/ }));
    fireEvent.change(screen.getByLabelText("Prospect name"), { target: { value: "Acme" } });
    fireEvent.click(screen.getByRole("button", { name: "Add to pipeline" }));
    const FAILED = /the prospect may have been added, and the list could not be read again\. Press Try again to read it/;
    const line = (await screen.findByText(FAILED)).closest("[role=alert]") as HTMLElement;
    expect(line.textContent).not.toContain(STILL);
    const before = reads;
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(reads).toBe(before + 1));
    await waitFor(() => expect(screen.getByText(FAILED).textContent).toContain(STILL));
    expect(within(screen.getByText(FAILED).closest("[role=alert]") as HTMLElement).getByRole("button", { name: "Try again" })).toBeTruthy();
  });
});

describe("RemoteToday: Plan my day after a lost answer", () => {
  const DAY = (plan: unknown) => ({ plan, yesterday: { calls: 0, scored: 0, averageScore: null, outcomes: {} }, today: { calls: [], todos: [] } });
  const plan = (dump: string, createdAt: string) => ({ dump, items: [{ time: "9:00", what: dump }], needleMovers: [], createdAt });
  const OLD = plan("Call John at 9", "2026-12-25T01:00:00Z");
  type Read = "FAIL" | ReturnType<typeof DAY> | (() => Promise<unknown>);
  function serve(reads: Read[], post: () => Promise<unknown> = () => Promise.reject(new TypeError("Failed to fetch"))) {
    let n = 0;
    const seen = { posts: 0 };
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: { method?: string }) => {
      if (String(url).includes("/api/coach/remote/day")) {
        if (init?.method === "POST") { seen.posts += 1; return post(); }
        const day = reads[Math.min(n++, reads.length - 1)]!;
        if (typeof day === "function") return day();
        return day === "FAIL" ? { ok: false, json: async () => ({}) } : { ok: true, json: async () => day };
      }
      return { ok: true, json: async () => ({}) };
    }));
    return seen;
  }
  const box = () => screen.getByLabelText("Your day") as HTMLTextAreaElement;
  const FAILED = /today could not be read again to check\. Press Try again to read it/;
  const SAVED = "Saved. The answer was lost on the way back, but your plan is below.";
  async function changePlan(words: string) {
    render(<RemoteToday />);
    fireEvent.click(await screen.findByRole("button", { name: "Change my plan" }));
    fireEvent.change(box(), { target: { value: words } });
    fireEvent.click(screen.getByRole("button", { name: /plan my day/i }));
  }

  it("TD1: Try again finding the plan that was already there, in the same words, is not this save", async () => {
    serve([DAY(OLD), "FAIL", DAY(OLD)]);
    await changePlan("Call John at 9");
    fireEvent.click(within(await screen.findByText(FAILED)).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/today read again does not show a new plan in these words/)).toBeTruthy();
    expect(screen.queryByText(SAVED)).toBeNull();
  });

  it("TD4: Try again finding a new plan in other words is not this save", async () => {
    serve([DAY(OLD), "FAIL", DAY(plan("Call Michelle at 11", "2026-12-25T09:00:00Z"))]);
    await changePlan("Call Michelle at 10");
    fireEvent.click(within(await screen.findByText(FAILED)).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/today read again does not show a new plan in these words/)).toBeTruthy();
    expect(screen.queryByText(SAVED)).toBeNull();
  });

  it("TD2: words changed while Try again reads stay in the open form, though the save is found", async () => {
    let release: () => void = () => {};
    serve([
      DAY(OLD),
      "FAIL",
      () => new Promise((r) => { release = () => r({ ok: true, json: async () => DAY(plan("Call Michelle at 10", "2026-12-25T09:00:00Z")) }); }),
    ]);
    await changePlan("Call Michelle at 10");
    fireEvent.click(within(await screen.findByText(FAILED)).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect((fetch as unknown as { mock: { calls: unknown[] } }).mock.calls.filter((c) => String((c as unknown[])[0]).includes("/day?")).length).toBe(3));
    fireEvent.change(box(), { target: { value: "Call Michelle at 10, then Ben" } });
    await act(async () => { release(); });
    expect(await screen.findByText(SAVED)).toBeTruthy();
    expect(box().value).toBe("Call Michelle at 10, then Ben");
  });

  it("TD2: words changed while the save is out stay in the open form, though the read right after finds the save", async () => {
    let answer: () => void = () => {};
    serve(
      [DAY(OLD), DAY(plan("Call Michelle at 10", "2026-12-25T09:00:00Z"))],
      () => new Promise((_r, reject) => { answer = () => reject(new TypeError("Failed to fetch")); }),
    );
    await changePlan("Call Michelle at 10");
    fireEvent.change(box(), { target: { value: "Call Michelle at 10, then Ben" } });
    await act(async () => { answer(); });
    expect(await screen.findByText(SAVED)).toBeTruthy();
    expect(box().value).toBe("Call Michelle at 10, then Ben");
  });

  it("D5: a Try again whose read fails again says it still did not load", async () => {
    serve([DAY(OLD), "FAIL"]);
    await changePlan("Call Michelle at 10");
    const line = await screen.findByText(FAILED);
    expect(line.textContent).not.toContain(STILL);
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.getByText(FAILED).textContent).toContain(STILL));
  });
});
