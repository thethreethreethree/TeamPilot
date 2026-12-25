import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";

/**
 * Eloguard "Leave this page" (extension-eloguard/background.js, the "leave" message). The worker used to take the
 * pending alert and record the choice BEFORE moving the tab. Both writes wait in the worker's one serial queue, behind
 * any console sync that is running, and the sync's fetch had no time limit. On a slow console the overlay closed but
 * the flagged page stayed open and usable until the sync finished (cross-exam round 24). The tab now leaves first, and
 * the console fetches stop after a time limit so the queue cannot hang.
 */
type Listener = (...a: unknown[]) => unknown;
/** A tab Chrome will not move: closed by the person, or a page the extension may not replace. */
const GONE_TAB = 99;
function loadWorker(fetchImpl: (url: string, init?: RequestInit) => Promise<unknown>) {
  const listeners: Record<string, Listener[]> = {};
  const updates: Array<{ tabId: number; url: string }> = [];
  const local: Record<string, unknown> = { alerts: [] };
  const session: Record<string, unknown> = {};
  const area = (store: Record<string, unknown>) => ({
    get: async (k: string | null) => (k === null ? { ...store } : { [k]: store[k] }),
    set: async (o: Record<string, unknown>) => void Object.assign(store, o),
  });
  const explicit: Record<string, unknown> = {
    "storage.local": area(local),
    "storage.session": area(session),
    "storage.managed": { get: async () => ({ consoleUrl: "https://console.test", consoleAnonKey: "anon", deviceToken: "dev" }) },
    "tabs.update": async (tabId: number, p: { url: string }) => {
      if (tabId === GONE_TAB) throw new Error("No tab with id: " + tabId);
      updates.push({ tabId, url: p.url });
    },
    "tabs.query": async () => [],
    "runtime.getURL": (p: string) => `chrome-extension://x/${p}`,
    "runtime.id": "x",
    "downloads.search": async () => [],
  };
  // Every other chrome.* name is a no-op function or a listener register.
  const ns = (path: string): unknown =>
    new Proxy(function () {}, {
      get(_t, key: string) {
        const p = path ? `${path}.${key}` : key;
        if (p in explicit) return explicit[p];
        if (key === "addListener") return (l: Listener) => void (listeners[path] ??= []).push(l);
        if (key === "then") return undefined;
        return ns(p);
      },
      apply: () => Promise.resolve(undefined),
    });
  const src = readFileSync(join(process.cwd(), "extension-eloguard", "background.js"), "utf8");
  const ctx = vm.createContext({
    chrome: ns(""), fetch: fetchImpl, console: { log() {}, warn() {}, error() {} },
    setTimeout, clearTimeout, setInterval, clearInterval, URL, URLSearchParams, crypto, AbortSignal, AbortController,
    TextEncoder, TextDecoder, structuredClone, Promise, Date, Math, JSON, queueMicrotask,
  });
  vm.runInContext(src, ctx);
  const send = (msg: unknown, tabId: number) =>
    new Promise((reply) => (listeners["runtime.onMessage"] ?? []).forEach((l) => l(msg, { tab: { id: tabId }, id: "x" }, reply)));
  return { send, updates, local };
}
const flush = () => new Promise((r) => setTimeout(r, 30));
const alert = { rule: "phish", severity: "high", platform: "web", domain: "bad.test", resolution: "left_page", note: "" };

describe("Eloguard: Leave this page while a console sync is stuck", () => {
  it("moves the tab at once, then records the choice", async () => {
    // The console never answers.
    const w = loadWorker(() => new Promise(() => {}));
    void w.send({ type: "leave", alert }, 7); // records, then starts a sync that hangs
    await flush();
    expect(w.updates).toEqual([{ tabId: 7, url: "chrome://newtab" }]);
    const answered = w.send({ type: "leave", alert }, 8); // a second flagged page, left while that sync is stuck
    await flush();
    expect(w.updates.map((u) => u.tabId)).toEqual([7, 8]);
    // The page hears "left" at once, so its no-answer fallback (about:blank) never races the new tab page.
    await expect(Promise.race([answered, flush().then(() => "no answer")])).resolves.toBe(true);
  });
  // Cross-exam round 27: a tab that could not be moved threw, so the page never heard back and the choice was lost.
  it("a tab that cannot be moved answers false, so the page leaves itself, and the choice is still recorded", async () => {
    const w = loadWorker(async () => ({ ok: true, json: async () => ({}) }));
    const answered = w.send({ type: "leave", alert }, GONE_TAB);
    await expect(Promise.race([answered, flush().then(() => "no answer")])).resolves.toBe(false);
    await flush();
    const alerts = (w.local.alerts ?? []) as Array<{ rule?: string; resolution?: string }>;
    expect(alerts.some((a) => a.rule === "phish" && a.resolution === "left_page")).toBe(true);
  });

  it("gives every console fetch a time limit, so the queue cannot hang", async () => {
    const inits: Array<RequestInit | undefined> = [];
    const w = loadWorker(async (_u, init) => { inits.push(init); return { ok: true, json: async () => ({}) }; });
    void w.send({ type: "leave", alert }, 7);
    await flush();
    expect(inits.length).toBeGreaterThan(0);
    for (const i of inits) expect(i?.signal).toBeInstanceOf(AbortSignal);
  });
});
