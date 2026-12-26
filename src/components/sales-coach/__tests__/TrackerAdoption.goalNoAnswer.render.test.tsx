// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { TrackerAdoption } from "../TrackerAdoption";

/**
 * A goal save that got no answer (sweep 2026-12-26). Goals are appended and the newest wins, so the line says the goal
 * may have been saved and that saving again is safe, and the typed percentage stays. It said "Couldn't reach the server."
 */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const READ = { calls: 10, said: 3, rate: 0.3, since: "2026-11-14", days: 90, reps: [], weeks: [], awaitingAnalysis: 0, goal: null, goalStatus: null, canSetGoal: true };
const SENTENCE = "The server did not answer, so the goal may or may not have been saved. Saving it again is safe.";

function serve(put: () => Promise<unknown>) {
  vi.stubGlobal("fetch", vi.fn((_u: string, init?: { method?: string }) => (init?.method === "PUT" ? put() : Promise.resolve({ ok: true, json: async () => READ }))));
}
async function setGoal() {
  render(<TrackerAdoption trackerId="t1" />);
  fireEvent.click(await screen.findByRole("button", { name: "Set a goal" }));
  fireEvent.change(screen.getByLabelText("Goal percentage"), { target: { value: "75" } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
}

describe("TrackerAdoption — a goal save with no answer", () => {
  it("the request never answered: the sentence, and the typed goal stays", async () => {
    serve(() => Promise.reject(new TypeError("Failed to fetch")));
    await setGoal();
    expect((await screen.findByRole("alert")).textContent).toBe(SENTENCE);
    expect((screen.getByLabelText("Goal percentage") as HTMLInputElement).value).toBe("75");
  });
  it("a gateway page with no sentence says the same", async () => {
    serve(() => Promise.resolve({ ok: false, status: 504, json: async () => { throw new SyntaxError("html"); } }));
    await setGoal();
    expect((await screen.findByRole("alert")).textContent).toBe(SENTENCE);
  });
  it("the route's refusal in words is shown as it is", async () => {
    serve(() => Promise.resolve({ ok: false, status: 503, json: async () => ({ error: "Goals are not available on this account yet." }) }));
    await setGoal();
    expect((await screen.findByRole("alert")).textContent).toBe("Goals are not available on this account yet.");
  });
});
