// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";

/** Saved views on the deal board (sweep 2026-12-25): a name typed while a view saves, or while one is removed, stays. */
vi.mock("@/components/remote-sales/AiFieldsEditor", () => ({ AiFieldsEditor: () => null }));
import { DealBoard } from "../DealBoard";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const alpha = { id: "a", repId: "r", name: "Alpha", status: "open" as const, stageLabel: null, amount: 100, closeDate: null, nextCallDate: null, lastCallAt: null, createdAt: "2026-12-01T00:00:00Z", nextTodo: null };
const props = { deals: [alpha], stages: [], canEditStages: true, onStagesSaved: () => {}, onOpen: () => {}, repName: null, today: "2026-12-24" };

function mount() {
  const st = { release: () => {}, views: [{ name: "Old", filters: {} }] as Array<{ name: string; filters: object }> };
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: { method?: string; body?: string }) => {
    if (String(u).includes("deal-views")) {
      if (init?.method === "POST") {
        const b = JSON.parse(String(init.body)) as { name: string; removed?: boolean };
        await new Promise<void>((r) => { st.release = r; });
        st.views = b.removed ? st.views.filter((v) => v.name !== b.name) : [...st.views, { name: b.name, filters: {} }];
        return new Response(JSON.stringify({ ok: true }));
      }
      return new Response(JSON.stringify({ views: st.views }));
    }
    return new Response(JSON.stringify({}));
  }));
  render(<DealBoard {...props} />);
  return st;
}
const box = () => screen.getByLabelText("View name") as HTMLInputElement;

describe("DealBoard saved views keep what was typed", () => {
  it("a name changed while Save view runs is kept when it answers", async () => {
    const st = mount();
    await screen.findByLabelText("Remove the view Old");
    fireEvent.change(box(), { target: { value: "Big deals" } });
    fireEvent.click(screen.getByRole("button", { name: "Save view" }));
    fireEvent.change(box(), { target: { value: "Big deals Q1" } });
    await act(async () => { st.release(); });
    await screen.findByLabelText("Remove the view Big deals");
    expect(box().value).toBe("Big deals Q1");
  });

  it("a name typed before removing another view stays", async () => {
    const st = mount();
    await screen.findByLabelText("Remove the view Old");
    fireEvent.change(box(), { target: { value: "Big deals" } });
    fireEvent.click(screen.getByLabelText("Remove the view Old"));
    await act(async () => { st.release(); });
    await vi.waitFor(() => expect(screen.queryByLabelText("Remove the view Old")).toBeNull());
    expect(box().value).toBe("Big deals");
  });

  it("the saved name clears when the box still holds it", async () => {
    const st = mount();
    await screen.findByLabelText("Remove the view Old");
    fireEvent.change(box(), { target: { value: "Big deals" } });
    fireEvent.click(screen.getByRole("button", { name: "Save view" }));
    await act(async () => { st.release(); });
    await screen.findByLabelText("Remove the view Big deals");
    expect(box().value).toBe("");
  });
});
