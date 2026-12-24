import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";

/**
 * The C.A.R.E extension signs in in its own small window and comes back (founder report 2026-12-24). Before, "Sign in"
 * opened a new tab and switched to it, which took the agent off the page the panel lives on. Now the worker opens a
 * popup window, remembers which tab asked, and when the connect page hands the sign-in over it closes that window and
 * puts the agent back on their tab. Loads the real extension/background.js with a stubbed `chrome`.
 */
type Listener = (...a: unknown[]) => unknown;
function load(opts: { popupFails?: boolean; dir?: string } = {}) {
  const src = readFileSync(join(process.cwd(), opts.dir ?? "extension", "background.js"), "utf8");
  const calls: Array<[string, unknown]> = [];
  const local: Record<string, unknown> = { apiBase: "https://elostate.com" };
  const session: Record<string, unknown> = {};
  let onMessage: Listener = () => {};
  let onExternal: Listener = () => {};
  const removed: { window: Listener[]; tab: Listener[] } = { window: [], tab: [] };
  const openWindows = new Set<number>();
  const area = (o: Record<string, unknown>) => ({
    get: async (k: string | string[]) => Object.fromEntries(([] as string[]).concat(k).filter((x) => x in o).map((x) => [x, o[x]])),
    set: async (v: Record<string, unknown>) => void Object.assign(o, v),
    remove: async (k: string | string[]) => void ([] as string[]).concat(k).forEach((x) => delete o[x]),
  });
  const noop = { addListener: () => {} };
  const localArea = area(local);
  const chrome = {
    storage: {
      local: {
        ...localArea,
        get: (k: string | string[], cb?: (v: Record<string, unknown>) => void) => {
          const p = localArea.get(k);
          if (cb) void p.then(cb);
          return p;
        },
        set: (v: Record<string, unknown>, cb?: () => void) => {
          const p = localArea.set(v);
          if (cb) void p.then(cb);
          return p;
        },
      },
      session: area(session),
      onChanged: noop,
    },
    action: { onClicked: noop, setBadgeText: () => {}, setBadgeBackgroundColor: () => {} },
    runtime: {
      id: "extid",
      onMessage: { addListener: (l: Listener) => (onMessage = l) },
      onMessageExternal: { addListener: (l: Listener) => (onExternal = l) },
      onConnect: noop,
      getURL: (p: string) => p,
    },
    windows: {
      create: async (o: unknown) => {
        calls.push(["windows.create", o]);
        if (opts.popupFails) throw new Error("no popups");
        openWindows.add(77);
        return { id: 77 };
      },
      get: async (id: number) => {
        if (!openWindows.has(id)) throw new Error("No window with id");
        return { id };
      },
      onRemoved: { addListener: (l: Listener) => removed.window.push(l) },
      remove: async (id: unknown) => void calls.push(["windows.remove", id]),
      update: async (id: unknown, o: unknown) => void calls.push(["windows.update", [id, o]]),
    },
    tabs: {
      create: async (o: unknown) => {
        calls.push(["tabs.create", o]);
        return { id: 9 };
      },
      remove: async (id: unknown) => void calls.push(["tabs.remove", id]),
      update: async (id: unknown, o: unknown) => void calls.push(["tabs.update", [id, o]]),
      get: async (id: unknown) => ({ id, windowId: 3 }),
      onRemoved: { addListener: (l: Listener) => removed.tab.push(l) },
    },
    scripting: {},
  };
  const ctx: Record<string, unknown> = { chrome, fetch: async () => ({}), console, setTimeout };
  vm.createContext(ctx);
  vm.runInContext(src, ctx);
  const closeWindow = (id: number) => {
    openWindows.delete(id);
    for (const l of removed.window) l(id);
  };
  return { calls, session, local, closeWindow, ask: (m: unknown, sender: unknown) => onMessage(m, sender, () => {}), external: (m: unknown) => onExternal(m, {}, () => {}) };
}
const settle = (ms = 0) => new Promise((r) => setTimeout(r, ms));

