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
const tool = (label: string) =>
  Array.from(shadow.querySelectorAll<HTMLButtonElement>(".tool")).find((b) => b.textContent?.includes(label))!;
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

// Mutation survivor round 24 (c-req-afterresp): runTool's `if (stale) return;` after the answer (extension/content.js
// ~line 612) can be removed with the suite green. The Sales panel has a test for its twin; C.A.R.E does not. An answer
// that lands after the panel was retired then writes over the result under the update bar.
describe("C.A.R.E panel round 24: an answer that lands after the panel was retired", () => {
  it("does not show under the updated-panel notice", async () => {
    store.careToken = jwt("person-a");
    mount();
    await flush();
    let answer: (v: unknown) => void = () => {};
    runtime().sendMessage = (m: Record<string, unknown>) => {
      sent.push(m);
      if (m.type === "care-tool") return new Promise((r) => (answer = r));
      return Promise.resolve({ ok: true });
    };
    tool("Summarize").click();
    await flush();
    delete runtime().id;
    await vi.advanceTimersByTimeAsync(1700);
    expect(shadow.textContent).toContain("C.A.R.E was just updated");
    answer({ status: 402, data: {} });
    await flush();
    expect(shadow.textContent).toContain("C.A.R.E was just updated");
    expect(shadow.textContent).not.toContain("Your plan doesn't include the C.A.R.E extension");
  }, 10000);
});

// Mutation survivor round 24 (c-cap-wait): the settle-and-look-again before "Couldn't reach C.A.R.E to save the
// capture" (~line 1099) can be removed with the suite green. A capture cut by the update a moment before the id clears
// then tells the agent the save failed under the update bar, as if a retry could work.
describe("C.A.R.E panel round 24: a capture cut by an update", () => {
  it("says the panel was updated, not that the capture could not be saved", async () => {
    store.careToken = jwt("person-a");
    mount();
    await flush();
    runtime().sendMessage = (m: Record<string, unknown>) => {
      sent.push(m);
      if (m.type === "care-rcd-ingest") {
        setTimeout(() => delete runtime().id, 100);
        return Promise.reject(new Error("The message port closed before a response was received."));
      }
      return Promise.resolve({ ok: true });
    };
    $("readSelBtn")!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    await flush();
    $("captureBtn")!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    await flush();
    ($("capDo") as HTMLButtonElement).click();
    await vi.advanceTimersByTimeAsync(1200);
    expect(sent.some((m) => m.type === "care-rcd-ingest")).toBe(true);
    expect(shadow.textContent).not.toContain("Couldn't reach C.A.R.E to save the capture");
    expect(shadow.textContent).toContain("C.A.R.E was just updated");
  }, 10000);
});
