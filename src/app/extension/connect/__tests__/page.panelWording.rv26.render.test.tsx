// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

/**
 * Cross-exam round 26, mutation survivor k4: the C.A.R.E / Sales intro ("it opens in a small window that connects and
 * closes itself; the page you were on keeps what you typed") could be replaced by anything with the suite green; only
 * the Eloguard side was held. This holds both sentences for the two panel extensions.
 * (harness copied from page.eloguardWording.rv25.render.test.tsx)
 */
vi.mock("@/lib/supabase/client", () => ({
  supabaseEnabled: true,
  createClient: () => ({ auth: { getSession: async () => ({ data: { session: { access_token: "acc-tok", refresh_token: "ref-tok" } } }) } }),
}));
import Page from "../page";

const sendMessage = vi.fn((_id: string, _msg: unknown, cb?: (r: { ok: boolean }) => void) => cb?.({ ok: true }));
beforeEach(() => {
  (window as unknown as { chrome: unknown }).chrome = { runtime: { sendMessage } };
  vi.stubGlobal("fetch", vi.fn(async () => ({ status: 204, ok: true })));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  delete (window as unknown as { chrome?: unknown }).chrome;
  window.history.replaceState(null, "", "/");
});

for (const [name, query] of [
  ["C.A.R.E", "?ext=abcdabcdabcdabcdabcdabcdabcdabcd"],
  ["Sales Coach", "?ext=salesidsalesidsalesidsalesidsale&product=sales"],
] as const) {
  describe(`${name} connect page wording`, () => {
    it("says the sign-in window connects and closes itself, and the page keeps what was typed", async () => {
      window.history.replaceState(null, "", `/extension/connect${query}`);
      render(<Page />);
      expect(await screen.findByText(/Connected/)).toBeTruthy();
      const text = (document.body.textContent ?? "").replace(/\s+/g, " ");
      expect(text).toContain("it opens in a small window that connects and closes itself; the page you were on keeps what you typed, as long as the same person signs in.");
      expect(text).toContain(`The ${name} extension is signed in. If this window is still open, close it and go back to the panel`);
      // A different person starts with an empty box: the panel clears the last person's text (cross-exam round 26).
      expect(text).toContain("If you signed in as the same person as before, what you typed there is still in it (a different person starts with an empty box).");
    });
  });
}