describe("C.A.R.E extension: sign in in a small window, then back to the tab", () => {
  it("opens a popup window over the page, not a tab, and closes it once connected", async () => {
    const w = load();
    w.ask({ type: "open-connect" }, { tab: { id: 5, windowId: 3 } });
    await settle(10);
    expect(w.calls[0]).toEqual(["windows.create", { url: "https://elostate.com/extension/connect?ext=extid", type: "popup", width: 480, height: 720, focused: true }]);
    expect(w.calls.some(([c]) => c === "tabs.create")).toBe(false);
    expect(w.session.careConnectWindow).toEqual({ connectWindowId: 77, fromTabId: 5 });

    w.external({ type: "care-connect", token: "tok", refreshToken: "ref" });
    await settle(700);
    const after = w.calls.slice(1);
    // The sign-in window (77) is closed, never the agent's own window (3), which is focused again.
    expect(after).toContainEqual(["windows.remove", 77]);
    expect(after.some(([c, id]) => c === "windows.remove" && id === 3)).toBe(false);
    expect(after).toContainEqual(["tabs.update", [5, { active: true }]]);
    expect(after).toContainEqual(["windows.update", [3, { focused: true }]]);
    expect(w.session.careConnectWindow).toBeUndefined();
  });

  it("no popup windows: a tab next to the page, closed once connected, and the agent is put back on their tab", async () => {
    const w = load({ popupFails: true });
    w.ask({ type: "open-connect" }, { tab: { id: 5, windowId: 3 } });
    await settle(10);
    expect(w.calls[1]).toEqual(["tabs.create", { url: "https://elostate.com/extension/connect?ext=extid", openerTabId: 5 }]);
    w.external({ type: "care-connect", token: "tok", refreshToken: null });
    await settle(700);
    expect(w.calls).toContainEqual(["tabs.remove", 9]);
    expect(w.calls).toContainEqual(["tabs.update", [5, { active: true }]]);
    expect(w.calls.some(([c]) => c === "windows.remove")).toBe(false);
  });

  it("a second press brings the open sign-in window forward instead of opening another, and returns to the tab that asked last", async () => {
    const w = load();
    w.ask({ type: "open-connect" }, { tab: { id: 5, windowId: 3 } });
    await settle(10);
    w.ask({ type: "open-connect" }, { tab: { id: 6, windowId: 3 } });
    await settle(10);
    expect(w.calls.filter(([c]) => c === "windows.create")).toHaveLength(1);
    expect(w.calls).toContainEqual(["windows.update", [77, { focused: true }]]);
    expect(w.session.careConnectWindow).toEqual({ connectWindowId: 77, fromTabId: 6 });
  });

  it("a sign-in window closed by the agent is forgotten: the next press opens a fresh one, and a later sign-in closes nothing", async () => {
    const w = load();
    w.ask({ type: "open-connect" }, { tab: { id: 5, windowId: 3 } });
    await settle(10);
    w.closeWindow(77);
    await settle(10);
    expect(w.session.careConnectWindow).toBeUndefined();
    w.external({ type: "care-connect", token: "tok", refreshToken: null });
    await settle(700);
    expect(w.calls.some(([c]) => c === "windows.remove")).toBe(false);
    w.ask({ type: "open-connect" }, { tab: { id: 5, windowId: 3 } });
    await settle(10);
    expect(w.calls.filter(([c]) => c === "windows.create")).toHaveLength(2);
  });

  it("a connect that this worker did not open closes nothing", async () => {
    const w = load();
    w.external({ type: "care-connect", token: "tok", refreshToken: null });
    await settle(700);
    expect(w.calls.some(([c]) => c === "windows.remove" || c === "tabs.remove")).toBe(false);
  });
});

describe("Sales Coach extension: the same small sign-in window", () => {
  it("opens a popup for the Sales connect page and closes only that window once connected", async () => {
    const w = load({ dir: "extension-sales" });
    w.ask({ type: "open-connect" }, { tab: { id: 5, windowId: 3 } });
    await settle(10);
    expect(w.calls[0]).toEqual(["windows.create", { url: "https://elostate.com/extension/connect?ext=extid&product=sales", type: "popup", width: 480, height: 720, focused: true }]);
    expect(w.session.salesConnectWindow).toEqual({ connectWindowId: 77, fromTabId: 5 });
    w.external({ type: "sales-connect", token: "tok", refreshToken: "ref" });
    await settle(700);
    expect(w.local.salesCoachToken).toBe("tok");
    expect(w.calls).toContainEqual(["windows.remove", 77]);
    expect(w.calls.some(([c, id]) => c === "windows.remove" && id === 3)).toBe(false);
    expect(w.calls).toContainEqual(["tabs.update", [5, { active: true }]]);
  });

  it("a second press brings the open sign-in window forward; closed by the rep, it is forgotten", async () => {
    const w = load({ dir: "extension-sales" });
    w.ask({ type: "open-connect" }, { tab: { id: 5, windowId: 3 } });
    await settle(10);
    w.ask({ type: "open-connect" }, { tab: { id: 6, windowId: 3 } });
    await settle(10);
    expect(w.calls.filter(([c]) => c === "windows.create")).toHaveLength(1);
    expect(w.session.salesConnectWindow).toEqual({ connectWindowId: 77, fromTabId: 6 });
    w.closeWindow(77);
    await settle(10);
    expect(w.session.salesConnectWindow).toBeUndefined();
  });
});
