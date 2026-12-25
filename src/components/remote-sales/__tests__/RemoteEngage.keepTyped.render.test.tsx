// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act, waitFor } from "@testing-library/react";

/**
 * Engage → Agents (sweep 2026-12-25): words changed while an agent is drafted are kept; an on-demand agent typed while
 * the first saved is kept; an add with no answer that the list read does not show offers Add again anyway; one the list shows says so.
 */
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => true }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
import { RemoteEngage } from "../RemoteEngage";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

type Post = "ok" | "drop" | "drop-landed";
function mount(post: Post) {
  const st = { posts: 0, release: () => {}, od: [] as Array<{ id: string; name: string; instruction: string; reference: null }> };
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const u = String(url);
    if (init?.method === "POST" && u.includes("/agents/draft")) {
      await new Promise<void>((r) => { st.release = r; });
      return new Response(JSON.stringify({ draft: { name: "Proposal brief", trigger: { kind: "call_linked" }, actions: [], dropped: 0 } }));
    }
    if (init?.method === "POST" && u.includes("/on-demand-agents")) {
      st.posts += 1;
      const b = JSON.parse(String(init.body)) as { name: string; instruction: string };
      await new Promise<void>((r) => { st.release = r; });
      if (post !== "drop") st.od.push({ id: `o${st.posts}`, name: b.name, instruction: b.instruction, reference: null });
      if (post === "ok") return new Response(JSON.stringify({ id: `o${st.posts}` }));
      throw new TypeError("Failed to fetch");
    }
    if (u.includes("/deal-stages")) return new Response(JSON.stringify({ stages: [] }));
    if (u.includes("/api/team")) return new Response(JSON.stringify({ members: [] }));
    if (u.includes("/on-demand-agents")) return new Response(JSON.stringify({ agents: st.od }));
    if (u.includes("/agents")) return new Response(JSON.stringify({ agents: [], runs: [] }));
    if (u.includes("/trackers")) return new Response(JSON.stringify({ trackers: [] }));
    if (u.includes("/prospects")) return new Response(JSON.stringify({ prospects: [] }));
    return new Response(JSON.stringify({ items: [], outcomes: [], flows: [], viewerId: "me" }));
  }));
  render(<RemoteEngage />);
  return st;
}
const nameBox = () => screen.getByLabelText("On-demand agent name") as HTMLInputElement;
const instr = () => screen.getByLabelText("Instruction") as HTMLTextAreaElement;
const addBtn = () => screen.getByRole("button", { name: "Add on-demand agent" }) as HTMLButtonElement;
async function openAndType() {
  fireEvent.click(await screen.findByRole("tab", { name: "Agents" }));
  await screen.findByLabelText("On-demand agent name");
  fireEvent.change(nameBox(), { target: { value: "Risks raised" } });
  fireEvent.change(instr(), { target: { value: "List every risk the customer raised." } });
}

describe("Engage → Agents keeps what was typed", () => {
  it("words changed while an agent is drafted stay for when the editor is closed", async () => {
    const st = mount("ok");
    fireEvent.click(await screen.findByRole("tab", { name: "Agents" }));
    const box = (await screen.findByLabelText("Describe an agent")) as HTMLInputElement;
    fireEvent.change(box, { target: { value: "when a deal reaches Proposal, write the brief" } });
    fireEvent.click(screen.getByRole("button", { name: "Draft it" }));
    fireEvent.change(box, { target: { value: "when a deal reaches Proposal, write the brief and tell me" } });
    await act(async () => { st.release(); });
    await screen.findByText(/Drafted from what you wrote/);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect((screen.getByLabelText("Describe an agent") as HTMLInputElement).value).toBe("when a deal reaches Proposal, write the brief and tell me");
  });

  it("an instruction changed while an on-demand agent saved is kept", async () => {
    const st = mount("ok");
    await openAndType();
    fireEvent.click(addBtn());
    fireEvent.change(instr(), { target: { value: "List every risk and who raised it." } });
    await act(async () => { st.release(); });
    await screen.findByText(/— List every risk the customer raised\./);
    expect(instr().value).toBe("List every risk and who raised it.");
    expect(nameBox().value).toBe("");
  });

  it("a double click adds once", async () => {
    const st = mount("ok");
    await openAndType();
    fireEvent.click(addBtn());
    fireEvent.click(addBtn());
    await act(async () => { st.release(); });
    expect(st.posts).toBe(1);
  });

  it("no answer and the list read does not show it: Add turns into Add again anyway, which sends the same agent", async () => {
    const st = mount("drop");
    await openAndType();
    fireEvent.click(addBtn());
    await act(async () => { st.release(); });
    expect((await screen.findByRole("status")).textContent).toMatch(/this agent is not in the list read just now, so it was probably not added: pressing Add on-demand agent again anyway sends it once more\./);
    expect(screen.queryByRole("button", { name: "Add on-demand agent" })).toBeNull();
    const again = screen.getByRole("button", { name: "Add on-demand agent again anyway" }) as HTMLButtonElement;
    expect(again.disabled).toBe(false);
    fireEvent.click(again);
    await act(async () => { st.release(); });
    await waitFor(() => expect(st.posts).toBe(2));
    // Changing the words is an ordinary new add again.
    fireEvent.change(nameBox(), { target: { value: "Risks raised 2" } });
    expect(addBtn().disabled).toBe(false);
  });

  it("no answer but the list shows it: it says so and clears", async () => {
    const st = mount("drop-landed");
    await openAndType();
    fireEvent.click(addBtn());
    await act(async () => { st.release(); });
    expect(await screen.findByText(/the agent is in the list below/)).toBeTruthy();
    await waitFor(() => expect(nameBox().value).toBe(""));
    expect(screen.queryByText(/may have gone through/)).toBeNull();
  });
});
