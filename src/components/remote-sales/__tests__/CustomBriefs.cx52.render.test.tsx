// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { CustomBriefs, BRIEF_HOLD_SCOPE, briefHoldKey } from "../CustomBriefs";
import { keepRun } from "@/lib/http/heldRunStore";
import { markLost, startLostRun } from "@/lib/http/lostAnswer";

/**
 * Cross-exam round 52. The round-51 change lets template B's kept (stopped) hold replace the lost run in memory, which is
 * one variable shared by every template. Template A's own lost run (no answer, not stopped: kept only in memory, never in
 * sessionStorage) is then gone, and switching back to A offers its paid button again while that run may still be going.
 * Passes on 4f0d73a51; fails on 357c2525e.
 */
const ok = (body: unknown, status = 200) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) });
afterEach(() => {
  window.sessionStorage.clear();
  cleanup();
  vi.unstubAllGlobals();
});
const A = { id: "22222222-2222-4222-8222-222222222222", name: "Discovery", sections: [{ question: "Budget?", instructions: "" }] };
const B = { ...A, id: "33333333-3333-4333-8333-333333333333", name: "Pricing" };

describe("cx52: one template's lost run survives a visit to another template with a kept hold", () => {
  it("DEFECT: A, pressed with no answer, is still held after switching to B and back", async () => {
    keepRun(BRIEF_HOLD_SCOPE, briefHoldKey("s1", B.id), markLost(startLostRun(60), 504));
    let posts = 0;
    vi.stubGlobal("fetch", vi.fn((u: string, init?: { method?: string }) => {
      if (u.startsWith("/api/coach/remote/brief-templates")) return ok({ available: true, templates: [A, B] });
      if (init?.method === "POST") { posts += 1; return Promise.reject(new TypeError("Failed to fetch")); }
      return ok({ available: true, brief: null });
    }));
    render(<CustomBriefs sessionId="s1" />);
    const button = () => screen.getByRole("button", { name: /Answer from this call|Answer again anyway/ }) as HTMLButtonElement;
    await waitFor(() => expect(button().disabled).toBe(false));
    fireEvent.click(button());
    await waitFor(() => expect(posts).toBe(1));
    // A's run may still be going: held.
    await waitFor(() => expect(button().disabled).toBe(true));
    fireEvent.change(screen.getByLabelText("Brief template"), { target: { value: B.id } });
    // (On 357c2525e B shows its own stopped line here; on 4f0d73a51 it did not, the round-51 defect. Not asserted, so this
    // test isolates what happens to A.)
    await new Promise((r) => setTimeout(r, 50));
    fireEvent.change(screen.getByLabelText("Brief template"), { target: { value: A.id } });
    await new Promise((r) => setTimeout(r, 50));
    expect(button().disabled).toBe(true);
  });

  it("a run that loses its answer while another template is on screen is held when its own comes back", async () => {
    let reject: (e: Error) => void = () => {};
    vi.stubGlobal("fetch", vi.fn((u: string, init?: { method?: string }) => {
      if (u.startsWith("/api/coach/remote/brief-templates")) return ok({ available: true, templates: [A, B] });
      if (init?.method === "POST") return new Promise((_, rej) => { reject = rej; });
      return ok({ available: true, brief: null });
    }));
    render(<CustomBriefs sessionId="s1" />);
    const button = () => screen.getByRole("button", { name: /Answer from this call|Answer again anyway|Reading the call/ }) as HTMLButtonElement;
    await waitFor(() => expect(button().disabled).toBe(false));
    fireEvent.click(button());
    fireEvent.change(screen.getByLabelText("Brief template"), { target: { value: B.id } });
    reject(new TypeError("Failed to fetch"));
    await new Promise((r) => setTimeout(r, 50));
    await waitFor(() => expect(button().disabled).toBe(false));
    fireEvent.change(screen.getByLabelText("Brief template"), { target: { value: A.id } });
    await new Promise((r) => setTimeout(r, 50));
    expect(button().disabled).toBe(true);
  });
});
