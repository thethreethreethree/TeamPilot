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



// Mutation survivor round 25 (c-kept-one-name): keptLine's one-name branch can be replaced by the list branch with the
// suite green, because the round-24 test only checks that the line CONTAINS the tool's name. The list branch on one name
// reads "open  and Formulate C.A.R.E to get it back". This holds the exact sentence for one and for two tools.
describe("C.A.R.E panel round 25: the kept line names its tools in a readable sentence", () => {
  const PAGE = () => location.host + location.pathname + location.search + location.hash;
  it("one tool", async () => {
    store.careToken = jwt("person-a");
    store.careToolDrafts = { owner: "person-a", pages: { [PAGE()]: { at: Date.now(), tools: { formulate: "Refund approved" } } } };
    mount();
    await flush();
    expect($("keptInfo")?.textContent).toBe(
      "What you typed earlier on this page is kept. Read the conversation, then open Formulate C.A.R.E to get it back.",
    );
  });
  it("two tools", async () => {
    store.careToken = jwt("person-a");
    store.careToolDrafts = { owner: "person-a", pages: { [PAGE()]: { at: Date.now(), tools: { formulate: "Refund approved", coach: "Sorry for the wait" } } } };
    mount();
    await flush();
    expect($("keptInfo")?.textContent).toBe(
      "What you typed earlier on this page is kept. Read the conversation, then open Ask Coach and Formulate C.A.R.E to get it back.",
    );
  });
});

describe("C.A.R.E panel round 26: a retired panel drops the kept line (cross-exam)", () => {
  it("the line pointing at tools that no longer work goes once the panel stopped working", async () => {
    const PAGE = location.host + location.pathname + location.search + location.hash;
    store.careToken = jwt("person-a");
    store.careToolDrafts = { owner: "person-a", pages: { [PAGE]: { at: Date.now(), tools: { formulate: "Refund approved" } } } };
    mount();
    await flush();
    expect($("keptInfo")).toBeTruthy();
    delete (globalThis as unknown as { chrome: { runtime: { id?: string } } }).chrome.runtime.id;
    await vi.advanceTimersByTimeAsync(1700);
    expect(shadow.textContent).toContain("C.A.R.E was just updated");
    expect($("keptInfo")).toBeNull();
  }, 10000);
});

