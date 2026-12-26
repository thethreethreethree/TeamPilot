// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { AccountStepTodo } from "../AccountStepTodos";

/** cx55 findings in AccountStepTodos. Each FAILS on the code as patched. */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.localStorage.clear(); // a made-not-attached hold is kept in the browser (cross-exam round 57)
});
type Call = { url: string; method: string };
const D1 = { id: "d1", name: "Renewal 2027" };
const STEP = "Follow up with legal";
const tick = () => new Promise((r) => setTimeout(r, 50));
function stub(get: () => Response, post: () => Response) {
  const calls: Call[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const method = (init?.method ?? "GET").toUpperCase();
    calls.push({ url, method });
    return method === "GET" ? get() : post();
  }));
  return calls;
}
const addBtn = () => screen.queryByRole("button", { name: /Add as a to-do|Add again anyway/ }) as HTMLButtonElement | null;

describe("AccountStepTodo findings (cx55)", () => {
  it("F1: the route's 'task was created but couldn't be attached' answer (500 + taskId) must not leave Add free to make a second task", async () => {
    // The route inserted the task, then the deal link failed: the task exists but is not among the deal's to-dos, so the
    // pre-press read can never see it and a second press creates a second task with the same title.
    const calls = stub(
      () => new Response(JSON.stringify({ todos: [] })),
      () => new Response(JSON.stringify({ error: "The to-do was made but couldn't be put on this deal. It's in Tasks.", taskId: "t1" }), { status: 500 }),
    );
    render(<AccountStepTodo text={STEP} deals={[D1]} />);
    fireEvent.click(addBtn()!);
    await screen.findByRole("alert");
    const again = addBtn();
    if (again && !again.disabled) fireEvent.click(again);
    await tick();
    expect(calls.filter((c) => c.method === "POST")).toHaveLength(1);
  });

  it("F3: after Add, keyboard focus is not dropped to the page (the pressed button is replaced by a status line)", async () => {
    stub(() => new Response(JSON.stringify({ todos: [] })), () => new Response(JSON.stringify({ ok: true, taskId: "t1" })));
    render(<AccountStepTodo text={STEP} deals={[D1]} />);
    const b = addBtn()!;
    b.focus();
    expect(document.activeElement).toBe(b);
    fireEvent.click(b);
    await screen.findByRole("status");
    expect(document.activeElement).not.toBe(document.body);
  });

  it("F5: a signed-out read of the deal's to-dos says so and offers Sign in, not a Try again that can never work", async () => {
    stub(() => new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 }), () => new Response("{}"));
    render(<AccountStepTodo text={STEP} deals={[D1]} />);
    fireEvent.click(addBtn()!);
    await screen.findByRole("alert");
    expect(screen.getByRole("link", { name: "Sign in" })).toBeTruthy();
  });
});
