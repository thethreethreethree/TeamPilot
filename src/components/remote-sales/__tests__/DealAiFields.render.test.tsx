// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * The deal panel's AI fields (0470; C-AI-09). Pinned: a person's value shows plainly, the AI's answer is marked as from
 * the calls with links to its lines; "Fill from calls" says what it read; a value is posted in the field's type; the
 * validate button shows only for a set value and a person who may validate; no list says where a manager sets it up.
 */
import { DealAiFields } from "../DealAiFields";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const FIELDS = [
  { id: "budget", name: "Budget", question: "Has budget been confirmed?", type: "yes_no" },
  { id: "seats", name: "Seats", question: "How many seats?", type: "number" },
];
const stub = (get: unknown, posts: Array<Record<string, unknown>>, postReply: unknown = { ok: true }) =>
  vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      posts.push(JSON.parse(String(init.body)));
      return new Response(JSON.stringify(postReply));
    }
    return new Response(JSON.stringify(get));
  }));

describe("DealAiFields", () => {
  it("shows a person's value and the AI's answer with its lines; fills and reports", async () => {
    const posts: Array<Record<string, unknown>> = [];
    stub({ available: true, canValidate: true, fields: FIELDS, values: [
      { fieldId: "budget", state: "ai_found", value: null, ai: { value: { yes: true }, cites: [{ sessionId: "s1", seq: 4, atMs: 65000 }] }, validatedBy: null, at: "x" },
      { fieldId: "seats", state: "noted", value: { number: 40 }, ai: null, validatedBy: null, at: "x" },
    ] }, posts, { ok: true, found: 1, of: 2, calls: 3 });
    render(<DealAiFields dealId="d1" />);
    expect(await screen.findByText("(from the calls)")).toBeTruthy();
    expect(screen.getByText("40")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Budget/ }));
    expect(screen.getByRole("link", { name: "line 4 · 1:05" }).getAttribute("href")).toBe("/dashboard/remote-sales/calls/s1?t=65");
    expect(screen.queryByRole("button", { name: "Validate" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Save value" }));
    await waitFor(() => expect(posts.at(-1)).toEqual({ action: "write", fieldId: "budget", value: true }));
    fireEvent.click(screen.getByRole("button", { name: /Fill from calls/ }));
    expect(await screen.findByText("Read 3 calls: answers for 1 of 2 fields.")).toBeTruthy();
  });
  it("a set value can be validated by someone who may; a number is posted as a number", async () => {
    const posts: Array<Record<string, unknown>> = [];
    stub({ available: true, canValidate: true, fields: FIELDS, values: [{ fieldId: "seats", state: "noted", value: { number: 40 }, ai: null, validatedBy: null, at: "x" }] }, posts);
    render(<DealAiFields dealId="d1" />);
    fireEvent.click(await screen.findByRole("button", { name: /Seats/ }));
    fireEvent.click(screen.getByRole("button", { name: "Validate" }));
    await waitFor(() => expect(posts.at(-1)).toEqual({ action: "validate", fieldId: "seats" }));
    fireEvent.change(screen.getByLabelText("Value for Seats"), { target: { value: "55" } });
    fireEvent.click(screen.getByRole("button", { name: "Save value" }));
    await waitFor(() => expect(posts.at(-1)).toEqual({ action: "write", fieldId: "seats", value: 55 }));
  });
  it("no list yet says where a manager sets it up; unavailable shows nothing", async () => {
    stub({ available: true, fields: null, values: [] }, []);
    render(<DealAiFields dealId="d1" />);
    expect(await screen.findByText(/on the Board, under AI fields/)).toBeTruthy();
    cleanup();
    stub({ available: false }, []);
    const { container } = render(<DealAiFields dealId="d1" />);
    await waitFor(() => expect(container.textContent).toBe(""));
  });
  it("a write refused because the field changed reads the fields again and says so, never to refresh the page", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
      if (init?.method === "POST") return new Response(JSON.stringify({ error: "That field changed since you opened it.", changed: true }), { status: 403 });
      reads += 1;
      const seats = reads === 1 ? { number: 40 } : { number: 70 };
      return new Response(JSON.stringify({ available: true, canValidate: true, fields: FIELDS, values: [{ fieldId: "seats", state: "noted", value: seats, ai: null, validatedBy: null, at: "x" }] }));
    }));
    render(<DealAiFields dealId="d1" />);
    fireEvent.click(await screen.findByRole("button", { name: /Seats/ }));
    fireEvent.change(screen.getByLabelText("Value for Seats"), { target: { value: "55" } });
    fireEvent.click(screen.getByRole("button", { name: "Save value" }));
    expect(await screen.findByText("That field changed since you opened it. What it holds now is shown.")).toBeTruthy();
    expect(await screen.findByText("70")).toBeTruthy();
    expect(reads).toBe(2);
    expect(screen.queryByText(/refresh/i)).toBeNull();
  });
});
