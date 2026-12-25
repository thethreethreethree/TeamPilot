// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/** (harness copied from careStaleCopyWorks.test.ts) Cross-exam round 26 on the C.A.R.E panel retired by an update. */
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
function type(ta: HTMLTextAreaElement, v: string) {
  ta.value = v;
  ta.dispatchEvent(new Event("input"));
}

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
const gone = async () => {
  delete runtime().id;
  await vi.advanceTimersByTimeAsync(1700);
};
async function openCaptureSelection() {
  store.careToken = jwt("person-a");
  mount();
  await flush();
  $("readSelBtn")!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
  await flush();
  $("captureBtn")!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
  await flush();
  expect($("capDo")).not.toBeNull();
}

// Cross-exam round 26: goStale disables every button, but the capture selection's checkboxes stay live, and each one's
// change handler (upd) sets capDo.disabled = (nothing ticked). So ticking a box on the dead panel turns "Capture
// selected" back on; pressing it hides and empties the selection list, then doCapture returns at alive() and nothing
// is said. A button the update turned off must stay off.
describe("C.A.R.E panel round 26: the capture selection stays dead after an update", () => {
  it("ticking a message does not turn Capture selected back on", async () => {
    await openCaptureSelection();
    await gone();
    expect(shadow.textContent).toContain("C.A.R.E was just updated");
    const go = $("capDo") as HTMLButtonElement;
    expect(go.disabled).toBe(true);
    // What a person can do: a disabled box cannot be ticked, so it is only toggled when it is still live.
    const cb = shadow.querySelector<HTMLInputElement>(".capcb")!;
    if (!cb.disabled) {
      cb.checked = false;
      cb.dispatchEvent(new Event("change"));
      cb.checked = true;
      cb.dispatchEvent(new Event("change"));
    }
    expect(($("capDo") as HTMLButtonElement).disabled).toBe(true);
  }, 10000);

  it("the message boxes themselves can no longer be changed", async () => {
    await openCaptureSelection();
    await gone();
    const boxes = Array.from(shadow.querySelectorAll<HTMLInputElement>(".capcb"));
    expect(boxes.length).toBeGreaterThan(0);
    expect(boxes.every((b) => b.disabled)).toBe(true);
  }, 10000);
});

// Mutation guards on the round-25 rewrite of a cut-off capture line: the exact sentence, and nothing else rewritten.
describe("C.A.R.E panel round 26: the cut-off capture line", () => {
  it("says it may or may not have been saved, in full", async () => {
    await openCaptureSelection();
    runtime().sendMessage = (m: Record<string, unknown>) => {
      sent.push(m);
      if (m.type === "care-rcd-ingest") return new Promise(() => {});
      return Promise.resolve({ ok: true });
    };
    ($("capDo") as HTMLButtonElement).click();
    await flush();
    expect($("selInfo")!.textContent).toMatch(/^Capturing 1 message\(s\)…$/);
    await gone();
    expect($("selInfo")!.textContent).toBe(
      "The capture was cut off when the panel stopped working, so it may or may not have been saved. Check the conversation in C.A.R.E before capturing it again.",
    );
  }, 10000);

  it("a finished read line is left as it is", async () => {
    store.careToken = jwt("person-a");
    mount();
    await flush();
    $("readSelBtn")!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    await flush();
    const before = $("selInfo")!.textContent;
    expect(before).toMatch(/^Read \d+ characters/);
    await gone();
    expect($("selInfo")!.textContent).toBe(before);
  }, 10000);

  it("a finished capture line is left as it is", async () => {
    await openCaptureSelection();
    runtime().sendMessage = async (m: Record<string, unknown>) => {
      sent.push(m);
      if (m.type === "care-rcd-ingest") return { status: 200, data: { uploads: [] } };
      return { ok: true };
    };
    ($("capDo") as HTMLButtonElement).click();
    await flush(10);
    const before = $("selInfo")!.textContent!;
    expect(before).toMatch(/^Captured 1 message\(s\)/);
    await gone();
    expect($("selInfo")!.textContent).toBe(before);
  }, 10000);
});

// Mutation survivor round 26 (cm6): the notice scrolls itself into view (supervisor round 25: under a long result or on a
// 1366x768 screen it sat outside the visible area). Removing the scrollIntoView call left the suite green.
describe("C.A.R.E panel round 26: the update notice is brought into view", () => {
  it("scrolls the notice into view when it appears", async () => {
    const scrolled: Element[] = [];
    const had = Object.prototype.hasOwnProperty.call(Element.prototype, "scrollIntoView");
    const prev = (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
    (Element.prototype as unknown as { scrollIntoView: () => void }).scrollIntoView = function (this: Element) {
      scrolled.push(this);
    };
    try {
      store.careToken = jwt("person-a");
      mount();
      await flush();
      tool("Formulate").click();
      await flush();
      type($("toolInput") as HTMLTextAreaElement, "Refund approved");
      await flush();
      await gone();
      expect($("staleBar")).not.toBeNull();
      expect(scrolled).toContain($("staleBar"));
    } finally {
      if (had) (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView = prev;
      else delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
    }
  }, 10000);
});

// Mutation survivor round 26 (cm12, `/…$/` loosened to `/…/`): a long read shows a preview shortened with "…" inside the
// quote; that finished read must not be rewritten as cut off.
describe("C.A.R.E panel round 26: a finished read with a shortened preview", () => {
  it("is left as it is", async () => {
    window.getSelection = (() => ({ toString: () => "Customer: where is my refund? I was told five days and it has been two weeks now, please check the order today." })) as unknown as typeof window.getSelection;
    store.careToken = jwt("person-a");
    mount();
    await flush();
    $("readSelBtn")!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    await flush();
    const before = $("selInfo")!.textContent!;
    expect(before).toMatch(/…”\. Pick a tool\.$/);
    await gone();
    expect(shadow.textContent).toContain("C.A.R.E was just updated");
    expect($("selInfo")!.textContent).toBe(before);
  }, 10000);
});
