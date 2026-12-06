// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { PromptLibrary } from "../PromptLibrary";

/**
 * E31 (Gong F27.8 skills): the call box's library lists the company's saved instructions under "Your company"; picking
 * one fills the box (never sends). A failed read says so and retries on reopen; the pipeline box never asks for them.
 */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const serve = (res: () => Response) => {
  const f = vi.fn(async () => res());
  vi.stubGlobal("fetch", f);
  return f;
};

describe("Prompt library — your company's prompts", () => {
  it("allowed: lists them on open and picking one fills the box", async () => {
    serve(() => new Response(JSON.stringify({ agents: [{ id: "a1", name: "Risks raised", instruction: "List every risk the customer raised." }] })));
    const onPick = vi.fn();
    render(<PromptLibrary scope="call" onPick={onPick} />);
    fireEvent.click(screen.getByText("Prompt library"));
    expect(await screen.findByText("Your company")).toBeTruthy();
    fireEvent.click(screen.getByText("Risks raised"));
    expect(onPick).toHaveBeenCalledWith("List every risk the customer raised.");
    expect(screen.queryByText("Your company")).toBeNull();
  });
  it("none saved: no empty group", async () => {
    const f = serve(() => new Response(JSON.stringify({ agents: [] })));
    render(<PromptLibrary scope="call" onPick={() => {}} />);
    fireEvent.click(screen.getByText("Prompt library"));
    await waitFor(() => expect(f).toHaveBeenCalled());
    expect(screen.queryByText("Your company")).toBeNull();
    expect(screen.getByText("Coach me")).toBeTruthy();
  });
  it("refused to look empty: a failed read is said, and reopening retries", async () => {
    let ok = false;
    const f = serve(() => (ok ? new Response(JSON.stringify({ agents: [{ id: "a1", name: "Risks raised", instruction: "x".repeat(20) }] })) : new Response("{}", { status: 500 })));
    render(<PromptLibrary scope="call" onPick={() => {}} />);
    fireEvent.click(screen.getByText("Prompt library"));
    expect(await screen.findByText(/Couldn't load your company's prompts/)).toBeTruthy();
    ok = true;
    fireEvent.click(screen.getByText("Prompt library"));
    fireEvent.click(screen.getByText("Prompt library"));
    expect(await screen.findByText("Risks raised")).toBeTruthy();
    expect(f).toHaveBeenCalledTimes(2);
  });
  it("the pipeline box never asks for them", async () => {
    const f = serve(() => new Response(JSON.stringify({ agents: [] })));
    render(<PromptLibrary scope="pipeline" onPick={() => {}} />);
    fireEvent.click(screen.getByText("Prompt library"));
    expect(screen.getByText("This week")).toBeTruthy();
    expect(f).not.toHaveBeenCalled();
  });
});
