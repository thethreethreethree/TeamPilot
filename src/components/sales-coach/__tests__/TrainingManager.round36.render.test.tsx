// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act, waitFor } from "@testing-library/react";
import { TrainingManager } from "../TrainingManager";

/**
 * Supervisor round 36 on Save scenario: the form was reset from the copy taken at the click, undoing edits made while
 * it saved; after a lost answer the button stayed live, so a second press made a second scenario.
 */
const json = (body: unknown, status = 200) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body), text: () => Promise.resolve(JSON.stringify(body)) });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function serve(post: () => Promise<unknown>) {
  const seen = { posts: 0 };
  vi.stubGlobal("fetch", vi.fn((url: string, init?: { method?: string }) => {
    if (init?.method === "POST") { seen.posts += 1; return post(); }
    if (url === "/api/coach/remote/scenarios") return json({ scenarios: [] });
    if (url.startsWith("/api/coach/remote/scenarios")) return json({ tags: [], stages: [], items: [] });
    if (url.startsWith("/api/coach/remote/assignments")) return json({ assignments: [] });
    if (url === "/api/coach/remote/assignable-reps") return json({ members: [] });
    return json({}, 500);
  }));
  return seen;
}
const title = () => screen.getByPlaceholderText("The price-shopper on the phone") as HTMLInputElement;
const persona = () => screen.getByPlaceholderText(/Owner of a 5-person shop/) as HTMLInputElement;
const saveBtn = () => screen.getByRole("button", { name: /Save scenario/ }) as HTMLButtonElement;

describe("TrainingManager: Save scenario (round 36)", () => {
  it("a title changed while it saved stays; an unchanged field clears", async () => {
    let release: () => void = () => {};
    serve(() => new Promise((r) => { release = () => r({ ok: true, status: 200, json: () => Promise.resolve({ id: "sc1" }), text: () => Promise.resolve("{}") }); }));
    render(<TrainingManager />);
    fireEvent.change(await screen.findByPlaceholderText("The price-shopper on the phone"), { target: { value: "First one" } });
    fireEvent.change(persona(), { target: { value: "A buyer" } });
    fireEvent.click(saveBtn());
    fireEvent.change(title(), { target: { value: "Second one" } });
    await act(async () => { release(); });
    expect(await screen.findByText("Scenario saved. Assign it below.")).toBeTruthy();
    expect(title().value).toBe("Second one");
    expect(persona().value).toBe("");
  });

  it("no answer and not among the scenarios read again: Save scenario again anyway sends it once more", async () => {
    const seen = serve(() => Promise.reject(new TypeError("Failed to fetch")));
    render(<TrainingManager />);
    fireEvent.change(await screen.findByPlaceholderText("The price-shopper on the phone"), { target: { value: "New one" } });
    fireEvent.click(saveBtn());
    expect(await screen.findByText(/so it was probably not saved\. Press Save scenario again anyway to save it\./)).toBeTruthy();
    const again = screen.getByRole("button", { name: "Save scenario again anyway" }) as HTMLButtonElement;
    expect(again.disabled).toBe(false);
    fireEvent.click(again);
    await waitFor(() => expect(seen.posts).toBe(2));
    fireEvent.change(title(), { target: { value: "New one, take two" } });
    expect(saveBtn().textContent).toBe("Save scenario");
  });
  it("no answer and the scenarios read again show it: the form clears and says it was saved", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn((url: string, init?: { method?: string }) => {
      if (init?.method === "POST") return Promise.reject(new TypeError("Failed to fetch"));
      if (url === "/api/coach/remote/scenarios") { reads += 1; return json({ scenarios: reads === 1 ? [] : [{ id: "sc1", title: "New one", persona: "", situation: "", focus: "", active: true }] }); }
      if (url.startsWith("/api/coach/remote/scenarios")) return json({ tags: [], stages: [], items: [] });
      if (url.startsWith("/api/coach/remote/assignments")) return json({ assignments: [] });
      if (url === "/api/coach/remote/assignable-reps") return json({ members: [] });
      return json({}, 500);
    }));
    render(<TrainingManager />);
    fireEvent.change(await screen.findByPlaceholderText("The price-shopper on the phone"), { target: { value: "New one" } });
    fireEvent.click(saveBtn());
    expect(await screen.findByText("The server did not answer, but the scenario was saved. Assign it below.")).toBeTruthy();
    expect(title().value).toBe("");
    expect(saveBtn().disabled).toBe(false);
  });
});
