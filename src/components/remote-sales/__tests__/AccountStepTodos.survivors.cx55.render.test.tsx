// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { AccountStepTodo, STEP_UNANSWERED, STEP_UNREAD } from "../AccountStepTodos";
import { AccountBrief } from "../DealBrief";

/**
 * cx55 survivors: guards in AccountStepTodos / the shared BriefPanel that no shipped test pins. Each passes on the real
 * code and fails on the named mutant.
 */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
type Call = { url: string; method: string };
const D1 = { id: "d1", name: "Renewal 2027" };
const D3 = { id: "d3", name: "Expansion" };
const STEP = "Follow up with legal";
const cite = { sessionId: "s1", seq: 4, atMs: 65_000 };
function stub(get: () => Response | Promise<Response>, post: () => Response | Promise<Response> = () => new Response(JSON.stringify({ ok: true, taskId: "t1" }))) {
  const calls: Call[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const method = (init?.method ?? "GET").toUpperCase();
    calls.push({ url, method });
    return method === "GET" ? get() : post();
  }));
  return calls;
}
const addBtn = () => screen.getByRole("button", { name: /Add as a to-do|Add again anyway|Checking…|Adding…/ }) as HTMLButtonElement;

describe("AccountStepTodo guards (cx55 survivors)", () => {
  it("M3: a read the server refused is a failed read even if its body carries a to-do list", async () => {
    const calls = stub(() => new Response(JSON.stringify({ todos: [] }), { status: 500 }));
    render(<AccountStepTodo text={STEP} deals={[D1]} />);
    fireEvent.click(addBtn());
    expect((await screen.findByRole("alert")).textContent).toContain(STEP_UNREAD);
    expect(calls.filter((c) => c.method === "POST")).toHaveLength(0);
  });

  it("M11: after Check again finds nothing, the step stays held on the deal the press went to (no select)", async () => {
    let n = 0;
    stub(() => new Response(JSON.stringify({ todos: [] })), () => (n++ === 0 ? Promise.reject(new TypeError("network")) : new Response(JSON.stringify({ ok: true }))));
    render(<AccountStepTodo text={STEP} deals={[D1, D3]} />);
    fireEvent.change(screen.getByRole("combobox", { name: "Deal for this step" }), { target: { value: "d3" } });
    fireEvent.click(addBtn());
    await screen.findByText(STEP_UNANSWERED);
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    await screen.findByRole("button", { name: "Add again anyway" });
    expect(screen.queryByRole("combobox", { name: "Deal for this step" })).toBeNull();
    expect(screen.getByText("on Expansion")).toBeTruthy();
  });

  it("M12: picking another deal after a refusal clears the refusal (it was about the other deal)", async () => {
    stub(() => new Response(JSON.stringify({ todos: [] })), () => new Response(JSON.stringify({ error: "This deal's rep is no longer on the team." }), { status: 409 }));
    render(<AccountStepTodo text={STEP} deals={[D1, D3]} />);
    fireEvent.click(addBtn());
    expect((await screen.findByRole("alert")).textContent).toBe("This deal's rep is no longer on the team.");
    fireEvent.change(screen.getByRole("combobox", { name: "Deal for this step" }), { target: { value: "d3" } });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("M15: while a press is checking the deal's to-dos, the deal can't be changed", async () => {
    let release: (r: Response) => void = () => {};
    stub(() => new Promise<Response>((res) => { release = res; }));
    render(<AccountStepTodo text={STEP} deals={[D1, D3]} />);
    fireEvent.click(addBtn());
    await screen.findByRole("button", { name: "Checking…" });
    expect((screen.getByRole("combobox", { name: "Deal for this step" }) as HTMLSelectElement).disabled).toBe(true);
    release(new Response(JSON.stringify({ todos: [] })));
    await screen.findByRole("status");
  });

  it("M17: Check again is off while its read is out, so a second press can't start a second read", async () => {
    let first = true;
    let release: (r: Response) => void = () => {};
    const calls = stub(
      () => {
        if (first) { first = false; return new Response(JSON.stringify({ todos: [] })); }
        return new Promise<Response>((res) => { release = res; });
      },
      () => new Response("", { status: 502 }),
    );
    render(<AccountStepTodo text={STEP} deals={[D1]} />);
    fireEvent.click(addBtn());
    await screen.findByText(STEP_UNANSWERED);
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    const btn = (await screen.findByRole("button", { name: "Checking…" })) as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    release(new Response(JSON.stringify({ todos: [] })));
    await screen.findByRole("button", { name: "Add again anyway" });
    expect(calls.filter((c) => c.method === "GET")).toHaveLength(2);
  });
});

describe("AccountBrief step controls only on the next steps (cx55 survivor M20)", () => {
  it("what it cares about and the risks never get an Add as a to-do", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ available: true, brief: { standing: "Renewing.", happened: [{ text: "Wants SSO.", cites: [cite] }], risks: [{ text: "Budget was cut.", cites: [cite] }], next: [{ text: STEP, cites: [cite] }] }, createdAt: "2026-12-12T10:00:00Z" }))));
    render(<AccountBrief accountId="a1" deals={[D1]} />);
    await screen.findByText(STEP);
    await waitFor(() => expect(screen.getAllByRole("button", { name: "Add as a to-do" })).toHaveLength(1));
    expect(screen.getAllByText("on Renewal 2027")).toHaveLength(1);
  });
});
