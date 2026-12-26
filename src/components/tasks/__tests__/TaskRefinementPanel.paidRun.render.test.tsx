// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import { readFileSync } from "node:fs";

/**
 * Sweep 2026-12-26: a task draft is never saved until Save, and a lost answer freed Retry and Refine at once, so a press
 * paid for a second draft while the first was still being written. The panel now holds drafting until that run has had
 * time to finish, then frees it with one sentence.
 */
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() }) }));
vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: ({ children }: { children: React.ReactNode }) => children }));
vi.mock("@/components/ui/Modal", () => ({ default: ({ open, children }: { open: boolean; children: React.ReactNode }) => (open ? <div>{children}</div> : null) }));
import TaskRefinementPanel, { SPAWN_MAX_S } from "../TaskRefinementPanel";

afterEach(() => { window.sessionStorage.clear(); cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

const TASK = { title: "Call the vendor", description: "Ask about the delay.", steps: ["Find the number"] };
const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
const panel = () => <TaskRefinementPanel open onClose={vi.fn()} onSaved={vi.fn()} contextType="decision" contextPayload={{ decisionId: "d1" }} />;

describe("Task panel: a draft whose answer was lost", () => {
  it("holds drafting on a 409 busy answer, then frees it once the run has had time to finish", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const spawn = vi.fn(async () => new Response(JSON.stringify({ error: "This is still being worked on. Check again in a minute.", building: true }), { status: 409 }));
    vi.stubGlobal("fetch", vi.fn(async (url: string) => (url === "/api/tasks/spawn" ? spawn() : ok({}))));
    render(panel());
    expect((await screen.findByRole("status")).textContent).toContain("The draft is already being written, so drafting stays off");
    expect(screen.queryByRole("button", { name: "Draft it again" })).toBeNull();
    expect(spawn).toHaveBeenCalledTimes(1);
    await act(async () => { vi.advanceTimersByTime((SPAWN_MAX_S + 16) * 1000); });
    expect((await screen.findByRole("alert")).textContent).toContain("The draft did not come back here");
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("with no answer, holds Refine on an existing draft and says so", async () => {
    let n = 0;
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url !== "/api/tasks/spawn") return ok({});
      n += 1;
      if (n === 1) return ok({ task: TASK });
      throw new TypeError("Failed to fetch");
    }));
    render(panel());
    await screen.findByDisplayValue("Call the vendor");
    fireEvent.change(screen.getByLabelText("What should change in the next revision?"), { target: { value: "Shorter" } });
    fireEvent.click(screen.getByRole("button", { name: /Refine/ }));
    expect((await screen.findByRole("status")).textContent).toContain("The draft did not come back and may still be being written");
    expect((screen.getByRole("button", { name: /Refine/ }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: /Refine/ }));
    expect(n).toBe(2);
    // The typed change is kept for after the hold.
    expect((screen.getByLabelText("What should change in the next revision?") as HTMLTextAreaElement).value).toBe("Shorter");
  });

  // Review round 47 (a): "Draft it again" called a fresh draft, so after a lost Refine it dropped the refinement.
  it("after a lost Refine has had time to finish, Draft it again resends that Refine", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const bodies: Array<Record<string, unknown>> = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (url !== "/api/tasks/spawn") return ok({});
      bodies.push(JSON.parse(String(init?.body)));
      if (bodies.length === 1) return ok({ task: TASK });
      if (bodies.length === 2) throw new TypeError("Failed to fetch");
      return ok({ task: { ...TASK, title: "Call the vendor today" } });
    }));
    render(panel());
    await screen.findByDisplayValue("Call the vendor");
    fireEvent.change(screen.getByLabelText("What should change in the next revision?"), { target: { value: "Shorter" } });
    fireEvent.click(screen.getByRole("button", { name: /Refine/ }));
    await screen.findByRole("status");
    await act(async () => { vi.advanceTimersByTime((SPAWN_MAX_S + 16) * 1000); });
    fireEvent.click(await screen.findByRole("button", { name: "Draft it again" }));
    await screen.findByDisplayValue("Call the vendor today");
    expect(bodies).toHaveLength(3);
    expect(bodies[2]).toEqual(bodies[1]);
    expect(bodies[2]).toMatchObject({ previousTaskDraft: TASK, adjustmentPrompt: "Shorter" });
  });

  // Review round 47 (b): the hold key was fixed, so a lost draft from one opening held the next opening's other messages.
  it("a draft held from one opening does not hold the next opening with other messages", async () => {
    const bodies: Array<Record<string, unknown>> = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (url !== "/api/tasks/spawn") return ok({});
      bodies.push(JSON.parse(String(init?.body)));
      if (bodies.length === 1) throw new TypeError("Failed to fetch");
      return ok({ task: TASK });
    }));
    const props = { onClose: vi.fn(), onSaved: vi.fn(), contextType: "decision" as const };
    const { rerender } = render(<TaskRefinementPanel open {...props} contextPayload={{ decisionId: "d1" }} />);
    expect((await screen.findByRole("status")).textContent).toContain("The draft did not come back");
    rerender(<TaskRefinementPanel open={false} {...props} contextPayload={{ decisionId: "d1" }} />);
    rerender(<TaskRefinementPanel open {...props} contextPayload={{ decisionId: "d2" }} />);
    await screen.findByDisplayValue("Call the vendor");
    expect(bodies.map((b) => (b.contextPayload as { decisionId: string }).decisionId)).toEqual(["d1", "d2"]);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("the same opening again is still held: nothing is sent", async () => {
    const spawn = vi.fn(async () => { throw new TypeError("Failed to fetch"); });
    vi.stubGlobal("fetch", vi.fn(async (url: string) => (url === "/api/tasks/spawn" ? spawn() : ok({}))));
    const props = { onClose: vi.fn(), onSaved: vi.fn(), contextType: "decision" as const, contextPayload: { decisionId: "d1" } };
    const { rerender } = render(<TaskRefinementPanel open {...props} />);
    await screen.findByRole("status");
    rerender(<TaskRefinementPanel open={false} {...props} />);
    rerender(<TaskRefinementPanel open {...props} />);
    expect((await screen.findByRole("status")).textContent).toContain("The draft did not come back");
    expect(spawn).toHaveBeenCalledTimes(1);
  });

  it("a refusal says the route's sentence and leaves Retry on", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) =>
      url === "/api/tasks/spawn" ? new Response(JSON.stringify({ error: "Your account is not on a team." }), { status: 403 }) : ok({})));
    render(panel());
    expect(await screen.findByText(/Your account is not on a team\./)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Retry" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("SPAWN_MAX_S is the route's own maxDuration", () => {
    const route = readFileSync("src/app/api/tasks/spawn/route.ts", "utf8");
    expect(SPAWN_MAX_S).toBe(Number(route.match(/export const maxDuration = (\d+);/)?.[1]));
  });
});
