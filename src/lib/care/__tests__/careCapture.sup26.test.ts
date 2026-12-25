// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Supervisor round 26 (2026-12-24): a capture the update cut off, and a capture answer that arrives after the panel
 * stopped working. This loads the real extension/content.js (with config.js) into the DOM with a stubbed `chrome`.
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

// Supervisor round 26: a capture whose answer comes after the update. The cut-off line must keep saying to check C.A.R.E
// before capturing again (it stops a double capture); a late 401 must not put up a Sign in bar that cannot work; a late
// success says it was saved.
async function startCapture(): Promise<(a: unknown) => void> {
  store.careToken = jwt("person-a");
  mount();
  await flush();
  let answer: (a: unknown) => void = () => {};
  runtime().sendMessage = (m: Record<string, unknown>) => {
    sent.push(m);
    if (m.type === "care-rcd-ingest") return new Promise((r) => { answer = r; });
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
  return (a) => answer(a);
}

describe("C.A.R.E panel round 26: a capture and the update", () => {
  it("the cut-off capture says it may or may not have been saved and to check before capturing again", async () => {
    await startCapture();
    const line = $("selInfo")!.textContent ?? "";
    expect(line).toContain("may or may not have been saved");
    expect(line).toContain("before capturing it again");
  }, 10000);

  it("a 401 that arrives after the update keeps the cut-off line and adds no Sign in bar", async () => {
    const answer = await startCapture();
    answer({ status: 401, data: {} });
    await flush();
    expect($("selInfo")!.textContent).toContain("may or may not have been saved");
    expect($("selInfo")!.textContent).not.toMatch(/sign-in has ended/);
    expect($("signBar")).toBeNull();
  }, 10000);

  it("a refusal that arrives after the update keeps the cut-off line", async () => {
    const answer = await startCapture();
    answer({ status: 500, data: { error: "Boom." } });
    await flush();
    expect($("selInfo")!.textContent).toContain("may or may not have been saved");
  }, 10000);

  it("a success that arrives after the update says the capture was saved", async () => {
    const answer = await startCapture();
    answer({ status: 200, data: { conversationId: "c1" } });
    await flush();
    expect($("selInfo")!.textContent).toMatch(/^Captured 1 message\(s\) before the panel stopped working/);
  }, 10000);

  it("the update notice is scrolled into view", async () => {
    const calls: Element[] = [];
    const real = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (this: Element) { calls.push(this); };
    try {
      await startCapture();
      expect(calls.some((el) => el.id === "staleBar")).toBe(true);
    } finally {
      Element.prototype.scrollIntoView = real;
    }
  }, 10000);
});
