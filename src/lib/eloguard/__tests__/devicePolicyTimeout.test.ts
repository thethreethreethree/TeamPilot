import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";

/**
 * Eloguard worker (extension-eloguard/background.js): the policy read (`rpc/device_policy`) runs on startup, on
 * install, and on the hourly "refresh" alarm, which then runs the alert sync. A console that never answers must not
 * hold that read open forever, so the fetch carries a time limit (`AbortSignal.timeout`). The existing time-limit test
 * reaches only the alert sync (`rpc/report_alert`); this one pins the policy read, which a removed signal left
 * unnoticed.
 */
type Listener = (...a: unknown[]) => unknown;
function loadWorker(fetchImpl: (url: string, init?: RequestInit) => Promise<unknown>) {
  const listeners: Record<string, Listener[]> = {};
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
  return { listeners };
}
const flush = () => new Promise((r) => setTimeout(r, 30));

describe("Eloguard: the policy read has a time limit", () => {
  it("on startup, the device_policy request carries an abort signal that has not fired yet", async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const w = loadWorker(async (url, init) => {
      calls.push({ url, init });
      return { ok: true, json: async () => ({}) };
    });
    for (const l of w.listeners["runtime.onStartup"] ?? []) l();
    await flush();
    const policy = calls.filter((c) => c.url === "https://console.test/rest/v1/rpc/device_policy");
    expect(policy).toHaveLength(1);
    const signal = policy[0]?.init?.signal;
    expect(signal).toBeInstanceOf(AbortSignal);
    expect(signal?.aborted).toBe(false);
  });
});
