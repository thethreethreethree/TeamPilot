// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { CallContacts } from "../CallContacts";

/** Who was on this call (0370). Pinned: people shown; taking one off posts linked:false; a 404 shows nothing; a failure says so. */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
function serve(status = 200) {
  const posts: unknown[] = [];
  vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      posts.push(JSON.parse(String(init.body)));
      return new Response(JSON.stringify({ ok: true }));
    }
    return new Response(JSON.stringify({ contacts: [{ id: "c1", name: "Dana Smith", title: "VP" }], accountId: "a1" }), { status });
  }));
  return posts;
}

describe("CallContacts", () => {
  it("shows who was on the call; taking someone off posts linked:false", async () => {
    const posts = serve();
    render(<CallContacts sessionId="s1" />);
    expect(await screen.findByText("Dana Smith")).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Dana Smith wasn't on this call"));
    await waitFor(() => expect(posts).toEqual([{ contactId: "c1", linked: false }]));
  });
  it("a call this person can't open (404) shows nothing; a failed read says so", async () => {
    serve(404);
    const { container } = render(<CallContacts sessionId="s1" />);
    await new Promise((r) => setTimeout(r, 0));
    expect(container.textContent).toBe("");
    cleanup();
    serve(500);
    render(<CallContacts sessionId="s1" />);
    expect(await screen.findByText(/Couldn.t load who was on this call/)).toBeTruthy();
  });
});

describe("CallContacts — a reload that fails (2026-12-24)", () => {
  it("after taking someone off, a failed reload keeps who is shown and says it may be out of date", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
      if (init?.method === "POST") return new Response(JSON.stringify({ ok: true }));
      reads += 1;
      return reads === 1 ? new Response(JSON.stringify({ contacts: [{ id: "c1", name: "Dana Smith", title: "VP" }], accountId: "a1" })) : new Response("{}", { status: 500 });
    }));
    render(<CallContacts sessionId="s1" />);
    expect(await screen.findByText("Dana Smith")).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Dana Smith wasn't on this call"));
    expect(await screen.findByText(/The last refresh did not finish/)).toBeTruthy();
    expect(screen.getByText("Dana Smith")).toBeTruthy();
    expect(screen.queryByText(/Couldn.t load who was on this call/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/It still did not load/)).toBeTruthy();
  });
});

describe("CallContacts — suggestion from the customer's name (E33)", () => {
  const serveS = () => {
    const posts: unknown[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        posts.push(JSON.parse(String(init.body)));
        return new Response(JSON.stringify({ ok: true }));
      }
      return new Response(JSON.stringify({ contacts: [], accountId: "a1", suggested: { id: "c1", name: "Dana Lee", title: "VP", speakerName: "Dana" } }));
    }));
    return posts;
  };
  it("asks, and Yes links them like a pick", async () => {
    const posts = serveS();
    render(<CallContacts sessionId="s1" />);
    expect(await screen.findByText(/The customer is named “Dana” — is that Dana Lee · VP\?/)).toBeTruthy();
    fireEvent.click(screen.getByText("Yes, they were on it"));
    await waitFor(() => expect(posts).toEqual([{ contactId: "c1", linked: true }]));
  });
  it("Not them hides the question at once and saves them as not on the call (never linked)", async () => {
    const posts = serveS();
    render(<CallContacts sessionId="s1" />);
    fireEvent.click(await screen.findByText("Not them"));
    expect(screen.queryByText(/is that Dana Lee/)).toBeNull();
    await waitFor(() => expect(posts).toEqual([{ contactId: "c1", linked: false }]));
    // the reload still offers c1 here (the mock server doesn't apply the save); the screen keeps it hidden
    expect(screen.queryByText(/is that Dana Lee/)).toBeNull();
  });
});
