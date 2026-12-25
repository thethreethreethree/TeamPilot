// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { CallPipelineLink } from "../CallPipelineLink";

/**
 * Round 30 sweep: adding a call to the pipeline as a new prospect said "Couldn't add the call to your pipeline." when
 * the answer was lost, with Add still live, though the prospect may have been made; a second press made a second deal.
 * Now the link is read again: a landed add shows the deal, and only a read with no link says to try again.
 */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const UNLINKED = { remote: true, live: false, isOwner: true, label: "Betty – Acme", prospect: null, options: [], suggested: null };
const LINKED = { remote: true, live: false, isOwner: true, prospect: { id: "p9", name: "Betty – Acme", status: "open", stage: null, amount: null, closeDate: null } };

function serve(post: () => Promise<Response>, after: "linked" | "unlinked") {
  const seen = { posts: 0, reads: 0 };
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method === "POST") { seen.posts += 1; return post(); }
    seen.reads += 1;
    return new Response(JSON.stringify(seen.posts > 0 && after === "linked" ? LINKED : UNLINKED));
  }));
  return seen;
}

describe("CallPipelineLink: an add with no answer", () => {
  it.each([
    ["no answer", () => Promise.reject(new TypeError("Failed to fetch"))],
    ["a gateway page", () => Promise.resolve(new Response("<html>Bad gateway</html>", { status: 502 }))],
  ] as const)("%s that landed: the read shows the deal, no error, and Add is gone", async (_n, post) => {
    const onLinked = vi.fn();
    const seen = serve(post, "linked");
    render(<CallPipelineLink sessionId="s1" onLinked={onLinked} />);
    fireEvent.click(await screen.findByRole("button", { name: /Add to pipeline/ }));
    expect((await screen.findByRole("link")).textContent).toContain("Betty – Acme");
    expect(screen.queryByRole("button", { name: /Add to pipeline/ })).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(seen.reads).toBe(2);
    expect(onLinked).toHaveBeenCalledTimes(1);
  });

  it("no answer that did not land: the read shows no link, and it says to try again", async () => {
    const seen = serve(() => Promise.reject(new TypeError("Failed to fetch")), "unlinked");
    render(<CallPipelineLink sessionId="s1" />);
    fireEvent.click(await screen.findByRole("button", { name: /Add to pipeline/ }));
    expect(await screen.findByText("The server did not answer, and the call is not in your pipeline yet. Try again.")).toBeTruthy();
    await waitFor(() => expect(seen.reads).toBe(2));
  });

  it("a refusal shows the route's sentence without a second read", async () => {
    const seen = serve(() => Promise.resolve(new Response(JSON.stringify({ error: "That prospect is closed." }), { status: 409 })), "unlinked");
    render(<CallPipelineLink sessionId="s1" />);
    fireEvent.click(await screen.findByRole("button", { name: /Add to pipeline/ }));
    expect(await screen.findByText("That prospect is closed.")).toBeTruthy();
    expect(seen.reads).toBe(1);
  });
});
