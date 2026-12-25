// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * (harness copied from salesStale.rv25.test.ts) Supervisor round 26: old advice is dimmed under the update notice. Loads the
 * panel): switching tools rebuilt the input area and wiped the guidance, the toolbar icon removed the whole panel, a
 * signed-out run switched the rep to a new tab by itself, and a signed-out upload dropped the file. Loads the real
 * extension-sales/config.js + content.js with a stubbed `chrome` and drives the rep's path.
 */
const read = (f: string) => readFileSync(join(process.cwd(), "extension-sales", f), "utf8");
const CONFIG = read("config.js");
const CONTENT = read("content.js");

type Store = Record<string, unknown>;
let store: Store;
let sent: Array<Record<string, unknown>>;
let answers: Array<{ status: number; data?: unknown }>;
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
const jwt = (sub: string) => `h.${btoa(JSON.stringify({ sub })).replace(/=+$/, "")}.s`;

// Fake timers (sweep 2026-12-25): the panel timers were waited out in real time and stretched past the time limit on a
// loaded machine. Time now moves only when a test moves it, by the same amounts.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
  manifestVersion = "1.0.0";
  store = { salesCoachToken: "tok" };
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
        set: async (obj: Store) => void Object.assign(store, structuredClone(obj)),
        remove: async (keys: string | string[]) => void ([] as string[]).concat(keys).forEach((k) => delete store[k]),
      },
      onChanged: {
        addListener: (l: (typeof changed)[number]) => changed.push(l),
        removeListener: (l: (typeof changed)[number]) => {
          changed = changed.filter((x) => x !== l);
        },
      },
    },
    runtime: {
      // No connect: the request path (streaming has its own tests).
      // A live extension has an id; a panel left open across an update finds it gone.
      id: "test-ext",
      getManifest: () => ({ version: manifestVersion }),
      sendMessage: async (m: Record<string, unknown>) => {
        sent.push(m);
        if (m.type === "sales-tool" || m.type === "sales-extract") return answers.shift() ?? { status: 500, data: {} };
        return { ok: true };
      },
    },
  };
  window.getSelection = (() => ({ toString: () => "Prospect: what does onboarding cost? We are comparing two vendors." })) as unknown as typeof window.getSelection;
});
afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  Element.prototype.attachShadow = realAttach;
  document.getElementById("sales-coach-ext-overlay-host")?.remove();
  delete (globalThis as { __salesCoachConfigLoaded?: boolean }).__salesCoachConfigLoaded;
  delete (globalThis as { chrome?: unknown }).chrome;
  delete (window as { __salesStorageListener?: unknown }).__salesStorageListener;
});



const chromeRuntime = () => (globalThis as unknown as { chrome: { runtime: Record<string, unknown> } }).chrome.runtime;

// Cross-exam round 25: an upload read the update cut off. handleUpload writes "Reading “chat.txt”…" into #sc-selinfo and

// Supervisor round 26: advice left in the panel from before the update ("Highlight the thread, or use Upload
// conversation") points at buttons that no longer work. It is dimmed so the update notice is what reads.
describe("Sales Coach panel round 26: old advice under the update notice", () => {
  it("dims the advice line and leaves the notice as it is", async () => {
    store.salesCoachToken = jwt("rep-a");
    window.getSelection = (() => ({ toString: () => "" })) as unknown as typeof window.getSelection;
    mount();
    await flush();
    const tool = shadow.querySelector<HTMLButtonElement>("button.sc-tool")!;
    tool.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    tool.click();
    await flush();
    const advice = Array.from(shadow.querySelectorAll("#sc-out > p.sc-muted")).find((p) => /Couldn't read the conversation/.test(p.textContent ?? ""));
    expect(advice).toBeTruthy();
    expect(advice!.classList.contains("sc-moot")).toBe(false);
    delete chromeRuntime().id;
    await vi.advanceTimersByTimeAsync(1700);
    expect(shadow.textContent).toContain("The Sales Coach was just updated");
    expect(advice!.classList.contains("sc-moot")).toBe(true);
    expect(shadow.querySelector("#sc-stalenote .sc-err")!.classList.contains("sc-moot")).toBe(false);
    const css = Array.from(shadow.querySelectorAll("style")).map((s) => s.textContent ?? "").join("\n");
    expect(css).toMatch(/\.sc-moot\s*\{\s*opacity:/);
  }, 10000);
});
