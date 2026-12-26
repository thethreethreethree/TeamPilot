// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { AvailabilityEditor } from "../AvailabilityEditor";

/**
 * An availability save that got no answer (sweep 2026-12-26). AVAILABILITY_SET replaces the employee's availability
 * wholesale, so the line says it may have been saved and that saving again is safe, and the days checked stay. It said
 * "Couldn't reach the server."
 */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const SENTENCE = "The server did not answer, so the availability may or may not have been saved. Saving it again is safe.";

async function save(post: () => Promise<unknown>) {
  vi.stubGlobal("fetch", vi.fn(post));
  const onSaved = vi.fn();
  render(<AvailabilityEditor employeeId="e1" initial={null} onSaved={onSaved} />);
  fireEvent.click(screen.getByLabelText("Mon"));
  fireEvent.click(screen.getByRole("button", { name: /Save availability/ }));
  return onSaved;
}

describe("AvailabilityEditor — a save with no answer", () => {
  it("the request never answered: the sentence, and the days checked stay", async () => {
    const onSaved = await save(() => Promise.reject(new TypeError("Failed to fetch")));
    expect((await screen.findByRole("alert")).textContent).toBe(SENTENCE);
    expect((screen.getByLabelText("Mon") as HTMLInputElement).checked).toBe(true);
    expect(onSaved).not.toHaveBeenCalled();
  });
  it("a gateway page with no sentence says the same", async () => {
    await save(() => Promise.resolve({ ok: false, status: 504, json: async () => { throw new SyntaxError("html"); } }));
    expect((await screen.findByRole("alert")).textContent).toBe(SENTENCE);
  });
  it("a refusal keeps its own words", async () => {
    await save(() => Promise.resolve({ ok: false, status: 403, json: async () => ({ error: "Only a manager can perform this action." }) }));
    expect((await screen.findByRole("alert")).textContent).toBe("Only a manager can set availability.");
  });
});
