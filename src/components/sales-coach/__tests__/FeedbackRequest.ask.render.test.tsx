// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { FeedbackRequest } from "../FeedbackRequest";

/** Ask anyone above you (F16.1, 2026-12-06): the rep picks who; the direct manager is the default. */
const json = (body: unknown) => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body), text: () => Promise.resolve(JSON.stringify(body)) });
const chain = [{ id: "mgr1", name: "Mo" }, { id: "mgr2", name: "Di" }];
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("FeedbackRequest — who to ask", () => {
  it("allowed: with two managers above, the rep picks the higher one and the request names them", async () => {
    const f = vi.fn((_u: string, init?: { method?: string; body?: string }) =>
      init?.method === "POST"
        ? json({ request: { id: "r1", createdAt: "2026-12-06T10:00:00Z", message: null, toNamedManager: true, recipientId: "mgr2", open: true } })
        : json({ available: true, mine: true, requests: [], askable: chain }),
    );
    vi.stubGlobal("fetch", f);
    render(<FeedbackRequest sessionId="s1" />);
    fireEvent.click(await screen.findByRole("button", { name: /request feedback/i }));
    const ask = screen.getByLabelText("Ask") as HTMLSelectElement;
    expect(ask.value).toBe("mgr1"); // the direct manager by default
    expect(screen.getByRole("option", { name: "Mo (your manager)" })).toBeTruthy();
    fireEvent.change(ask, { target: { value: "mgr2" } });
    fireEvent.click(screen.getByRole("button", { name: /send request/i }));
    await waitFor(() => expect(screen.getByText(/waiting on/i).textContent).toContain("Di"));
    const sent = f.mock.calls.find(([, i]) => i?.method === "POST")![1]!;
    expect(JSON.parse(sent.body!)).toMatchObject({ recipientId: "mgr2" });
  });

  it("one manager (or an older server without the list): no picker, the request goes to the default", async () => {
    const f = vi.fn((_u: string, init?: { method?: string; body?: string }) =>
      init?.method === "POST"
        ? json({ request: { id: "r1", createdAt: "2026-12-06T10:00:00Z", message: null, toNamedManager: true, open: true } })
        : json({ available: true, mine: true, requests: [], askable: [chain[0]] }),
    );
    vi.stubGlobal("fetch", f);
    render(<FeedbackRequest sessionId="s1" />);
    fireEvent.click(await screen.findByRole("button", { name: /request feedback/i }));
    expect(screen.queryByLabelText("Ask")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /send request/i }));
    await waitFor(() => expect(f.mock.calls.some(([, i]) => i?.method === "POST")).toBe(true));
    const sent = f.mock.calls.find(([, i]) => i?.method === "POST")![1]!;
    expect(JSON.parse(sent.body!).recipientId).toBeUndefined();
  });
});
