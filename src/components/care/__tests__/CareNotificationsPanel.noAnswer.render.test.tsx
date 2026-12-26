// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";

/**
 * The C.A.R.E notification toggle when the answer is lost (sweep 2026-12-26): the PATCH sets a value, so the toast says
 * it may or may not have been saved and that setting it again is safe, never "Couldn't reach the server". A refusal
 * with a sentence keeps the route's words.
 */
const toasts = vi.hoisted(() => ({ error: [] as Array<[string, string | undefined]> }));
vi.mock("@/components/ui/toast", () => ({
  useToast: () => ({ success: vi.fn(), error: (t: string, d?: string) => toasts.error.push([t, d]), info: vi.fn() }),
}));
import { CareNotificationsPanel } from "../CareNotificationsPanel";

const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 20)); });
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  toasts.error.length = 0;
});
const LINE = "The server did not answer, so the change may or may not have been saved. Setting it again is safe.";

async function toggleWith(patch: () => Promise<Response>) {
  const patches: unknown[] = [];
  vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
    if (init?.method === "PATCH") {
      patches.push(JSON.parse(String(init.body)));
      return patch();
    }
    return new Response(JSON.stringify({ customerReply: true }));
  }));
  render(<CareNotificationsPanel />);
  await settle();
  fireEvent.click(screen.getByRole("switch"));
  await settle();
  return patches;
}

describe("C.A.R.E notifications toggle", () => {
  it("no answer says the change may or may not have been saved, and the switch can be pressed again", async () => {
    const patches = await toggleWith(async () => { throw new TypeError("Failed to fetch"); });
    expect(toasts.error).toEqual([[LINE, undefined]]);
    expect(patches).toEqual([{ customerReply: false }]);
    expect((screen.getByRole("switch") as HTMLButtonElement).disabled).toBe(false);
  });

  it("a gateway page with no sentence says the same", async () => {
    await toggleWith(async () => new Response("<html>503</html>", { status: 503 }));
    expect(toasts.error).toEqual([[LINE, undefined]]);
  });

  it("a refusal with a sentence says the route's words", async () => {
    await toggleWith(async () => new Response(JSON.stringify({ error: "Saving this preference isn't available yet." }), { status: 409 }));
    expect(toasts.error).toEqual([["Couldn't save", "Saving this preference isn't available yet."]]);
  });
});
