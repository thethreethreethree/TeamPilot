// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * The Board's AI fields editor (0470; C-AI-09). Pinned: existing fields load with their ids, and are sent back with
 * them (so answers are kept); a new choice field sends its choices; Save is off until the list fits; changing a saved
 * field's type warns that it starts fresh; a refusal is shown in words.
 */
import { AiFieldsEditor } from "../AiFieldsEditor";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const stub = (fields: unknown, posts: Array<Record<string, unknown>>, reply: { status: number; body: unknown } = { status: 200, body: { ok: true } }) =>
  vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      posts.push(JSON.parse(String(init.body)));
      return new Response(JSON.stringify(reply.body), { status: reply.status });
    }
    return new Response(JSON.stringify({ available: true, fields }));
  }));

describe("AiFieldsEditor", () => {
  it("keeps saved ids and sends a new choice field with its choices", async () => {
    const posts: Array<Record<string, unknown>> = [];
    const onSaved = vi.fn();
    stub([{ id: "budget", name: "Budget", question: "Money?", type: "yes_no" }], posts);
    render(<AiFieldsEditor onSaved={onSaved} />);
    expect(((await screen.findByLabelText("Field 1 name")) as HTMLInputElement).value).toBe("Budget");
    fireEvent.click(screen.getByRole("button", { name: /Add a field/ }));
    fireEvent.change(screen.getByLabelText("Field 2 name"), { target: { value: "Size" } });
    fireEvent.change(screen.getByLabelText("Field 2 question"), { target: { value: "How big is the team?" } });
    fireEvent.change(screen.getByLabelText("Field 2 type"), { target: { value: "choice" } });
    const save = screen.getByRole("button", { name: "Save AI fields" }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Field 2 choices"), { target: { value: "Small, Large" } });
    expect(save.disabled).toBe(false);
    fireEvent.click(save);
    await waitFor(() => expect(posts.at(-1)).toEqual({ fields: [
      { id: "budget", name: "Budget", question: "Money?", type: "yes_no" },
      { name: "Size", question: "How big is the team?", type: "choice", options: ["Small", "Large"] },
    ] }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
  });
  it("warns when a saved field's type changes; shows a refusal in words", async () => {
    const posts: Array<Record<string, unknown>> = [];
    stub([{ id: "budget", name: "Budget", question: "Money?", type: "yes_no" }], posts, { status: 403, body: { error: "Only a manager or admin can change the AI fields." } });
    render(<AiFieldsEditor onSaved={() => {}} />);
    fireEvent.change(await screen.findByLabelText("Field 1 type"), { target: { value: "text" } });
    expect(screen.getByText(/starts this field fresh on every deal/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Save AI fields" }));
    expect(await screen.findByText("Only a manager or admin can change the AI fields.")).toBeTruthy();
  });
  it("two new fields don't count as one", async () => {
    stub(null, []);
    render(<AiFieldsEditor onSaved={() => {}} />);
    fireEvent.change(await screen.findByLabelText("Field 1 name"), { target: { value: "A" } });
    fireEvent.change(screen.getByLabelText("Field 1 question"), { target: { value: "q" } });
    fireEvent.click(screen.getByRole("button", { name: /Add a field/ }));
    fireEvent.change(screen.getByLabelText("Field 2 name"), { target: { value: "B" } });
    fireEvent.change(screen.getByLabelText("Field 2 question"), { target: { value: "q" } });
    expect((screen.getByRole("button", { name: "Save AI fields" }) as HTMLButtonElement).disabled).toBe(false);
  });
});
