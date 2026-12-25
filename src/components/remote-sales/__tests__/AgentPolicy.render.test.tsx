// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act, waitFor } from "@testing-library/react";

/**
 * The company agent policy panel (C-PLAT-03), every state: loading; a failed read held behind Try again, which
 * only reads; an admin's change saved; a refusal said with role="alert"; a save with no answer held until a read shows
 * whether it landed — "Save again anyway" only after a read that worked shows it did not, never after a failed read;
 * a manager who isn't an admin sees it read-only; an unsaved choice survives a re-read.
 */
import { AgentPolicyPanel } from "../AgentPolicy";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

type Put = "ok" | "refused" | "drop" | "drop-landed";
function mount(opts: { put?: Put; canManage?: boolean; getFails?: number; policy?: Record<string, unknown> | null } = {}) {
  const st = {
    gets: 0,
    puts: 0,
    getFails: opts.getFails ?? 0,
    policy: (opts.policy ?? null) as Record<string, unknown> | null,
    failGetsFromNow: 0,
  };
  vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: { method?: string; body?: string }) => {
    if (init?.method === "PUT") {
      st.puts += 1;
      const b = JSON.parse(String(init.body)) as { blocked: string[]; approval: string[] };
      if (opts.put === "refused") return new Response(JSON.stringify({ error: "Only a company admin can set the agent policy." }), { status: 403 });
      if (opts.put !== "drop") st.policy = { ...b, setAt: `2026-12-25T10:0${st.puts}:00Z`, setBy: "adm" };
      if (opts.put === "drop" || opts.put === "drop-landed") throw new TypeError("Failed to fetch");
      return new Response(JSON.stringify({ policy: st.policy }));
    }
    st.gets += 1;
    if (st.getFails > 0 || st.failGetsFromNow > 0) {
      if (st.getFails > 0) st.getFails -= 1;
      else st.failGetsFromNow -= 1;
      return new Response(JSON.stringify({ error: "Couldn't load your company's agent policy." }), { status: 500 });
    }
    return new Response(JSON.stringify({ policy: st.policy, canManage: opts.canManage ?? true, kinds: [] }));
  }));
  render(<AgentPolicyPanel />);
  return st;
}
const webhookSelect = () => screen.getByLabelText("Agents may send webhooks to other systems") as HTMLSelectElement;
const saveBtn = () => screen.getByRole("button", { name: /Save the policy|Saving/ }) as HTMLButtonElement;

