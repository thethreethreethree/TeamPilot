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


// Cross-exam round 22: extension/content.js goStale (~line 300) disables EVERY button but minimize/close/bubble,
// including the finished result's own Copy button (#copyResult). Copying to the clipboard needs no extension, and the
// Sales Coach panel leaves its result copy buttons working.
describe("C.A.R.E panel: an update leaves the finished reply copyable", () => {
  const runtime = () => (globalThis as unknown as { chrome: { runtime: Record<string, unknown> } }).chrome.runtime;
  it("the result's Copy button still works on the dead panel", async () => {
    store.careToken = jwt("person-a");
    mount();
    await flush();
    tool("Formulate").click();
    await flush();
    type($("toolInput") as HTMLTextAreaElement, "Refund approved");
    answers.push({ status: 200, data: { reply: "Good news: your refund is approved.", reasoning: "Lead with the outcome" } });
    ($("toolRun") as HTMLButtonElement).click();
    await flush();
    expect($("result")!.textContent).toContain("Good news: your refund is approved.");
    delete runtime().id;
    await vi.advanceTimersByTimeAsync(1700);
    expect(shadow.textContent).toContain("C.A.R.E was just updated");
    const copy = $("copyResult") as HTMLButtonElement | null;
    expect(copy).not.toBeNull();
    expect(copy!.disabled).toBe(false);
  });
});

// Cross-exam round 22 D6 and supervisor round 22: the update notice says the box text is kept only when the new panel
// will give it back, and nothing on the dead panel looks connected.
describe("C.A.R.E panel: what the update notice promises", () => {
  const runtime = () => (globalThis as unknown as { chrome: { runtime: Record<string, unknown> } }).chrome.runtime;
  const gone = async () => {
    delete runtime().id;
    await vi.advanceTimersByTimeAsync(1700);
  };

  it("typed and saved: says it is kept", async () => {
    store.careToken = jwt("person-a");
    mount();
    await flush();
    tool("Formulate").click();
    await flush();
    type($("toolInput") as HTMLTextAreaElement, "Refund approved");
    await flush();
    await gone();
    expect($("staleBar")!.textContent).toContain("What you typed is kept");
  });

  it("after a run the text left storage: says to copy it first", async () => {
    store.careToken = jwt("person-a");
    mount();
    await flush();
    tool("Formulate").click();
    await flush();
    type($("toolInput") as HTMLTextAreaElement, "Refund approved");
    answers.push({ status: 200, data: { reply: "Good news." } });
    ($("toolRun") as HTMLButtonElement).click();
    await flush(10);
    await gone();
    const bar = $("staleBar")!.textContent!;
    expect(bar).not.toContain("is kept");
    expect(bar).toContain("will not be in the new panel: copy it first");
    expect($("staleCopy")).not.toBeNull();
  });

  // Supervisor round 25: at the top of the body the notice sat above the visible area when the panel was scrolled down
  // to the box (a short screen, or a result under the box). It now sits directly under the box, above any result.
  it("sits directly under the open box, above the result, even after a run", async () => {
    store.careToken = jwt("person-a");
    mount();
    await flush();
    tool("Formulate").click();
    await flush();
    type($("toolInput") as HTMLTextAreaElement, "Refund approved");
    answers.push({ status: 200, data: { reply: "Good news." } });
    ($("toolRun") as HTMLButtonElement).click();
    await flush(10);
    await gone();
    expect($("staleBar")!.previousElementSibling).toBe($("toolForm"));
    expect($("staleBar")!.nextElementSibling).toBe($("result"));
  });

  it("with no box open, sits at the top of the panel body", async () => {
    store.careToken = jwt("person-a");
    mount();
    await flush();
    await gone();
    expect($("body")!.firstElementChild).toBe($("staleBar"));
  });

  it("an empty box promises nothing", async () => {
    store.careToken = jwt("person-a");
    mount();
    await flush();
    await gone();
    const bar = $("staleBar")!.textContent!;
    expect(bar).not.toContain("kept");
    expect(bar).toContain("Click the C.A.R.E icon");
  });

  it("the connected dot goes out and Disconnect is gone", async () => {
    store.careToken = jwt("person-a");
    mount();
    await flush();
    expect($("dot")!.classList.contains("on")).toBe(true);
    await gone();
    expect($("dot")!.classList.contains("on")).toBe(false);
    expect($("dcBtn")).toBeNull();
  });
});
