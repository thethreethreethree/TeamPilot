// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

/**
 * Cross-exam round 25. The connect page now tells everyone it "opens in a small window that connects and closes
 * itself; the page you were on keeps what you typed", and on success "If this window is still open, close it and go
 * back to the panel: what you typed there is still in it". That is what the C.A.R.E and Sales workers do
 * (openConnectWindow + finishConnect). The Eloguard extension opens this page from its options page with
 * chrome.tabs.create (extension-eloguard/options.js, the `aion` action) and nothing closes it: there is no small window,
 * nothing closes itself, and Eloguard has no panel or typed text to go back to. The page shows the same sentences for
 * ?product=eloguard.
 */
vi.mock("@/lib/supabase/client", () => ({
  supabaseEnabled: true,
  createClient: () => ({ auth: { getSession: async () => ({ data: { session: { access_token: "acc-tok", refresh_token: "ref-tok" } } }) } }),
}));
import Page from "../page";
import { ELOGUARD_EXTENSION_ID } from "@/lib/eloguard/extensionId";

const sendMessage = vi.fn((_id: string, _msg: unknown, cb?: (r: { ok: boolean }) => void) => cb?.({ ok: true }));
beforeEach(() => {
  (window as unknown as { chrome: unknown }).chrome = { runtime: { sendMessage } };
  window.history.replaceState(null, "", `/extension/connect?product=eloguard&ext=${ELOGUARD_EXTENSION_ID}`);
  vi.stubGlobal("fetch", vi.fn(async () => ({ status: 204, ok: true })));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  delete (window as unknown as { chrome?: unknown }).chrome;
  window.history.replaceState(null, "", "/");
});

describe("Eloguard connect page wording", () => {
  it("does not promise a small window that closes itself (Eloguard opens a normal tab and never closes it)", async () => {
    render(<Page />);
    expect(await screen.findByText(/Connected/)).toBeTruthy();
    const text = document.body.textContent ?? "";
    expect(text).not.toMatch(/small window/);
    expect(text).not.toMatch(/closes itself/);
  });

  it("does not send the person back to a panel with typed text (Eloguard has neither)", async () => {
    render(<Page />);
    expect(await screen.findByText(/Connected/)).toBeTruthy();
    const text = document.body.textContent ?? "";
    expect(text).not.toMatch(/go back to the\s+panel/);
    expect(text).not.toMatch(/what you typed/);
  });
});
