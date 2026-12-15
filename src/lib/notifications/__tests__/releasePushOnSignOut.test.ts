// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { releasePushOnSignOut } from "../releasePushOnSignOut";

/** Review 2026-12-15: signing out lets go of this browser's push subscription, server row first, then locally. */
const order: string[] = [];
function install(sub: { unsubscribe: () => Promise<boolean>; toJSON: () => { endpoint?: string } } | null) {
  Object.defineProperty(window, "PushManager", { value: function PushManager() {}, configurable: true });
  Object.defineProperty(navigator, "serviceWorker", {
    value: { getRegistration: async () => ({ pushManager: { getSubscription: async () => sub } }) },
    configurable: true,
  });
}
afterEach(() => {
  order.length = 0;
  vi.unstubAllGlobals();
});

describe("releasePushOnSignOut", () => {
  it("deletes the server row for this endpoint, then unsubscribes the browser", async () => {
    install({ toJSON: () => ({ endpoint: "https://push.example/e1" }), unsubscribe: async () => { order.push("unsubscribe"); return true; } });
    const f = vi.fn(async (_u: string, init: RequestInit) => { order.push(`${init.method} ${JSON.parse(String(init.body)).endpoint}`); return new Response("{}"); });
    vi.stubGlobal("fetch", f);
    await releasePushOnSignOut();
    expect(order).toEqual(["DELETE https://push.example/e1", "unsubscribe"]);
  });
  it("still unsubscribes the browser when the server can't be reached", async () => {
    install({ toJSON: () => ({ endpoint: "https://push.example/e1" }), unsubscribe: async () => { order.push("unsubscribe"); return true; } });
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
    await releasePushOnSignOut();
    expect(order).toEqual(["unsubscribe"]);
  });
  it("no subscription is nothing to do", async () => {
    install(null);
    const f = vi.fn();
    vi.stubGlobal("fetch", f);
    await releasePushOnSignOut();
    expect(f).not.toHaveBeenCalled();
  });
  it("never holds up a sign-out", async () => {
    Object.defineProperty(window, "PushManager", { value: function PushManager() {}, configurable: true });
    Object.defineProperty(navigator, "serviceWorker", { value: { getRegistration: () => new Promise(() => {}) }, configurable: true });
    const t = Date.now();
    await releasePushOnSignOut(50);
    expect(Date.now() - t).toBeLessThan(1000);
  });
});
