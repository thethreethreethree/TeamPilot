// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, within, waitFor } from "@testing-library/react";
import { TrainingManager } from "../TrainingManager";

/**
 * Sweep 2026-12-25: a save with no answer whose read of training failed said to reload the page, which threw away the
 * scenario typed in the form. Try again now reads training in place and settles the line.
 */
const json = (body: unknown, status = 200) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const FAILED = /^The server did not answer, so this scenario may have been saved, and training could not be read again\. Save scenario waits until Try again reads it/;
const found = { id: "sc1", title: "New one", persona: "", situation: "", focus: "", channel: "phone", difficulty: "easy", length_min: 5, pass_score: null, retired_at: null, created_at: "2026-12-01T00:00:00Z" };

/** reads: what each read of the scenarios after the first answers ("fail" rejects). */
function serve(reads: Array<"fail" | unknown[]>) {
  let n = 0;
  vi.stubGlobal("fetch", vi.fn((url: string, init?: { method?: string }) => {
    if (init?.method === "POST") return Promise.reject(new TypeError("Failed to fetch"));
    if (url === "/api/coach/remote/scenarios") {
      n += 1;
      if (n === 1) return json({ scenarios: [] });
      const r = reads[Math.min(n - 2, reads.length - 1)];
      return r === "fail" ? Promise.reject(new TypeError("Failed to fetch")) : json({ scenarios: r });
    }
    if (url.startsWith("/api/coach/remote/scenarios")) return json({ tags: [], stages: [], items: [] });
    if (url.startsWith("/api/coach/remote/assignments")) return json({ assignments: [] });
    if (url === "/api/coach/remote/assignable-reps") return json({ members: [] });
    return json({}, 500);
  }));
  return () => n;
}
async function saveUnanswered() {
  render(<TrainingManager />);
  fireEvent.change(await screen.findByPlaceholderText("The price-shopper on the phone"), { target: { value: "New one" } });
  fireEvent.click(screen.getByRole("button", { name: /Save scenario/ }));
  const line = await screen.findByText(FAILED);
  return line.closest("[role=alert]") as HTMLElement;
}
const title = () => (screen.getByPlaceholderText("The price-shopper on the phone") as HTMLInputElement).value;

describe("TrainingManager — Try again after a failed read", () => {
  it("a read that finds the scenario clears the form, releases the hold and says it was saved", async () => {
    serve(["fail", [found]]);
    const line = await saveUnanswered();
    expect((screen.getByRole("button", { name: /Save scenario/ }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    const saved = await screen.findByText("The server did not answer, but the scenario was saved. Assign it below.");
    expect(title()).toBe("");
    expect(screen.queryByText(FAILED)).toBeNull();
    expect(within(saved.closest("p") as HTMLElement).queryByRole("button")).toBeNull();
    expect((screen.getByRole("button", { name: /Save scenario/ }) as HTMLButtonElement).disabled).toBe(false);
  });
  it("a read that works but does not find it offers Save scenario again anyway, keeping the form", async () => {
    serve(["fail", []]);
    const line = await saveUnanswered();
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    const read = await screen.findByText("The server did not answer, and the scenarios read again do not show this one, so it was probably not saved. Press Save scenario again anyway to save it.");
    expect(title()).toBe("New one");
    expect((screen.getByRole("button", { name: "Save scenario again anyway" }) as HTMLButtonElement).disabled).toBe(false);
    expect(within(read.closest("p") as HTMLElement).queryByRole("button")).toBeNull();
  });
  it("a read that fails again keeps the line, the hold and Try again", async () => {
    const reads = serve(["fail", "fail"]);
    const line = await saveUnanswered();
    expect(reads()).toBe(2);
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(reads()).toBe(3));
    // A second failure is announced, so a screen reader hears it (sweep 2026-12-25).
    await waitFor(() => expect((screen.getByText(FAILED).closest("[role=alert]") as HTMLElement).textContent).toMatch(/It still did not load\./));
    const again = screen.getByText(FAILED);
    expect(within(again.closest("[role=alert]") as HTMLElement).getByRole("button", { name: "Try again" })).toBeTruthy();
    expect(title()).toBe("New one");
    expect((screen.getByRole("button", { name: /Save scenario/ }) as HTMLButtonElement).disabled).toBe(true);
  });
  it("a retire with no answer whose read failed: Try again reads training and settles the line", async () => {
    let n = 0;
    const live = { ...found, id: "s0", title: "Old one" };
    vi.stubGlobal("fetch", vi.fn((url: string, init?: { method?: string }) => {
      if (init?.method === "PATCH") return Promise.reject(new TypeError("Failed to fetch"));
      if (url === "/api/coach/remote/scenarios") {
        n += 1;
        return n === 2 ? Promise.reject(new TypeError("Failed to fetch")) : json({ scenarios: n === 1 ? [live] : [] });
      }
      if (url.startsWith("/api/coach/remote/scenarios")) return json({ tags: [], stages: [], items: [] });
      if (url.startsWith("/api/coach/remote/assignments")) return json({ assignments: [] });
      if (url === "/api/coach/remote/assignable-reps") return json({ members: [] });
      return json({}, 500);
    }));
    render(<TrainingManager />);
    fireEvent.click(await screen.findByRole("button", { name: "Retire" }));
    const line = await screen.findByText(/^The server did not answer, so the change may have gone through, and training could not be read again\. It waits until Try again reads training, so it is not done twice\./);
    // Held: Retire cannot be pressed again while training cannot be read (sweep 2026-12-25).
    expect((screen.getByRole("button", { name: "Retire" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(line.closest("[role=alert]") as HTMLElement).getByRole("button", { name: "Try again" }));
    const read = await screen.findByText("The server did not answer, but training read again shows the change went through.");
    expect(within(read.closest("p") as HTMLElement).queryByRole("button")).toBeNull();
    expect(screen.queryByText("Old one")).toBeNull();
  });
});
