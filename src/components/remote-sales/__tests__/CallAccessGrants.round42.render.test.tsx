// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";

/**
 * Review round 42: the access line's Try again, when its read failed again, left the same sentence, so nothing new was
 * announced; and a later press's answer could still carry the last line's Try again (C6).
 */
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useCurrentUserRole: () => "CEO", isCompanyAdminRole: () => true }));
import { CallAccessGrants } from "../CallAccessGrants";
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function serve(posts: Array<() => Promise<Response>>) {
  let reads = 0;
  let p = 0;
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
    if (!String(u).includes("/grants")) return new Response(JSON.stringify({ members: [{ id: "u2", full_name: "Sam Rep" }] }));
    if (init?.method === "POST") return posts[Math.min(p++, posts.length - 1)]!();
    reads += 1;
    return reads === 1 ? new Response(JSON.stringify({ grants: [] })) : new Response("{}", { status: 500 });
  }));
  return () => reads;
}
async function give() {
  await screen.findByRole("option", { name: "Sam Rep" });
  fireEvent.change(screen.getByLabelText("Teammate"), { target: { value: "u2" } });
  fireEvent.change(screen.getByLabelText("Reason"), { target: { value: "Shadowing" } });
  fireEvent.click(screen.getByRole("button", { name: "Give access" }));
}
const FAILED = /could not be read again\. Press Try again to read it\. Pressing again will not give access twice\./;

describe("CallAccessGrants (review round 42)", () => {
  it("D5: a Try again whose read fails again says it still did not load", async () => {
    const reads = serve([() => Promise.reject(new TypeError("Failed to fetch"))]);
    render(<CallAccessGrants sessionId="s1" />);
    await give();
    const line = await screen.findByText(FAILED);
    expect(line.textContent).not.toContain("It still did not load.");
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(reads()).toBe(3));
    await waitFor(() => expect(screen.getByText(FAILED).textContent).toContain("It still did not load."));
    expect(within(screen.getByText(FAILED)).getByRole("button", { name: "Try again" })).toBeTruthy();
  });

  it("C6: the next press's refusal carries no Try again from the last line", async () => {
    serve([
      () => Promise.reject(new TypeError("Failed to fetch")),
      async () => new Response(JSON.stringify({ error: "They already have access to this call." }), { status: 409 }),
    ]);
    render(<CallAccessGrants sessionId="s1" />);
    await give();
    await screen.findByText(FAILED);
    fireEvent.click(screen.getByRole("button", { name: "Give access" }));
    const refused = await screen.findByText("They already have access to this call.");
    expect(within(refused).queryByRole("button", { name: "Try again" })).toBeNull();
  });
});
