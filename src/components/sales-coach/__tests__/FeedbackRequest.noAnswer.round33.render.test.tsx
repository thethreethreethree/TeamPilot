// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { FeedbackRequest } from "../FeedbackRequest";

/**
 * Supervisor round 31: a feedback request with no answer said it may have been sent, with Send live, so one press
 * asked the manager twice. The requests are now read again: a new one there means it went in; otherwise Send waits
 * until the note or the manager changes.
 */
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const chain = [{ id: "mgr1", name: "Mo" }];
const open = { id: "r1", createdAt: "2026-12-06T10:00:00Z", message: "Price talk", toNamedManager: true, recipientId: "mgr1", open: true };

function serve(after: "landed" | "absent" | "fail") {
  const st = { posts: 0 };
  vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
    if (init?.method === "POST") { st.posts += 1; throw new TypeError("Failed to fetch"); }
    if (st.posts === 0) return new Response(JSON.stringify({ available: true, mine: true, requests: [], askable: chain }));
    if (after === "fail") return new Response("{}", { status: 500 });
    return new Response(JSON.stringify({ available: true, mine: true, requests: after === "landed" ? [open] : [], askable: chain }));
  }));
  return st;
}

async function ask() {
  render(<FeedbackRequest sessionId="s1" />);
  fireEvent.click(await screen.findByRole("button", { name: /request feedback/i }));
  fireEvent.change(screen.getByLabelText(/What would you like feedback on/), { target: { value: "Price talk" } });
  fireEvent.click(screen.getByRole("button", { name: /send request/i }));
}

describe("FeedbackRequest: a request with no answer", () => {
  it("found in the requests read again: shown as sent, nothing held", async () => {
    serve("landed");
    await ask();
    await waitFor(() => expect(screen.getByText(/waiting on/i)).toBeTruthy());
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("not there: says so and Send waits until the note changes", async () => {
    const st = serve("absent");
    await ask();
    expect((await screen.findByRole("alert")).textContent).toMatch(/not in the list yet\. Change the note or the manager/);
    const send = screen.getByRole("button", { name: /send request/i }) as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    fireEvent.click(send);
    expect(st.posts).toBe(1);
    fireEvent.change(screen.getByLabelText(/What would you like feedback on/), { target: { value: "Price talk at 4:10" } });
    expect(send.disabled).toBe(false);
  });

  it("the list cannot be read again: says it may have been sent and holds Send", async () => {
    serve("fail");
    await ask();
    expect((await screen.findByRole("alert")).textContent).toMatch(/may have been sent, and the list could not be read again/);
    expect((screen.getByRole("button", { name: /send request/i }) as HTMLButtonElement).disabled).toBe(true);
  });

  // Cross-exam round 34 survivor (FR cutOffIsUnknown): a 200 whose body was cut off carries no request, so it is
  // settled from the list like no answer, never shown as sent with nothing in it.
  it("a 200 cut off in transit: settled from the requests read again", async () => {
    const st = { posts: 0 };
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
      if (init?.method === "POST") { st.posts += 1; return new Response("", { status: 200 }); }
      if (st.posts === 0) return new Response(JSON.stringify({ available: true, mine: true, requests: [], askable: chain }));
      return new Response(JSON.stringify({ available: true, mine: true, requests: [], askable: chain }));
    }));
    await ask();
    expect((await screen.findByRole("alert")).textContent).toMatch(/not in the list yet\. Change the note or the manager/);
    expect((screen.getByRole("button", { name: /send request/i }) as HTMLButtonElement).disabled).toBe(true);
    expect(st.posts).toBe(1);
  });
});
