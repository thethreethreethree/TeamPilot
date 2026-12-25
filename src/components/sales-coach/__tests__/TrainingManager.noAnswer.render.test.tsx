// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { TrainingManager } from "../TrainingManager";

/**
 * 2026-12-24 sweep: a training change with no answer. The save had no catch, so a dropped answer threw unhandled and
 * the manager saw nothing, though the scenario may have been saved; saving again made a second one. It now says it may
 * have been saved, reads training again and keeps the form.
 */
const json = (body: unknown, status = 200) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body), text: () => Promise.resolve(JSON.stringify(body)) });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function serve(post: "drop" | { status: number; body: unknown }) {
  let reads = 0;
  vi.stubGlobal("fetch", vi.fn((url: string, init?: { method?: string }) => {
    if (init?.method === "POST") return post === "drop" ? Promise.reject(new TypeError("Failed to fetch")) : json(post.body, post.status);
    if (url === "/api/coach/remote/scenarios") { reads += 1; return json({ scenarios: [] }); }
    if (url.startsWith("/api/coach/remote/scenarios")) return json({ tags: [], stages: [], items: [] });
    if (url.startsWith("/api/coach/remote/assignments")) return json({ assignments: [] });
    if (url === "/api/coach/remote/assignable-reps") return json({ members: [] });
    return json({}, 500);
  }));
  return () => reads;
}
async function save() {
  render(<TrainingManager />);
  fireEvent.change(await screen.findByPlaceholderText("The price-shopper on the phone"), { target: { value: "New one" } });
  fireEvent.click(screen.getByRole("button", { name: /Save scenario/ }));
}
// Supervisor round 36: a scenario not found in the read stays held until it changes, and the line says so.
const UNANSWERED = "The server did not answer, and the scenarios read again do not show this one, so it was probably not saved. Press Save scenario again anyway to save it.";

describe("TrainingManager — a save with no answer", () => {
  it("says it may have been saved, reads training again and keeps the title", async () => {
    const reads = serve("drop");
    await save();
    expect(await screen.findByText(UNANSWERED)).toBeTruthy();
    await waitFor(() => expect(reads()).toBe(2));
    expect((screen.getByPlaceholderText("The price-shopper on the phone") as HTMLInputElement).value).toBe("New one");
  });
  it("no answer and a re-read that works shows the scenario the read found", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn((url: string, init?: { method?: string }) => {
      if (init?.method === "POST") return Promise.reject(new TypeError("Failed to fetch"));
      if (url === "/api/coach/remote/scenarios") { reads += 1; return json({ scenarios: reads === 1 ? [] : [{ id: "sc1", title: "Found after the read", persona: "", situation: "", focus: "", active: true }] }); }
      if (url.startsWith("/api/coach/remote/scenarios")) return json({ tags: [], stages: [], items: [] });
      if (url.startsWith("/api/coach/remote/assignments")) return json({ assignments: [] });
      if (url === "/api/coach/remote/assignable-reps") return json({ members: [] });
      return json({}, 500);
    }));
    await save();
    expect(await screen.findByText(UNANSWERED)).toBeTruthy();
    expect(screen.getAllByText(/Found after the read/).length).toBeGreaterThan(0);
  });
  it("no answer and a re-read that fails: says training could not be read, and keeps what was on screen", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn((url: string, init?: { method?: string }) => {
      if (init?.method === "POST") return Promise.reject(new TypeError("Failed to fetch"));
      if (url === "/api/coach/remote/scenarios") {
        reads += 1;
        if (reads > 1) return Promise.reject(new TypeError("Failed to fetch"));
        return json({ scenarios: [{ id: "sc0", title: "Already there", persona: "", situation: "", focus: "", active: true }] });
      }
      if (url.startsWith("/api/coach/remote/scenarios")) return json({ tags: [], stages: [], items: [] });
      if (url.startsWith("/api/coach/remote/assignments")) return json({ assignments: [] });
      if (url === "/api/coach/remote/assignable-reps") return json({ members: [] });
      return json({}, 500);
    }));
    await save();
    expect((await screen.findByText(/^The server did not answer, so this scenario may have been saved, and training could not be read again\. Save scenario waits until Try again reads it, so it is not made twice\./)).closest("[role=alert]")).toBeTruthy();
    expect(screen.queryByText(UNANSWERED)).toBeNull();
    expect(screen.getAllByText(/Already there/).length).toBeGreaterThan(0);
    expect((screen.getByPlaceholderText("The price-shopper on the phone") as HTMLInputElement).value).toBe("New one");
  });
  it("a gateway failure with no sentence reads the same way", async () => {
    const reads = serve({ status: 502, body: {} });
    await save();
    expect(await screen.findByText(UNANSWERED)).toBeTruthy();
    await waitFor(() => expect(reads()).toBe(2));
  });
  it("a refusal shows the route's sentence; signed out reads the shared sentence", async () => {
    serve({ status: 400, body: { error: "Give the scenario a title." } });
    await save();
    expect(await screen.findByText("Give the scenario a title.")).toBeTruthy();
    cleanup();
    serve({ status: 401, body: { error: "Not authenticated." } });
    await save();
    expect(await screen.findByText("Your sign-in has ended. Sign in again.")).toBeTruthy();
  });
});
