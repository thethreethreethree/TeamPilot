// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { AccountStepTodo, repGone } from "../AccountStepTodos";

/**
 * Review round 56: on a deal whose rep has left, the deal route answers 409 "Move the deal, or pick who the to-do is for."
 * The account page has no picker, so it now says its own next step, from the route's code (not its words).
 */
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const D1 = { id: "d1", name: "Old Deal 2025", status: "won" };
const stub = (post: () => Response) =>
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => ((init?.method ?? "GET").toUpperCase() === "GET" ? new Response(JSON.stringify({ todos: [] })) : post())));

describe("AccountStepTodo when the deal's rep has left", () => {
  it("says to move the deal to a current rep first, and offers no picker advice", async () => {
    stub(() => new Response(JSON.stringify({ error: "This deal's rep is no longer on the team. Move the deal, or pick who the to-do is for.", code: "rep_gone" }), { status: 409 }));
    render(<AccountStepTodo text="Book the renewal call" deals={[D1]} />);
    fireEvent.click(screen.getByRole("button", { name: /Add as a to-do/ }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain(repGone("Old Deal 2025"));
    expect(alert.textContent).toContain("Move the deal to a current rep, then add this step.");
    expect(alert.textContent).not.toContain("pick who the to-do is for");
  });

  it("another refusal still shows the route's own sentence", async () => {
    stub(() => new Response(JSON.stringify({ error: "That person isn't on your team." }), { status: 400 }));
    render(<AccountStepTodo text="Book the renewal call" deals={[D1]} />);
    fireEvent.click(screen.getByRole("button", { name: /Add as a to-do/ }));
    expect((await screen.findByRole("alert")).textContent).toContain("That person isn't on your team.");
  });
});
