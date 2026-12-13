// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { CoachingPlans, progressWords } from "../CoachingPlans";

/**
 * C-ENAB-40 (0509). Pinned: a rep sees their open plan, who set it and what their calls show; a rep with none sees
 * nothing; a manager sees their team's plans, saves one for a rep and ends one; a failed read says so.
 */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const P = { id: "p1", repId: "r1", repName: "Ana", authorName: "Mo", goal: "Ask for the sale on every call", elementId: "intro.who", elementLabel: "Who and what", dueOn: "2026-12-31", createdAt: "2026-12-01T00:00:00Z", endedAt: null,
  progress: { before: { graded: 4, misses: 3, partials: 0, rate: 0.75 }, since: { graded: 3, misses: 0, partials: 0, rate: 0 }, trend: "better" } };
const stub = (plans: unknown[] | null, posts: Array<Record<string, unknown>> = []) =>
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const u = String(url);
    if (init?.method === "POST") { posts.push(JSON.parse(String(init.body))); return new Response(JSON.stringify({ ok: true })); }
    if (u.includes("/coaching-plans")) return plans === null ? new Response("{}", { status: 500 }) : new Response(JSON.stringify({ available: true, plans }));
    if (u.includes("/assignable-reps")) return new Response(JSON.stringify({ members: [{ id: "r1", full_name: "Ana" }] }));
    if (u.includes("/scenarios/elements")) return new Response(JSON.stringify({ items: [{ id: "intro.who", label: "Who and what" }] }));
    return new Response("{}");
  }));

describe("CoachingPlans", () => {
  it("a rep sees their plan, who set it, and what the calls show", async () => {
    stub([P]);
    render(<CoachingPlans manager={false} />);
    expect(await screen.findByText("Ask for the sale on every call")).toBeTruthy();
    expect(screen.getByText(/from Mo/)).toBeTruthy();
    expect(screen.getByText("Better on “Who and what”: missed on 3 of 4 scored calls before it, missed on 0 of 3 scored calls since.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "End plan" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Save plan" })).toBeNull();
  });
  it("a rep with no plan sees nothing; a failed read is said", async () => {
    stub([]);
    const { container } = render(<CoachingPlans manager={false} />);
    await waitFor(() => expect(container.innerHTML).toBe(""));
    cleanup();
    stub(null);
    render(<CoachingPlans manager={false} />);
    expect(await screen.findByText(/Couldn.t load coaching plans/)).toBeTruthy();
  });
  it("a manager saves a plan for a rep and ends one", async () => {
    const posts: Array<Record<string, unknown>> = [];
    stub([P], posts);
    render(<CoachingPlans manager />);
    expect(await screen.findByText("Ana", { selector: "span" })).toBeTruthy();
    await screen.findByRole("option", { name: "Who and what" });
    fireEvent.change(screen.getByLabelText("Rep for the plan"), { target: { value: "r1" } });
    fireEvent.change(screen.getByLabelText("Rubric item the plan works on"), { target: { value: "intro.who" } });
    fireEvent.change(screen.getByLabelText("Plan goal"), { target: { value: "Say who you are first" } });
    fireEvent.change(screen.getByLabelText("Plan due day"), { target: { value: "2026-12-31" } });
    fireEvent.click(screen.getByRole("button", { name: "Save plan" }));
    await waitFor(() => expect(posts.at(-1)).toEqual({ repId: "r1", goal: "Say who you are first", elementId: "intro.who", dueOn: "2026-12-31" }));
    fireEvent.click(screen.getByRole("button", { name: "End plan" }));
    await waitFor(() => expect(posts.at(-1)).toEqual({ end: "p1" }));
  });
  it("a manager whose team list fails is told, not shown an empty picker", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => String(url).includes("/coaching-plans") ? new Response(JSON.stringify({ available: true, plans: [] })) : new Response("{}", { status: 500 })));
    render(<CoachingPlans manager />);
    expect(await screen.findByText(/Couldn.t load your team or the rubric items/)).toBeTruthy();
  });
  it("too few calls since is said, never shown as no change", () => {
    expect(progressWords({ before: { graded: 4, misses: 3, partials: 0, rate: 0.75 }, since: null, trend: null }, "X")).toBe("“X”: not enough scored calls since it started to tell yet (3 are needed); before it, missed on 3 of 4 scored calls.");
  });
});
