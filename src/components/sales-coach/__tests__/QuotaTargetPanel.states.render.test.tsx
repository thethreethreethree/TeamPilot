// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";

/**
 * The quota target panel says what happened (2026-12-24): a failed read showed an empty box that read as "no target
 * set", and a save with no answer had no catch and said nothing.
 */
const toasts = vi.hoisted(() => ({ error: [] as Array<[string, string | undefined]> }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ success: vi.fn(), error: (t: string, d?: string) => toasts.error.push([t, d]), info: vi.fn() }) }));

import { QuotaTargetPanel } from "../QuotaTargetPanel";

const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 20)); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); toasts.error.length = 0; });

describe("quota target panel", () => {
  it("a failed read says so with Try again instead of an empty box, and Try again reads it", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async () => (++reads === 1 ? new Response("{}", { status: 500 }) : new Response(JSON.stringify({ target: 10 }), { status: 200 }))));
    render(<QuotaTargetPanel />);
    await settle();
    expect(screen.getByText("Couldn't load the current target.")).toBeTruthy();
    expect(screen.queryByLabelText("Deals / month")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
    await settle();
    expect((screen.getByLabelText("Deals / month") as HTMLInputElement).value).toBe("10");
  });

  it("no answer to the read is said the same way", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
    render(<QuotaTargetPanel />);
    await settle();
    expect(screen.getByText("Couldn't load the current target.")).toBeTruthy();
  });

  it("a save with no answer says it may not have saved, and keeps the number", async () => {
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
      if (init?.method === "PATCH") throw new TypeError("Failed to fetch");
      return new Response(JSON.stringify({ target: null }), { status: 200 });
    }));
    render(<QuotaTargetPanel />);
    await settle();
    fireEvent.change(screen.getByLabelText("Deals / month"), { target: { value: "12" } });
    fireEvent.click(screen.getByRole("button", { name: /Save/ }));
    await settle();
    expect(toasts.error).toContainEqual(["Couldn't save", "The server could not be reached, so the target may not have saved. Save again."]);
    expect((screen.getByLabelText("Deals / month") as HTMLInputElement).value).toBe("12");
  });
});
