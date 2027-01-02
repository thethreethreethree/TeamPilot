// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { TrainingManager } from "../TrainingManager";

/**
 * Cross-exam round 73 (F3): a scenario drafted from a call that was erased while the form was open is refused (0620,
 * 410). The typed words stay; the link to the call goes, so the next save is not refused again, and the line says to
 * check the words describe no real customer.
 */
const json = (body: unknown, status = 200) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) });
const posts: Record<string, unknown>[] = [];
beforeEach(() => {
  posts.length = 0;
  window.history.replaceState(null, "", "/dashboard/remote-sales/training?fromSession=call-1");
  vi.stubGlobal("fetch", vi.fn((url: string, init?: { method?: string; body?: string }) => {
    if (url === "/api/coach/remote/scenarios/draft") {
      return json({ draft: { title: "The price-shopper", persona: "Retired widow, 70s, on a fixed income", situation: "Wants the lowest price.", focus: "Price objection" } });
    }
    if (url === "/api/coach/remote/scenarios" && init?.method === "POST") {
      const b = JSON.parse(init.body!) as Record<string, unknown>;
      posts.push(b);
      return b.sourceSessionId
        ? json({ error: "This call was erased at a customer's request, so a scenario can't be built from it.", erased: true }, 410)
        : json({ id: "sc-1" });
    }
    if (url.startsWith("/api/coach/remote/scenarios")) return json({ scenarios: [], tags: [], stages: [], items: [] });
    if (url.startsWith("/api/coach/remote/assignments")) return json({ assignments: [] });
    if (url === "/api/coach/remote/assignable-reps") return json({ members: [] });
    return json({}, 500);
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

describe("TrainingManager: a scenario from a call erased meanwhile (cross-exam round 73)", () => {
  it("keeps the typed words, drops the link, says why, and the next save goes through without the call", async () => {
    render(<TrainingManager />);
    await screen.findByRole("button", { name: "Draft it from the call" });
    fireEvent.change(screen.getByPlaceholderText("The price-shopper on the phone"), { target: { value: "Price pushback" } });
    fireEvent.click(screen.getByRole("button", { name: /Save scenario/ }));
    expect(await screen.findByText(/a scenario can't be built from it\. It is no longer linked to the call: check its words describe no real customer, then save it again\./)).toBeTruthy();
    expect(posts[0]).toMatchObject({ sourceSessionId: "call-1" });
    expect((screen.getByPlaceholderText("The price-shopper on the phone") as HTMLInputElement).value).toBe("Price pushback");
    expect(screen.queryByRole("button", { name: "Draft it from the call" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Save scenario/ }));
    await vi.waitFor(() => expect(posts).toHaveLength(2));
    expect(posts[1]!.sourceSessionId).toBeUndefined();
  });
  it("what the AI drafted from the erased call is cleared with the link, so no copy outlives the erasure (cross-exam round 74)", async () => {
    render(<TrainingManager />);
    fireEvent.click(await screen.findByRole("button", { name: "Draft it from the call" }));
    await screen.findByDisplayValue("Retired widow, 70s, on a fixed income");
    // Edited, it still came from the call.
    fireEvent.change(screen.getByDisplayValue("The price-shopper"), { target: { value: "The price-shopper, edited" } });
    fireEvent.click(screen.getByRole("button", { name: /Save scenario/ }));
    expect(await screen.findByText(/What was drafted from it was cleared and the scenario is no longer linked to it/)).toBeTruthy();
    expect(screen.queryByDisplayValue("Retired widow, 70s, on a fixed income")).toBeNull();
    expect(screen.queryByDisplayValue("The price-shopper, edited")).toBeNull();
    expect(posts).toHaveLength(1);
  });
});
