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


const runtime = () => (globalThis as unknown as { chrome: { runtime: Record<string, unknown> } }).chrome.runtime;

// Cross-exam round 23: extension/content.js keptInStore (~line 79) is keyed by tool only; storage is keyed by page and
// tool (saveDrafts reads pageKey() each save). On a help desk that changes its address without reloading, the agent
// types an intent on one ticket, opens the next, and the update notice says "What you typed is kept"; the new panel
// at the new address restores pages[newAddress]: nothing.
describe("C.A.R.E panel round 23: 'kept' after the page changed its address", () => {
  it("the notice promises kept only if the new panel at this address gives it back", async () => {
    store.careToken = jwt("person-a");
    history.replaceState({}, "", "/tickets/1");
    mount();
    await flush();
    tool("Formulate").click();
    await flush();
    type($("toolInput") as HTMLTextAreaElement, "Refund approved, five days");
    await flush();
    history.pushState({}, "", "/tickets/2");
    delete runtime().id;
    await vi.advanceTimersByTimeAsync(1700);
    const promisesKept = /What you typed is kept/.test($("staleBar")?.textContent ?? "");

    runtime().id = "test-ext";
    manifestVersion = "1.0.1";
    mount();
    await flush();
    tool("Formulate").click();
    await flush();
    const givenBack = ($("toolInput") as HTMLTextAreaElement | null)?.value === "Refund approved, five days";
    history.replaceState({}, "", "/");
    expect({ promisesKept, givenBack }).not.toEqual({ promisesKept: true, givenBack: false });
  });
});

// Cross-exam round 23: an update mid-run. goStale puts its bar above the tools, but the run's progress timer
// (startProgressCare, every 1.5 s) keeps cycling a spinner and "Reading the conversation…" in the result under it,
// promising a reply that cannot come (the request went to a worker that no longer exists).
describe("C.A.R.E panel round 23: a run cut off by an update stops saying it is working", () => {
  it("no spinner or progress line keeps going under the updated-panel notice", async () => {
    store.careToken = jwt("person-a");
    mount();
    await flush();
    runtime().sendMessage = (m: Record<string, unknown>) => {
      sent.push(m);
      return new Promise(() => {});
    };
    tool("Summarize").click();
    await flush();
    expect($("result")!.querySelector(".spin")).not.toBeNull();
    delete runtime().id;
    await vi.advanceTimersByTimeAsync(3200);
    expect(shadow.textContent).toContain("C.A.R.E was just updated");
    expect($("result")!.querySelector(".spin")).toBeNull();
  }, 10000);
});

// Mutation survivor C5 (round 23): the same line in the C.A.R.E panel's restore (keptInStore[k] = v) is unguarded.
describe("C.A.R.E panel round 23: text given back from storage is called kept", () => {
  it("an update right after the box was restored says what is in it is kept", async () => {
    store.careToken = jwt("person-a");
    const page = location.host + location.pathname + location.search + location.hash;
    store.careToolDrafts = { owner: "person-a", pages: { [page]: { at: Date.now(), tools: { formulate: "Refund approved, five days" } } } };
    mount();
    await flush();
    tool("Formulate").click();
    await flush();
    expect(($("toolInput") as HTMLTextAreaElement).value).toBe("Refund approved, five days");
    delete runtime().id;
    await vi.advanceTimersByTimeAsync(1700);
    expect($("staleBar")!.textContent).toContain("What you typed is kept");
  });
});

// Round 23 fix: what decides "kept" is what storage holds, kept in step with every change Chrome reports, so another
// tab on the same address that saves over this tool, or clears it, makes the notice say copy first.
describe("C.A.R.E panel round 23: another tab changed what is stored for this page", () => {
  const page = () => location.host + location.pathname + location.search + location.hash;
  const otherTab = (tools: Record<string, string> | null) => {
    const s = store.careToolDrafts as { owner: string; pages: Record<string, { at: number; tools: Record<string, string> }> };
    if (tools) s.pages[page()] = { at: Date.now(), tools };
    else delete s.pages[page()];
    for (const l of changed) l({ careToolDrafts: { newValue: structuredClone(s) } }, "local");
  };
  it.each([
    ["saved its own words for the same tool", { formulate: "Offer a partial credit" }],
    ["cleared it", null],
  ] as const)("%s: the notice says to copy first, not kept", async (_name, tools) => {
    store.careToken = jwt("person-a");
    mount();
    await flush();
    tool("Formulate").click();
    await flush();
    type($("toolInput") as HTMLTextAreaElement, "Refund approved, five days");
    await flush();
    expect((store.careToolDrafts as { pages: Record<string, { tools: Record<string, string> }> }).pages[page()]!.tools.formulate).toBe("Refund approved, five days");
    otherTab(tools ? { ...tools } : null);
    delete runtime().id;
    await vi.advanceTimersByTimeAsync(1700);
    const bar = $("staleBar")!.textContent ?? "";
    expect(bar).not.toContain("What you typed is kept");
    expect(bar).toContain("copy it first");
  });
});

