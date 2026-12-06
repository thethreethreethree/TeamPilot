// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { OffDealFlows } from "../OffDealFlows";

/**
 * E39: the deal panel lists people taken off the deal who are still in an active or paused flow, with "Take out of
 * flow" — nothing else is shown, nothing happens without the click, and a failed read is said.
 */
const en = (o: Record<string, unknown>) => ({ enrolmentId: "e1", contactName: "Dana", flowName: "Intro", state: "active", offDealAt: "2026-12-05T09:00:00Z", ...o });
function serve(items: unknown[], opts: { getStatus?: number; postStatus?: number } = {}) {
  const posts: unknown[] = [];
  let list = items;
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      posts.push(JSON.parse(String(init.body)));
      if ((opts.postStatus ?? 200) !== 200) return new Response(JSON.stringify({ error: "That step can't be changed now." }), { status: opts.postStatus });
      list = [];
      return new Response(JSON.stringify({ ok: true }));
    }
    expect(u).toContain("prospectId=d1");
    return new Response(JSON.stringify({ items: list }), { status: opts.getStatus ?? 200 });
  }));
  return posts;
}
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("OffDealFlows (E39)", () => {
  it("lists only people taken off the deal whose flow is still running, and takes one out on click", async () => {
    const posts = serve([
      en({}),
      en({ enrolmentId: "e2", contactName: "Sam", state: "paused" }),
      en({ enrolmentId: "e3", contactName: "Lee", offDealAt: null }),
      en({ enrolmentId: "e4", contactName: "Kim", state: "finished" }),
    ]);
    render(<OffDealFlows dealId="d1" />);
    expect(await screen.findByText("Dana")).toBeTruthy();
    expect(screen.getByText("Sam")).toBeTruthy();
    expect(screen.getByText(/in Intro \(paused\)/)).toBeTruthy();
    expect(screen.queryByText("Lee")).toBeNull();
    expect(screen.queryByText("Kim")).toBeNull();
    expect(posts).toEqual([]);
    fireEvent.click(screen.getAllByText("Take out of flow")[0]!);
    await waitFor(() => expect(posts).toEqual([{ action: "step", enrolmentId: "e1", kind: "remove" }]));
    await waitFor(() => expect(screen.queryByText("Dana")).toBeNull());
  });
  it("shows nothing when no one taken off is still in a flow", async () => {
    serve([en({ offDealAt: null })]);
    const { container } = render(<OffDealFlows dealId="d1" />);
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(container.textContent).toBe("");
  });
  it("a failed read is said, never 'no one'; a refused take-out shows the server's reason", async () => {
    serve([], { getStatus: 500 });
    render(<OffDealFlows dealId="d1" />);
    expect(await screen.findByText(/Couldn.t check whether anyone taken off this deal is still in a flow/)).toBeTruthy();
    cleanup();
    serve([en({})], { postStatus: 409 });
    render(<OffDealFlows dealId="d1" />);
    fireEvent.click(await screen.findByText("Take out of flow"));
    expect(await screen.findByText("That step can't be changed now.")).toBeTruthy();
  });
});
