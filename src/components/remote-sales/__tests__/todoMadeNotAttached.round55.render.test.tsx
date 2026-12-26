// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, act } from "@testing-library/react";

/**
 * Cross-exam round 55: the deal route can answer 500 "The to-do was made but couldn't be put on this deal. It's in Tasks." with
 * the task's id. The task exists but is not on the deal, so the deal's to-do list can never show it, and every place that
 * adds a deal to-do offered a second press that made a second task. Each now counts it as made and says the server's
 * sentence. Also: an account step's controls carry the step as their description, and a signed-out Check again says so.
 */
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), useSearchParams: () => new URLSearchParams("p=p1") }));
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => false, useCurrentUserRole: () => "Member", isCompanyAdminRole: () => false }));
import { AccountStepTodo } from "../AccountStepTodos";
import { SuggestedTodos } from "../SuggestedTodos";
import { RemotePipeline } from "../RemotePipeline";

const MADE = "The to-do was made but couldn't be put on this deal. It's in Tasks.";
const made = () => new Response(JSON.stringify({ error: MADE, taskId: "t9" }), { status: 500 });
const D1 = { id: "d1", name: "Renewal 2027" };
const D2 = { id: "d2", name: "Expansion" };
const STEP = "Send the security questionnaire";

beforeEach(() => window.localStorage.clear());
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("account step: made but not on the deal", () => {
  it("keeps Add off, hides the deal picker and says the server's sentence", async () => {
    const posts: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if ((init?.method ?? "GET") === "POST") {
        posts.push(url);
        return made();
      }
      return new Response(JSON.stringify({ todos: [] }));
    }));
    render(<AccountStepTodo text={STEP} deals={[D1, D2]} />);
    fireEvent.click(screen.getByRole("button", { name: "Add as a to-do" }));
    expect((await screen.findByRole("alert")).textContent).toBe(MADE);
    expect((screen.getByRole("button", { name: "Add as a to-do" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByRole("combobox", { name: "Deal for this step" })).toBeNull();
    expect(posts).toEqual(["/api/coach/remote/prospects/d1"]);
  });

  it("names the step as the description of its Add button and its deal picker", () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ todos: [] }))));
    render(<AccountStepTodo text={STEP} deals={[D1, D2]} />);
    for (const el of [screen.getByRole("button", { name: "Add as a to-do" }), screen.getByRole("combobox", { name: "Deal for this step" })]) {
      const id = el.getAttribute("aria-describedby");
      expect(id).toBeTruthy();
      expect(document.getElementById(id!)?.textContent).toBe(`Step: ${STEP}`);
    }
  });

  it("a Check again refused for the sign-in offers Sign in", async () => {
    let gets = 0;
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      if ((init?.method ?? "GET") === "POST") return Promise.reject(new TypeError("Failed to fetch"));
      gets += 1;
      return gets === 1 ? new Response(JSON.stringify({ todos: [] })) : new Response(JSON.stringify({ error: "Not authenticated." }), { status: 401 });
    }));
    render(<AccountStepTodo text={STEP} deals={[D1]} />);
    fireEvent.click(screen.getByRole("button", { name: "Add as a to-do" }));
    fireEvent.click(await screen.findByRole("button", { name: "Check again" }));
    expect(await screen.findByRole("link", { name: "Sign in" })).toBeTruthy();
  });
});

describe("suggested to-do: made but not on the deal", () => {
  it("the card goes, the sentence stays on screen, and one press made one task", async () => {
    const f = vi.fn(async () => made());
    vi.stubGlobal("fetch", f);
    const onAdded = vi.fn();
    render(<SuggestedTodos suggestions={[{ key: "book_meeting:p1:2026-12-10", kind: "book_meeting", prospectId: "p1", dealName: "Acme", title: "Book the next meeting with Acme", why: "No meeting booked.", callDay: "2026-12-10", expires: "2026-12-30" }]} today="2026-12-26" onAdded={onAdded} />);
    fireEvent.click(screen.getByRole("button", { name: "Add as to-do" }));
    expect((await screen.findByRole("alert")).textContent).toBe(MADE);
    expect(screen.queryByText("Book the next meeting with Acme")).toBeNull();
    expect(onAdded).toHaveBeenCalled();
    expect(f).toHaveBeenCalledTimes(1);
  });
});

describe("deal panel to-do: made but not on the deal", () => {
  it("the form clears, the deal is read again and the sentence is said", async () => {
    let posts = 0;
    let detailReads = 0;
    const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }));
    vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => {
      if (url.startsWith("/api/coach/remote/prospects/p1")) {
        if ((init?.method ?? "GET") === "POST") {
          posts += 1;
          return Promise.resolve(made());
        }
        detailReads += 1;
        return json({ prospect: { id: "p1", name: "Acme", organization: null, status: "open", stage_label: null, amount: null, next_call_date: null }, calls: [], todos: [] });
      }
      if (url.startsWith("/api/coach/remote/prospects")) return json({ prospects: [{ id: "p1", repId: "r", name: "Acme", organization: null, status: "open", stageLabel: null, source: null, amount: null, nextCallDate: null, nextCallTime: null, lastCallAt: null, callCount: 0, createdAt: "2026-11-20T00:00:00Z", openTodos: 0, nextTodo: null, sentiment: null }], totals: { open: { count: 1, amount: 0 }, won: { count: 0, amount: 0 }, lost: { count: 0, amount: 0 } }, viewerId: "r" });
      return json({});
    }));
    render(<RemotePipeline />);
    const box = (await screen.findByLabelText("New to-do")) as HTMLInputElement;
    fireEvent.change(box, { target: { value: "Send Acme the contract" } });
    const before = detailReads;
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() => expect(screen.getByText(MADE)).toBeTruthy());
    await act(async () => {});
    expect(box.value).toBe("");
    expect(detailReads).toBeGreaterThan(before);
    expect(posts).toBe(1);
  });
});
