// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, waitFor } from "@testing-library/react";

/**
 * /extension/connect?product=eloguard (FRENDZ-GUARD-BUILD-PLAN docs 10, 2026-12-15): the session goes ONLY to the
 * pinned Eloguard id, as { type: "eloguard-connect", token, refreshToken }, and only after the server confirms the
 * user's company may use Eloguard. A refusal hands nothing over and shows no token.
 */
vi.mock("@/lib/supabase/client", () => ({
  supabaseEnabled: true,
  createClient: () => ({ auth: { getSession: async () => ({ data: { session: { access_token: "acc-tok", refresh_token: "ref-tok" } } }) } }),
}));
import Page from "../page";
import { ELOGUARD_EXTENSION_ID } from "@/lib/eloguard/extensionId";

const sendMessage = vi.fn((_id: string, _msg: unknown, cb?: (r: { ok: boolean }) => void) => cb?.({ ok: true }));
const heads: string[] = [];
const open = (ext: string, headStatus: number | "network") => {
  window.history.replaceState(null, "", `/extension/connect?product=eloguard&ext=${ext}`);
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: { method?: string }) => {
    heads.push(`${init?.method} ${url}`);
    if (headStatus === "network") throw new Error("offline");
    return { status: headStatus, ok: headStatus < 400 };
  }));
  render(<Page />);
};
beforeEach(() => {
  sendMessage.mockClear();
  heads.length = 0;
  (window as unknown as { chrome: unknown }).chrome = { runtime: { sendMessage } };
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  delete (window as unknown as { chrome?: unknown }).chrome;
  window.history.replaceState(null, "", "/");
});

describe("Eloguard connect", () => {
  it("an allowed user and the pinned id: both tokens are handed over with the Eloguard message", async () => {
    open(ELOGUARD_EXTENSION_ID, 204);
    expect(await screen.findByText(/Connected/)).toBeTruthy();
    expect(heads).toEqual(["HEAD /api/eloguard/download"]);
    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(sendMessage.mock.calls[0]![0]).toBe("pmkppiinkpicmkogmoconkhoilcgmmgb");
    expect(sendMessage.mock.calls[0]![1]).toEqual({ type: "eloguard-connect", token: "acc-tok", refreshToken: "ref-tok" });
  });

  it("an allowed user but an unpinned id: refused, nothing handed over, no token shown", async () => {
    open("aaaabbbbccccddddeeeeffffgggghhhh", 204);
    expect(await screen.findByText(/Extension not recognized/)).toBeTruthy();
    expect(sendMessage).not.toHaveBeenCalled();
    expect(screen.queryByLabelText("Your session token")).toBeNull();
  });

  it("a company without Eloguard: the page says so and hands nothing over, even to the pinned id", async () => {
    open(ELOGUARD_EXTENSION_ID, 403);
    expect(await screen.findByText(/isn.t set up for your company/)).toBeTruthy();
    expect(sendMessage).not.toHaveBeenCalled();
    expect(screen.queryByLabelText("Your session token")).toBeNull();
  });

  it("access that couldn't be checked is said as that, and still hands nothing over", async () => {
    open(ELOGUARD_EXTENSION_ID, "network");
    expect(await screen.findByText(/Couldn.t check your access/)).toBeTruthy();
    await waitFor(() => expect(sendMessage).not.toHaveBeenCalled());
    expect(screen.queryByLabelText("Your session token")).toBeNull();
  });

  it("the C.A.R.E connect is unchanged: no Eloguard access check", async () => {
    window.history.replaceState(null, "", "/extension/connect");
    vi.stubGlobal("fetch", vi.fn(async () => ({ status: 204, ok: true })));
    render(<Page />);
    expect(await screen.findByLabelText("Your session token")).toBeTruthy();
    expect(vi.mocked(fetch)).not.toHaveBeenCalled();
  });
});
