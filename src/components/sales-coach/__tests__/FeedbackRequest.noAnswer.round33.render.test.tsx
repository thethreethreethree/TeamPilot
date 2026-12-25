// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { FeedbackRequest } from "../FeedbackRequest";

/**
 * Supervisor round 31: a feedback request with no answer said it may have been sent, with Send live, so one press
 * asked the manager twice. The requests are now read again: a new one there means it went in; a read that shows none
 * offers Send request again anyway; a failed read holds Send behind a Try again that only reads (sweep 2026-12-25: the
 * only way out was to change the note or the manager).
 */
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const chain = [{ id: "mgr1", name: "Mo" }];
const open = { id: "r1", createdAt: "2026-12-06T10:00:00Z", message: "Price talk", toNamedManager: true, recipientId: "mgr1", open: true };

function serve(after: "landed" | "absent" | "fail", then: "landed" | "absent" | "fail" = after) {
  const st = { posts: 0, reads: 0 };
  vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
    if (init?.method === "POST") { st.posts += 1; throw new TypeError("Failed to fetch"); }
    if (st.posts === 0) return new Response(JSON.stringify({ available: true, mine: true, requests: [], askable: chain }));
    st.reads += 1;
    const now = st.reads <= 2 ? after : then;
    if (now === "fail") return new Response("{}", { status: 500 });
    if (now === "absent") return new Response(JSON.stringify({ available: true, mine: true, requests: [], askable: chain }));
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
    expect(screen.getByRole("status").textContent).toBe("The server did not answer, but the request was sent.");
  });

  it("not there: says so and Send request again anyway sends the same note", async () => {
    const st = serve("absent");
    await ask();
    expect((await screen.findByRole("alert")).textContent).toBe(
      "The server did not answer, and the requests read again do not show this one, so it probably was not sent. Press Send request again anyway to send it.",
    );
    fireEvent.click(screen.getByRole("button", { name: "Send request again anyway" }));
    await waitFor(() => expect(st.posts).toBe(2));
    expect((screen.getByLabelText(/What would you like feedback on/) as HTMLTextAreaElement).value).toBe("Price talk");
  });

  it("the list cannot be read again: holds Send; Try again only reads, says a second failure, then settles", async () => {
    const st = serve("fail", "absent");
    await ask();
    const FAILED = "The server did not answer, so the request may have been sent, and the requests could not be read again. Send request waits until Try again reads them, so your manager is not asked twice.";
    expect(await screen.findByText(FAILED)).toBeTruthy();
    expect((screen.getByRole("button", { name: /send request/i }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(FAILED + " It still did not load.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/probably was not sent/)).toBeTruthy();
    expect(st.posts).toBe(1);
  });

  it("an earlier request with the same note is not this press", async () => {
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
      if (init?.method === "POST") throw new TypeError("Failed to fetch");
      return new Response(JSON.stringify({ available: true, mine: true, requests: [{ ...open, open: false }], askable: chain }));
    }));
    render(<FeedbackRequest sessionId="s1" />);
    fireEvent.click(await screen.findByRole("button", { name: /ask for feedback again/i }));
    fireEvent.change(screen.getByLabelText(/What would you like feedback on/), { target: { value: "Price talk" } });
    fireEvent.click(screen.getByRole("button", { name: /send request/i }));
    expect(await screen.findByText(/probably was not sent/)).toBeTruthy();
  });

  // Cross-exam round 34 survivor (FR cutOffIsUnknown): a 200 whose body was cut off carries no request. It was sent, so
  // the form closes and the requests are read again to show it; it is never offered again (sweep 2026-12-25).
  it("a 200 cut off in transit: the form closes and the requests are read again", async () => {
    const st = { posts: 0 };
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
      if (init?.method === "POST") { st.posts += 1; return new Response("", { status: 200 }); }
      if (st.posts === 0) return new Response(JSON.stringify({ available: true, mine: true, requests: [], askable: chain }));
      return new Response(JSON.stringify({ available: true, mine: true, requests: [], askable: chain }));
    }));
    await ask();
    await waitFor(() => expect(screen.queryByLabelText(/What would you like feedback on/)).toBeNull());
    expect(screen.queryByRole("alert")).toBeNull();
    expect(st.posts).toBe(1);
  });
});
