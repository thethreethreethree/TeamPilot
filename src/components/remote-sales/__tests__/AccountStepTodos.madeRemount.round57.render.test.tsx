// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { AccountStepTodo } from "../AccountStepTodos";

/**
 * Cross-exam round 57: a to-do made but not put on its deal was held only while the step stayed on screen; opening the
 * account again offered Add again, and the pre-press read can't see the stray to-do, so a second press made a second one.
 */
const MADE = "The to-do was made but couldn't be put on this deal. It's in Tasks.";
const D1 = { id: "d1", name: "Renewal 2027" };
const posts: string[] = [];
beforeEach(() => {
  window.localStorage.clear();
  posts.length = 0;
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if ((init?.method ?? "GET").toUpperCase() === "GET") return new Response(JSON.stringify({ todos: [] }));
    posts.push(url);
    return new Response(JSON.stringify({ error: MADE, taskId: "t1" }), { status: 500 });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("AccountStepTodo made-not-attached hold", () => {
  it("is still held after the page is opened again, with no Add offered", async () => {
    const first = render(<AccountStepTodo text="Book the renewal call" deals={[D1]} />);
    fireEvent.click(screen.getByRole("button", { name: /Add as a to-do/ }));
    expect((await screen.findByRole("alert")).textContent).toContain(MADE);
    first.unmount();
    render(<AccountStepTodo text="Book the renewal call" deals={[D1]} />);
    expect((await screen.findByRole("alert")).textContent).toContain(MADE);
    expect((screen.getByRole("button", { name: /Add as a to-do/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(posts).toHaveLength(1);
  });

  it("a different step on the same deal is not held", async () => {
    const first = render(<AccountStepTodo text="Book the renewal call" deals={[D1]} />);
    fireEvent.click(screen.getByRole("button", { name: /Add as a to-do/ }));
    await screen.findByRole("alert");
    first.unmount();
    render(<AccountStepTodo text="Send the pricing sheet" deals={[D1]} />);
    expect(screen.queryByRole("alert")).toBeNull();
    expect((screen.getByRole("button", { name: /Add as a to-do/ }) as HTMLButtonElement).disabled).toBe(false);
  });
});
