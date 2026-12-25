// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * The C.A.R.E extension panel never throws away what the agent typed (founder report 2026-12-24: "the login process
 * erases what I typed in the formulate box"). Before: an ended sign-in rebuilt the whole panel as the Sign in screen
 * 600 ms later, the sign-in coming back rebuilt it again, and the Formulate box lived inside the result area that
 * every run redrew. This loads the real extension/content.js (with config.js) into the DOM with a stubbed `chrome`
 * and drives the agent's path: type an intent, run it, the sign-in has ended, sign in, run again.
 */
const read = (f: string) => readFileSync(join(process.cwd(), "extension", f), "utf8");
const CONFIG = read("config.js");
const CONTENT = read("content.js");

type Store = Record<string, unknown>;
type Answer = { status: number; data?: unknown };
let store: Store;
let sent: Array<Record<string, unknown>>;
let answers: Answer[];
let changed: Array<(c: Record<string, { newValue?: unknown }>, area: string) => void>;
let shadow: ShadowRoot;
let manifestVersion = "1.0.0";
const realAttach = Element.prototype.attachShadow;

function mount() {
  Element.prototype.attachShadow = function (this: Element, init: ShadowRootInit) {
    shadow = realAttach.call(this, { ...init, mode: "open" });
    return shadow;
  };
  // eslint-disable-next-line no-eval
  (0, eval)(CONFIG);
  // eslint-disable-next-line no-eval
  (0, eval)(CONTENT);
}
const flush = async (n = 6) => {
  for (let i = 0; i < n; i++) await vi.advanceTimersByTimeAsync(0);
};
const $ = (id: string) => shadow.getElementById(id) as HTMLElement | null;
// A token as the worker stores it: a JWT whose payload names the person (sub).
const jwt = (sub: string) => `h.${btoa(JSON.stringify({ sub })).replace(/=+$/, "")}.s`;

// Fake timers (sweep 2026-12-25): the panel timers were waited out in real time and stretched past the time limit on a
// loaded machine. Time now moves only when a test moves it, by the same amounts.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
  manifestVersion = "1.0.0";
  store = { careToken: "tok" };
  sent = [];
  answers = [];
  changed = [];
  (globalThis as unknown as { chrome: unknown }).chrome = {
    storage: {
      local: {
        get: async (keys: string | string[]) => {
          const o: Store = {};
          for (const k of ([] as string[]).concat(keys)) if (k in store) o[k] = structuredClone(store[k]);
          return o;
        },
        set: async (obj: Store) => {
          Object.assign(store, structuredClone(obj));
        },
        remove: async (keys: string | string[]) => {
          for (const k of ([] as string[]).concat(keys)) delete store[k];
        },
      },
      onChanged: {
        addListener: (l: (typeof changed)[number]) => changed.push(l),
        removeListener: (l: (typeof changed)[number]) => { changed = changed.filter((x) => x !== l); },
      },
    },
    runtime: {
      // A live extension has an id; a panel left open across an update finds it gone.
      id: "test-ext",
      getManifest: () => ({ version: manifestVersion }),
      sendMessage: async (m: Record<string, unknown>) => {
        sent.push(m);
        if (m.type === "care-tool") return answers.shift() ?? { status: 500, data: {} };
        return { ok: true };
      },
    },
  };
  window.getSelection = (() => ({ toString: () => "Customer: where is my refund?" })) as unknown as typeof window.getSelection;
});
afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  Element.prototype.attachShadow = realAttach;
  document.getElementById("care-ext-overlay-host")?.remove();
  delete (globalThis as { __careConfigLoaded?: boolean }).__careConfigLoaded;
  delete (globalThis as { chrome?: unknown }).chrome;
});


const runtime = () => (globalThis as unknown as { chrome: { runtime: Record<string, unknown> } }).chrome.runtime;

// Cross-exam round 25: a capture the update cut off. doCapture writes "Capturing 1 message(s)…" into #selInfo and returns
// through goStale, which only clears .spin in #result. The capture may or may not have been saved, but the panel keeps
// saying it is capturing under "this panel stopped working".
describe("C.A.R.E panel round 25: a capture cut off by an update", () => {
  it("no longer says it is capturing once the panel stopped working", async () => {
    store.careToken = jwt("person-a");
    mount();
    await flush();
    runtime().sendMessage = (m: Record<string, unknown>) => {
      sent.push(m);
      if (m.type === "care-rcd-ingest") return new Promise(() => {});
      return Promise.resolve({ ok: true });
    };
    $("readSelBtn")!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    await flush();
    $("captureBtn")!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    await flush();
    ($("capDo") as HTMLButtonElement).click();
    await flush();
    expect(sent.some((m) => m.type === "care-rcd-ingest")).toBe(true);
    delete runtime().id;
    await vi.advanceTimersByTimeAsync(1700);
    expect(shadow.textContent).toContain("C.A.R.E was just updated");
    expect($("selInfo")!.textContent).not.toMatch(/Capturing \d+ message\(s\)…/);
  }, 10000);
});

// Cross-exam round 25: round 23 says "C.A.R.E: dead buttons are dimmed". goStale disables every button except
// minimize, close, the bubble and Copy, but the panel's stylesheet dims only .primary, .ghost and .tool when disabled.
// The capture selection's "All", "None" (and "Enable image capture") carry only inline styles, so after an update they
// are dead but look exactly as live as before.
describe("C.A.R.E panel round 25: every button the update disables looks disabled", () => {
  it("the capture selection's All and None are dimmed too", async () => {
    store.careToken = jwt("person-a");
    mount();
    await flush();
    $("readSelBtn")!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    await flush();
    $("captureBtn")!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    await flush();
    expect($("capAll")).not.toBeNull();
    delete runtime().id;
    await vi.advanceTimersByTimeAsync(1700);
    expect(shadow.textContent).toContain("C.A.R.E was just updated");
    const css = Array.from(shadow.querySelectorAll("style")).map((s) => s.textContent ?? "").join("\n");
    const dimSelectors = [...css.matchAll(/([^{}]+)\{[^}]*opacity\s*:[^}]*\}/g)]
      .flatMap((m) => (m[1] ?? "").split(","))
      .map((s) => s.trim())
      .filter((s) => s.includes(":disabled"));
    const looksDead = (b: Element) => dimSelectors.some((sel) => { try { return b.matches(sel); } catch { return false; } });
    const undimmed = Array.from(shadow.querySelectorAll<HTMLButtonElement>("button"))
      .filter((b) => b.disabled && !looksDead(b))
      .map((b) => b.id || b.textContent);
    expect(undimmed).toEqual([]);
  }, 10000);
});
