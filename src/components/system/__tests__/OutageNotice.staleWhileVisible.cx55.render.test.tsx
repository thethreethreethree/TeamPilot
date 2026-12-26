// @vitest-environment jsdom
import { it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, act } from "@testing-library/react";
import { OutageNotice } from "../OutageNotice";

/**
 * cx55 finding F2: the notice is read on open and when the tab comes back, never while the tab stays open. The dashboard
 * layout does not remount on navigation, so a person who keeps working sees "Part of EloState is not working right now"
 * for hours after the part is back. FAILS today: after 30 minutes visible, still one read and the notice still shown.
 */
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("a notice shown while the tab stays open is checked again and clears once the part is back", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: false });
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
  const answers = [
    { backend: { supabase: { reachable: false } }, capabilities: { llmReady: true, email: true, webhooks: true } },
  ];
  const ok = { backend: { supabase: { reachable: true } }, capabilities: { llmReady: true, email: true, webhooks: true } };
  const f = vi.fn(async () => ({ ok: true, status: 200, json: async () => answers.shift() ?? ok }) as unknown as Response);
  vi.stubGlobal("fetch", f);
  render(<OutageNotice />);
  for (let i = 0; i < 5; i++) await act(async () => {});
  expect(screen.getByRole("status").textContent).toContain("Sign-in and your data");
  await act(async () => { await vi.advanceTimersByTimeAsync(30 * 60_000); });
  for (let i = 0; i < 5; i++) await act(async () => {});
  expect(f.mock.calls.length).toBeGreaterThan(1);
  expect(screen.queryByRole("status")).toBeNull();
});
