// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { OnboardingStepsEditor } from "../OnboardingStepsEditor";

/** C-CS-08 (0541): managers edit the company's steps — loads on open, saves the trimmed lines, shows a refusal. */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const open = async () => {
  const d = screen.getByText("Onboarding steps").closest("details")!;
  d.open = true;
  fireEvent(d, new Event("toggle"));
  return (await screen.findByLabelText("Onboarding steps, one per line")) as HTMLTextAreaElement;
};

describe("OnboardingStepsEditor", () => {
  it("loads the steps on open and saves the edited list", async () => {
    const posted: unknown[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
      if (init?.method === "POST") return posted.push(JSON.parse(String(init.body))), new Response(JSON.stringify({ ok: true }));
      return new Response(JSON.stringify({ steps: ["Kickoff call", "Live"] }));
    }));
    const onSaved = vi.fn();
    render(<OnboardingStepsEditor onSaved={onSaved} />);
    const ta = await open();
    expect(ta.value).toBe("Kickoff call\nLive");
    fireEvent.change(ta, { target: { value: "Kickoff call\n  Training \n\nLive" } });
    fireEvent.click(screen.getByText("Save steps"));
    await waitFor(() => expect(posted).toEqual([{ steps: ["Kickoff call", "Training", "Live"] }]));
    expect(await screen.findByText(/Saved\./)).toBeTruthy();
    expect(onSaved).toHaveBeenCalledTimes(1);
  });
  it("shows the server's refusal", async () => {
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => (init?.method === "POST" ? new Response(JSON.stringify({ error: "Only managers can set the onboarding steps." }), { status: 403 }) : new Response(JSON.stringify({ steps: ["Live"] })))));
    const onSaved = vi.fn();
    render(<OnboardingStepsEditor onSaved={onSaved} />);
    await open();
    fireEvent.click(screen.getByText("Save steps"));
    expect(await screen.findByText("Only managers can set the onboarding steps.")).toBeTruthy();
    expect(onSaved).not.toHaveBeenCalled();
  });
  it("won't save more than 12 steps", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ steps: ["Live"] }))));
    render(<OnboardingStepsEditor />);
    const ta = await open();
    fireEvent.change(ta, { target: { value: Array.from({ length: 13 }, (_, i) => `Step ${i}`).join("\n") } });
    expect((screen.getByText("Save steps") as HTMLButtonElement).disabled).toBe(true);
  });

  it("a failed read offers Try again, which loads the steps (2026-12-24 sweep)", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async () => (++reads === 1 ? new Response("{}", { status: 500 }) : new Response(JSON.stringify({ steps: ["Kickoff call"] })))));
    render(<OnboardingStepsEditor />);
    fireEvent.click(screen.getByText(/onboarding steps/i, { selector: "summary, button" }));
    await screen.findByText(/Couldn.t load the onboarding steps/);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.queryByText(/Couldn.t load the onboarding steps/)).toBeNull());
    expect(reads).toBe(2);
  });
});
