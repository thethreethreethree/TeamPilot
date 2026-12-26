// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import { freedRunLine, heldRunLine } from "@/lib/http/usePaidRunHold";
import { SIGNED_OUT } from "@/lib/http/signedOut";
import { CARE_TOOL_MAX_S } from "@/lib/http/webRunWindows";

/**
 * Phone C.A.R.E home, Summarize and Dissect (sweep 2026-12-26, A21): neither answer is saved and both routes take a run
 * claim. A lost answer was freed at once with "Couldn't reach the server.", which may be false. It is now held as the
 * desktop holds it (role="status"), a second press sends nothing, and once that run has had time to finish it is freed
 * with one role="alert" sentence and Ask again.
 */
import { CareRadialHome } from "../CareRadialHome";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
});
const ok = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });

function serve(tool: "summarize" | "dissect", post: () => Promise<Response>) {
  const paid: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
    const url = String(u);
    if (init?.method === "POST" && url === `/api/care/agent/conversations/a/${tool}`) {
      paid.push(url);
      return post();
    }
    if (url.startsWith("/api/care/agent/inbox")) return ok({ conversations: [{ id: "a", subject: "Order for Alpha", customer: { name: "Alpha" }, status: "open", priority: "normal" }] });
    if (url === "/api/care/agent/conversations/a") return ok({ messages: [{ authorType: "customer", body: "Where is my order?" }] });
    return ok({});
  }));
  return paid;
}
async function start() {
  render(<CareRadialHome />);
  await screen.findByText("Tap the glowing center to begin.");
  fireEvent.click(screen.getByRole("button", { name: /Conversations — tap to activate/ }));
}
function press(tool: "summarize" | "dissect") {
  if (tool === "dissect") {
    fireEvent.click(screen.getByRole("button", { name: "More tools" }));
    fireEvent.click(screen.getByRole("button", { name: "Dissect" }));
  } else {
    fireEvent.click(screen.getByRole("button", { name: "Summarize" }));
  }
}
const TOOLS = [
  { tool: "summarize" as const, what: "The summary", answer: { summary: "Alpha wants the order date." }, shown: "Alpha wants the order date." },
  { tool: "dissect" as const, what: "The dissection", answer: { dissect: { read: "Alpha is waiting on shipping." } }, shown: "Alpha is waiting on shipping." },
];

describe.each(TOOLS)("phone $tool: a paid run that is never saved", (t) => {
  it("a lost answer is held, a second press sends nothing, then it is freed with Ask again", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let lose = true;
    const paid = serve(t.tool, async () => {
      if (lose) throw new TypeError("Failed to fetch");
      return ok(t.answer);
    });
    await start();
    await screen.findByRole("button", { name: "Summarize" });
    press(t.tool);
    const held = await screen.findByRole("status");
    expect(held.textContent).toBe(heldRunLine({ busy: false }, t.what, "it is not asked for again"));
    expect(screen.queryByText("Couldn't reach the server.")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    press(t.tool);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(paid.length).toBe(1);
    expect((await screen.findByRole("status")).textContent).toContain(t.what);
    await act(async () => {
      await vi.advanceTimersByTimeAsync((CARE_TOOL_MAX_S + 15) * 1000 + 1000);
    });
    expect((await screen.findByRole("alert")).textContent).toContain(freedRunLine(t.what));
    lose = false;
    fireEvent.click(screen.getByRole("button", { name: "Ask again" }));
    expect(await screen.findByText(t.shown)).toBeTruthy();
    expect(paid.length).toBe(2);
  });

  it("the route's busy answer is held as already being written", async () => {
    const paid = serve(t.tool, async () => ok({ error: "This is still being worked on. Check again in a minute.", building: true }, 409));
    await start();
    await screen.findByRole("button", { name: "Summarize" });
    press(t.tool);
    expect((await screen.findByRole("status")).textContent).toBe(heldRunLine({ busy: true }, t.what, "it is not asked for again"));
    expect(paid.length).toBe(1);
  });

  it("a signed-out refusal says so, and an answer is shown", async () => {
    let signedOut = true;
    serve(t.tool, async () => (signedOut ? ok({ error: "Unauthorized" }, 401) : ok(t.answer)));
    await start();
    await screen.findByRole("button", { name: "Summarize" });
    press(t.tool);
    expect((await screen.findByRole("alert")).textContent).toBe(SIGNED_OUT);
    signedOut = false;
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    press(t.tool);
    expect(await screen.findByText(t.shown)).toBeTruthy();
  });
});

describe("phone Summarize after a reload within the hold (review round 49)", () => {
  it("a stopped run is still held after a reload: the stopped line with its time, and a press sends nothing", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const paid = serve("summarize", async () => new Response("", { status: 504 }));
    await start();
    await screen.findByRole("button", { name: "Summarize" });
    press("summarize");
    const held = await screen.findByRole("status");
    expect(held.textContent).toMatch(/^The summary stopped before it finished, .* It comes back by .+\.$/);
    // The reload: the page goes and comes back in the same tab.
    cleanup();
    await start();
    await screen.findByRole("button", { name: "Summarize" });
    press("summarize");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(paid.length).toBe(1);
    const again = await screen.findByRole("status");
    expect(again.textContent).toMatch(/^The summary stopped before it finished/);
    expect(again.textContent).not.toMatch(/already being written/);
  });
});

describe("phone Summarize is held per conversation (review round 49)", () => {
  it("a stopped run on conversation A does not hold Summarize on conversation B, before or after a reload", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const paid: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
      const url = String(u);
      if (init?.method === "POST") {
        paid.push(url);
        return url.endsWith("/a/summarize") ? new Response("", { status: 504 }) : ok({ summary: "Bravo wants a refund." });
      }
      if (url.startsWith("/api/care/agent/inbox")) {
        return ok({
          conversations: [
            { id: "a", subject: "Order for Alpha", customer: { name: "Alpha" }, status: "open", priority: "normal" },
            { id: "b", subject: "Refund for Bravo", customer: { name: "Bravo" }, status: "open", priority: "normal" },
          ],
        });
      }
      return ok({});
    }));
    const toB = () => {
      const center = screen.getByRole("button", { name: /Conversations — tap to activate/ });
      fireEvent.touchStart(center, { touches: [{ clientY: 300 }] });
      fireEvent.touchEnd(center, { changedTouches: [{ clientY: 200 }] });
    };
    await start();
    await screen.findByText("Order for Alpha");
    press("summarize");
    expect((await screen.findByRole("status")).textContent).toMatch(/^The summary stopped before it finished/);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    toB();
    await screen.findByText("Refund for Bravo");
    press("summarize");
    expect(await screen.findByText("Bravo wants a refund.")).toBeTruthy();
    expect(paid).toEqual(["/api/care/agent/conversations/a/summarize", "/api/care/agent/conversations/b/summarize"]);
    // The reload: A is still held, and B still runs.
    cleanup();
    await start();
    await screen.findByText("Order for Alpha");
    press("summarize");
    expect((await screen.findByRole("status")).textContent).toMatch(/^The summary stopped before it finished/);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    toB();
    await screen.findByText("Refund for Bravo");
    press("summarize");
    expect(await screen.findByText("Bravo wants a refund.")).toBeTruthy();
    expect(paid).toHaveLength(3);
    expect(paid[2]).toBe("/api/care/agent/conversations/b/summarize");
  });
});