describe("company agent policy panel", () => {
  it("says it is loading, then shows no limits yet", async () => {
    mount();
    expect(screen.getByText(/Loading your company's agent policy/)).toBeTruthy();
    await screen.findByText(/No limits are set yet/);
    expect(webhookSelect().value).toBe("allow");
    expect(saveBtn().disabled).toBe(true); // nothing changed yet
  });

  it("a failed read is held behind Try again, which only reads", async () => {
    const st = mount({ getFails: 1 });
    const line = await screen.findByRole("alert");
    expect(line.textContent).toMatch(/Couldn't load your company's agent policy/);
    expect(screen.queryByRole("button", { name: /Save the policy/ })).toBeNull();
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Try again" })); });
    await screen.findByText(/No limits are set yet/);
    expect(st.puts).toBe(0);
    expect(st.gets).toBe(2);
  });

  it("an admin's change is saved and said", async () => {
    const st = mount({ put: "ok" });
    await screen.findByText(/No limits are set yet/);
    fireEvent.change(webhookSelect(), { target: { value: "block" } });
    expect(screen.getByText("Not saved yet.")).toBeTruthy();
    await act(async () => { fireEvent.click(saveBtn()); });
    expect(await screen.findByRole("status")).toHaveProperty("textContent", "Saved. Agents follow it from their next run.");
    expect(st.puts).toBe(1);
    expect(st.policy).toMatchObject({ blocked: ["webhook"], approval: [] });
    expect(saveBtn().disabled).toBe(true);
  });

  // Review round 44: a save that answers shows the policy it answered with; no re-read can leave "Not saved yet." beside it.
  it("a save that answers shows the saved policy at once, and never says 'Not saved yet.' beside 'Saved'", async () => {
    const st = mount({ put: "ok" });
    await screen.findByText(/No limits are set yet/);
    fireEvent.change(webhookSelect(), { target: { value: "block" } });
    st.failGetsFromNow = 5; // any read after the save would fail
    const gets = st.gets;
    await act(async () => { fireEvent.click(saveBtn()); });
    expect((await screen.findByRole("status")).textContent).toBe("Saved. Agents follow it from their next run.");
    expect(screen.queryByText("Not saved yet.")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByText(/ Set /)).toBeTruthy(); // the saved policy's time, from the PUT answer
    expect(webhookSelect().value).toBe("block");
    expect(saveBtn().disabled).toBe(true);
    expect(st.gets).toBe(gets);
  });

  it("hands each policy it reads, and the one a save answers with, to onPolicy; a first read that fails is 'unread'", async () => {
    const seen: unknown[] = [];
    const st = { gets: 0 };
    let fail = true;
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: { method?: string; body?: string }) => {
      if (init?.method === "PUT") return new Response(JSON.stringify({ policy: { ...JSON.parse(String(init.body)), setAt: "2026-12-25T10:00:00Z", setBy: "adm" } }));
      st.gets += 1;
      if (fail) return new Response("{}", { status: 500 });
      return new Response(JSON.stringify({ policy: null, canManage: true }));
    }));
    render(<AgentPolicyPanel onPolicy={(p) => seen.push(p)} />);
    await screen.findByRole("alert");
    expect(seen).toEqual(["unread"]);
    fail = false;
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Try again" })); });
    await screen.findByText(/No limits are set yet/);
    expect(seen.at(-1)).toBeNull();
    fireEvent.change(webhookSelect(), { target: { value: "approval" } });
    await act(async () => { fireEvent.click(saveBtn()); });
    await screen.findByText("Saved. Agents follow it from their next run.");
    expect(seen.at(-1)).toMatchObject({ blocked: [], approval: ["webhook"] });
  });

  it("a re-read that fails over a policy already shown never tells onPolicy the policy is unknown", async () => {
    const seen: unknown[] = [];
    let fail = false;
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: { method?: string }) => {
      if (init?.method === "PUT") throw new TypeError("Failed to fetch");
      if (fail) return new Response("{}", { status: 500 });
      return new Response(JSON.stringify({ policy: { blocked: ["webhook"], approval: [], setAt: "2026-12-24T09:00:00Z", setBy: "adm" }, canManage: true }));
    }));
    render(<AgentPolicyPanel onPolicy={(p) => seen.push(p)} />);
    await screen.findByText(/ Set /);
    fireEvent.change(webhookSelect(), { target: { value: "approval" } });
    fail = true;
    await act(async () => { fireEvent.click(saveBtn()); });
    await screen.findByText(/may have been saved, and it could not be read again/);
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ blocked: ["webhook"] });
    expect(seen).not.toContain("unread");
  });

  // Review round 44, survivor P27: the notice that a re-read failed, shown once the held save no longer covers it.
  it("a failed re-read over a shown policy says so, and Save waits until a read works", async () => {
    const st = mount({ put: "drop" });
    await screen.findByText(/No limits are set yet/);
    fireEvent.change(webhookSelect(), { target: { value: "block" } });
    st.failGetsFromNow = 1;
    await act(async () => { fireEvent.click(saveBtn()); });
    await screen.findByText(/may have been saved, and it could not be read again/);
    // A different choice: the held save no longer covers it, and the failed read is said on its own line.
    fireEvent.change(webhookSelect(), { target: { value: "approval" } });
    const notice = await screen.findByText(/^The policy could not be read again\. What is shown is from the last load and may be out of date, so saving waits until it reads\./);
    expect(notice.closest("[role=alert]")).toBeTruthy();
    expect(saveBtn().disabled).toBe(true);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Try again" })); });
    await waitFor(() => expect(screen.queryByText(/The policy could not be read again/)).toBeNull());
    expect(saveBtn().disabled).toBe(false);
    expect(webhookSelect().value).toBe("approval");
  });

  it("a refusal is one plain sentence with role=alert, and the choice stays", async () => {
    mount({ put: "refused" });
    await screen.findByText(/No limits are set yet/);
    fireEvent.change(webhookSelect(), { target: { value: "approval" } });
    await act(async () => { fireEvent.click(saveBtn()); });
    expect((await screen.findByRole("alert")).textContent).toBe("Only a company admin can set the agent policy.");
    expect(webhookSelect().value).toBe("approval");
  });

  it("no answer, and the read shows it landed: said as saved, nothing sent twice", async () => {
    const st = mount({ put: "drop-landed" });
    await screen.findByText(/No limits are set yet/);
    fireEvent.change(webhookSelect(), { target: { value: "block" } });
    await act(async () => { fireEvent.click(saveBtn()); });
    expect((await screen.findByRole("status")).textContent).toMatch(/slow to answer, but the policy read again shows your choices/);
    expect(st.puts).toBe(1);
  });

  it("no answer, and a read that worked shows it didn't land: Save is held and only 'Save again anyway' sends again", async () => {
    const st = mount({ put: "drop" });
    await screen.findByText(/No limits are set yet/);
    fireEvent.change(webhookSelect(), { target: { value: "block" } });
    await act(async () => { fireEvent.click(saveBtn()); });
    expect((await screen.findByRole("alert")).textContent).toMatch(/does not show your choices, so it was not saved/);
    expect(saveBtn().disabled).toBe(true);
    expect(webhookSelect().value).toBe("block"); // the choice was not wiped by the re-read
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Save again anyway" })); });
    expect(st.puts).toBe(2);
  });

  it("no answer, and the read fails too: held with Try again that only reads — no 'again anyway' offered", async () => {
    const st = mount({ put: "drop" });
    await screen.findByText(/No limits are set yet/);
    fireEvent.change(webhookSelect(), { target: { value: "block" } });
    st.failGetsFromNow = 1;
    await act(async () => { fireEvent.click(saveBtn()); });
    expect((await screen.findByRole("alert")).textContent).toMatch(/may have been saved, and it could not be read again/);
    expect(screen.queryByRole("button", { name: "Save again anyway" })).toBeNull();
    expect(saveBtn().disabled).toBe(true);
    const putsBefore = st.puts;
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Try again" })); });
    // The read now works and shows nothing landed: only then is "again anyway" offered; Try again sent no write.
    await screen.findByRole("button", { name: "Save again anyway" });
    expect(st.puts).toBe(putsBefore);
  });

  it("a manager who isn't a company admin sees the policy read-only", async () => {
    mount({ canManage: false, policy: { blocked: ["webhook"], approval: ["todo"], setAt: "2026-12-24T09:00:00Z", setBy: "adm" } });
    await screen.findByText("Only a company admin can change it.");
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(screen.queryByRole("button", { name: /Save the policy/ })).toBeNull();
    expect(screen.getAllByText("Not allowed")).toHaveLength(1);
    expect(screen.getAllByText("Waits for the owner's approval")).toHaveLength(1);
  });

  it("an unsaved choice survives a re-read (a failed save's re-read does not wipe it)", async () => {
    mount({ put: "refused", policy: { blocked: [], approval: ["todo"], setAt: "2026-12-24T09:00:00Z", setBy: "adm" } });
    await screen.findByText(/Set /);
    fireEvent.change(webhookSelect(), { target: { value: "block" } });
    await act(async () => { fireEvent.click(saveBtn()); });
    await screen.findByRole("alert");
    await waitFor(() => expect(webhookSelect().value).toBe("block"));
    expect((screen.getByLabelText("Agents may add to-dos") as HTMLSelectElement).value).toBe("approval");
  });
});
