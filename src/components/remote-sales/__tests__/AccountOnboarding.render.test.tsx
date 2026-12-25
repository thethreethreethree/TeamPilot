// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { AccountOnboarding } from "../AccountOnboarding";

/** C-CS-08 (0541): a customer's checklist — hidden before a win, n of total, Stalled, a tick posts, a failed read says so. */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const body = (over: Record<string, unknown> = {}) => ({ steps: [{ name: "Kickoff call", done: true, at: "2026-12-01T10:00:00Z" }, { name: "Set up", done: false, at: null }], done: 1, total: 2, status: "onboarding", ...over });
const stub = (get: () => Response, post?: (b: unknown) => Response) => {
  const f = vi.fn(async (_u: string, init?: RequestInit) => (init?.method === "POST" ? (post ?? (() => new Response("{}")))(JSON.parse(String(init.body))) : get()));
  vi.stubGlobal("fetch", f);
  return f;
};

describe("AccountOnboarding", () => {
  it("shows the steps and n of total for a customer", async () => {
    stub(() => new Response(JSON.stringify(body())));
    render(<AccountOnboarding accountId="a1" />);
    expect(await screen.findByText("1 of 2 done")).toBeTruthy();
    expect((screen.getByLabelText("Kickoff call") as HTMLInputElement).checked).toBe(true);
    expect((screen.getByLabelText("Set up") as HTMLInputElement).checked).toBe(false);
    expect(screen.queryByText("Stalled")).toBeNull();
  });
  it("marks a stalled customer", async () => {
    stub(() => new Response(JSON.stringify(body({ status: "stalled" }))));
    render(<AccountOnboarding accountId="a1" />);
    expect(await screen.findByText("Stalled")).toBeTruthy();
  });
  it("renders nothing for an account with no won deal", async () => {
    const f = stub(() => new Response(JSON.stringify(body({ status: "none" }))));
    const { container } = render(<AccountOnboarding accountId="a1" />);
    await waitFor(() => expect(f).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 0));
    expect(container.textContent).toBe("");
  });
  it("a tick posts the step and reloads", async () => {
    const posted: unknown[] = [];
    const f = stub(() => new Response(JSON.stringify(body())), (b) => (posted.push(b), new Response(JSON.stringify({ ok: true }))));
    render(<AccountOnboarding accountId="a1" />);
    fireEvent.click(await screen.findByLabelText("Set up"));
    await waitFor(() => expect(posted).toEqual([{ step: "Set up", done: true }]));
    await waitFor(() => expect(f.mock.calls.filter(([, i]) => !i || (i as RequestInit).method !== "POST").length).toBe(2));
  });
  it("a refused tick shows the reason", async () => {
    stub(() => new Response(JSON.stringify(body())), () => new Response(JSON.stringify({ error: "That step isn't on the company's onboarding list." }), { status: 400 }));
    render(<AccountOnboarding accountId="a1" />);
    fireEvent.click(await screen.findByLabelText("Set up"));
    expect(await screen.findByText("That step isn't on the company's onboarding list.")).toBeTruthy();
  });
  it("a reply of the wrong shape is a failed read, not a crash", async () => {
    stub(() => new Response(JSON.stringify({ account: { id: "a1" } })));
    render(<AccountOnboarding accountId="a1" />);
    expect((await screen.findByRole("alert")).textContent).toContain("Couldn't load onboarding");
  });
  it("a failed read says so instead of an empty checklist", async () => {
    stub(() => new Response("{}", { status: 500 }));
    render(<AccountOnboarding accountId="a1" />);
    expect((await screen.findByRole("alert")).textContent).toContain("Couldn't load onboarding");
  });

  it("a failed first read offers Try again, which shows the steps when it reads (2026-12-24 sweep)", async () => {
    let reads = 0;
    stub(() => (++reads === 1 ? new Response("{}", { status: 500 }) : new Response(JSON.stringify(body()))));
    render(<AccountOnboarding accountId="a1" />);
    await screen.findByText(/Couldn.t load onboarding just now/);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("1 of 2 done")).toBeTruthy();
  });
});
