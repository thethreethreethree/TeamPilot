// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
/** (harness copied from salesStale.rv25.test.ts) Cross-exam round 26 on the Sales panel retired by an update. */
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
const $ = (id: string) => shadow.getElementById(id) as HTMLElement | null;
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


async function uploadCutOff() {
  store.salesCoachToken = jwt("rep-a");
  mount();
  await flush();
  chromeRuntime().sendMessage = (m: Record<string, unknown>) => {
    sent.push(m);
    if (m.type === "sales-extract") return new Promise(() => {});
    return Promise.resolve({ ok: true });
  };
  const input = shadow.getElementById("sc-file") as HTMLInputElement;
  const file = new File(["Prospect: price?"], "chat.txt", { type: "text/plain" });
  Object.defineProperty(input, "files", { value: [file], configurable: true });
  input.dispatchEvent(new Event("change"));
  await vi.advanceTimersByTimeAsync(50);
  await flush();
  expect(sent.some((m) => m.type === "sales-extract")).toBe(true);
}

// Mutation survivor round 26 (sm3): round 25's test only checks the "Reading “chat.txt”…" line is gone, so any text
// passed. This holds the sentence it is replaced with.
describe("Sales Coach panel round 26: a cut-off read line", () => {
  it("says the reading was cut off, in full", async () => {
    await uploadCutOff();
    delete chromeRuntime().id;
    await vi.advanceTimersByTimeAsync(1700);
    expect(shadow.textContent).toContain("The Sales Coach was just updated");
    expect($("sc-selinfo")!.textContent).toBe("Reading was cut off: the panel stopped working.");
  }, 10000);

  // The captured line's preview ends in "…" inside its closing quote when the conversation is long: it is a finished
  // read and must not be rewritten as cut off.
  it("leaves a finished capture whose preview is shortened as it is", async () => {
    store.salesCoachToken = jwt("rep-a");
    window.getSelection = (() => ({ toString: () => "Prospect: what does onboarding cost? We are comparing two vendors and need the answer by Friday please, thanks." })) as unknown as typeof window.getSelection;
    mount();
    await flush();
    const before = $("sc-selinfo")!.textContent!;
    expect(before).toMatch(/characters captured/);
    expect(before).toMatch(/…”$/);
    delete chromeRuntime().id;
    await vi.advanceTimersByTimeAsync(1700);
    expect(shadow.textContent).toContain("The Sales Coach was just updated");
    expect($("sc-selinfo")!.textContent).toBe(before);
  }, 10000);
});
