// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

/**
 * Cross-exam round 39, D1: the on-demand agent list failed on first load, so the count before an add was taken as 0,
 * and an agent already there that the re-read showed was said "Added". Now nothing counts as landed when the list never
 * loaded, and the line says an agent that shows may be this press or an earlier one.
 */
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => true }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
import { RemoteEngage } from "../RemoteEngage";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function serve(after: unknown[]) {
  const st = { posts: 0 };
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const u = String(url);
    if (init?.method === "POST") { st.posts += 1; throw new TypeError("Failed to fetch"); }
    if (u.includes("/on-demand-agents")) {
      if (st.posts === 0) return new Response("{}", { status: 500 });
      return new Response(JSON.stringify({ agents: after }));
    }
    if (u.includes("/agents/policy")) return new Response(JSON.stringify({ policy: null, canManage: false }));
    if (u.includes("/agents")) return new Response(JSON.stringify({ agents: [], runs: [] }));
    if (u.includes("/trackers")) return new Response(JSON.stringify({ trackers: [] }));
    if (u.includes("/prospects")) return new Response(JSON.stringify({ prospects: [] }));
    return new Response(JSON.stringify({ items: [], outcomes: [], flows: [], viewerId: "me" }));
  }));
  return st;
}
async function addOne() {
  render(<RemoteEngage />);
  fireEvent.click(await screen.findByRole("tab", { name: "Agents" }));
  await screen.findByText(/Couldn.t load on-demand agents/);
  fireEvent.change(screen.getByLabelText("On-demand agent name"), { target: { value: "Next steps" } });
  fireEvent.change(screen.getByLabelText("Instruction"), { target: { value: "List what each side agreed to do next." } });
  fireEvent.click(screen.getByRole("button", { name: "Add on-demand agent" }));
}

describe("On-demand agents, cross-exam round 39, D1", () => {
  it("list never loaded, the re-read shows a matching agent: never says Added, says it may be an earlier one", async () => {
    serve([{ id: "o1", name: "Next steps", instruction: "List what each side agreed to do next." }]);
    await addOne();
    expect(await screen.findByText(/which may be this press or an earlier one\. Press Add on-demand agent again anyway only if it is not this press: it adds the agent twice if this press went\./)).toBeTruthy();
    expect(screen.queryByText(/Added\. The server was slow/)).toBeNull();
    // The same true agent can still be added on purpose (sweep 2026-12-25).
    expect((screen.getByRole("button", { name: "Add on-demand agent again anyway" }) as HTMLButtonElement).disabled).toBe(false);
    expect((screen.getByLabelText("On-demand agent name") as HTMLInputElement).value).toBe("Next steps");
  });

  it("list never loaded, the re-read shows nothing matching: says to check the list", async () => {
    serve([]);
    await addOne();
    expect(await screen.findByText(/this agent is not in the list read just now, so it was probably not added/)).toBeTruthy();
  });

  it("the re-read fails: Add waits behind Try again, which only reads, and a second failure says so", async () => {
    const st = { posts: 0, reads: 0 };
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      const u = String(url);
      if (init?.method === "POST") { st.posts += 1; throw new TypeError("Failed to fetch"); }
      if (u.includes("/on-demand-agents")) { st.reads += 1; return st.reads === 1 ? new Response(JSON.stringify({ agents: [] })) : new Response("{}", { status: 500 }); }
      if (u.includes("/agents/policy")) return new Response(JSON.stringify({ policy: null, canManage: false }));
      if (u.includes("/agents")) return new Response(JSON.stringify({ agents: [], runs: [] }));
      if (u.includes("/trackers")) return new Response(JSON.stringify({ trackers: [] }));
      if (u.includes("/prospects")) return new Response(JSON.stringify({ prospects: [] }));
      return new Response(JSON.stringify({ items: [], outcomes: [], flows: [], viewerId: "me" }));
    }));
    render(<RemoteEngage />);
    fireEvent.click(await screen.findByRole("tab", { name: "Agents" }));
    fireEvent.change(await screen.findByLabelText("On-demand agent name"), { target: { value: "Next steps" } });
    fireEvent.change(screen.getByLabelText("Instruction"), { target: { value: "List what each side agreed to do next." } });
    fireEvent.click(screen.getByRole("button", { name: "Add on-demand agent" }));
    const line = await screen.findByText(/this agent may have gone through, and the list could not be read again/);
    expect(line.closest("[role=alert]")).toBeTruthy();
    const add = screen.getByRole("button", { name: "Add on-demand agent" }) as HTMLButtonElement;
    expect(add.disabled).toBe(true);
    const tries = screen.getAllByRole("button", { name: "Try again" });
    const readsBefore = st.reads;
    fireEvent.click(tries[0]!);
    expect(await screen.findByText(/It still did not load\./)).toBeTruthy();
    expect(st.reads).toBeGreaterThan(readsBefore);
    expect(st.posts).toBe(1);
  });
});