// Supervisor round 23: an update closes the Co-pilot stream, or cuts a request, a moment before the extension reads as
// gone. The panel used to send a second, billed request to the new version (stream) or say "Check your connection"
// under the update bar (request). It now looks again after a moment.
describe("C.A.R.E panel round 23 fix: a stream or request cut by an update", () => {
  it("a Co-pilot stream cut by the update sends no second request and leaves no spinner", async () => {
    store.careToken = jwt("person-a");
    mount();
    await flush();
    const listeners: Array<() => void> = [];
    runtime().connect = () => ({
      onDisconnect: { addListener: (l: () => void) => listeners.push(l) },
      onMessage: { addListener: () => {} },
      postMessage: () => {},
      disconnect: () => {},
    });
    tool("AI Co-pilot").click();
    await flush();
    sent.length = 0;
    listeners.forEach((l) => l());
    await vi.advanceTimersByTimeAsync(100);
    delete runtime().id;
    await vi.advanceTimersByTimeAsync(2000);
    expect(sent.filter((m) => m.type === "care-tool")).toEqual([]);
    expect(shadow.textContent).toContain("C.A.R.E was just updated");
    expect($("result")!.querySelector(".spin")).toBeNull();
  }, 10000);

  it("a request cut by the update does not say to check the connection", async () => {
    store.careToken = jwt("person-a");
    mount();
    await flush();
    runtime().sendMessage = (m: Record<string, unknown>) => {
      sent.push(m);
      if (m.type !== "care-tool") return Promise.resolve({ ok: true });
      setTimeout(() => delete runtime().id, 100); // the id clears a moment after the request is cut
      return Promise.reject(new Error("The message port closed before a response was received."));
    };
    tool("Summarize").click();
    await vi.advanceTimersByTimeAsync(1200);
    expect(shadow.textContent).toContain("C.A.R.E was just updated");
    expect(shadow.textContent).not.toContain("Check your connection");
  }, 10000);

  // Sweep 2026-12-26: the worker may have sent the run before the channel closed, so it is held as a lost answer rather
  // than "Couldn't reach C.A.R.E. Check your connection." (careToolHold.sweep26.test.ts holds the whole rule).
  it("a request that fails while the extension is still there is held as a lost answer, not an update", async () => {
    store.careToken = jwt("person-a");
    mount();
    await flush();
    runtime().sendMessage = (m: Record<string, unknown>) => {
      sent.push(m);
      return m.type === "care-tool" ? Promise.reject(new Error("worker busy")) : Promise.resolve({ ok: true });
    };
    tool("Summarize").click();
    await vi.advanceTimersByTimeAsync(1200);
    expect(shadow.textContent).toContain("Summarize did not answer, so it may still be working.");
    expect(shadow.textContent).not.toContain("Check your connection");
    expect(shadow.textContent).not.toContain("was just updated");
  }, 10000);
});

// Mutation survivor c-stop (round 23): a Co-pilot stream still open when the update lands. Its progress timer repaints
// the result every 1.5 s; goStale must stop it, or the spinner comes back under the update bar a moment later.
describe("C.A.R.E panel round 23 fix: an open Co-pilot stream when the update lands", () => {
  it("the progress line does not come back after the updated-panel notice", async () => {
    store.careToken = jwt("person-a");
    mount();
    await flush();
    runtime().connect = () => ({
      onDisconnect: { addListener: () => {} }, // the stream never says it closed
      onMessage: { addListener: () => {} },
      postMessage: () => {},
      disconnect: () => {},
    });
    tool("AI Co-pilot").click();
    await flush();
    expect($("result")!.querySelector(".spin")).not.toBeNull();
    delete runtime().id;
    await vi.advanceTimersByTimeAsync(4800); // past three progress repaints
    expect(shadow.textContent).toContain("C.A.R.E was just updated");
    expect($("result")!.querySelector(".spin")).toBeNull();
    expect($("result")!.textContent).not.toContain("Drafting your reply");
  }, 10000);
});
