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

function remount() {
  document.getElementById("care-ext-overlay-host")?.remove();
  delete (globalThis as { __careConfigLoaded?: boolean }).__careConfigLoaded;
  mount();
}

describe("C.A.R.E panel drafts across pages and people (cross-exam round 19)", () => {
  it("SPA: a draft typed after an in-app navigation (Gmail #hash / pushState) comes back after a reload of that page", async () => {
    history.replaceState(null, "", "/mail/#inbox");
    store.careToken = jwt("person-a");
    mount();
    await flush();
    // The agent opens a thread in the single-page app; the panel stays (same injected script).
    history.pushState(null, "", "/mail/#inbox/thread-42");
    tool("Formulate").click();
    await flush();
    type($("toolInput") as HTMLTextAreaElement, "Refund is approved for thread 42");
    await flush();
    // The sign-in ends and the agent reloads this page (the founder's case: reloading while signing in).
    remount();
    await flush();
    tool("Formulate").click();
    await flush();
    expect(($("toolInput") as HTMLTextAreaElement).value).toBe("Refund is approved for thread 42");
    history.replaceState(null, "", "/");
  });

  it("RACE: a save still in flight when a different person signs in must not store the last person's words as the new person's", async () => {
    store.careToken = jwt("person-a");
    mount();
    await flush();
    tool("Formulate").click();
    await flush();
    // Person A's last keystroke: the save is queued but has not written yet...
    type($("toolInput") as HTMLTextAreaElement, "Person A private words");
    // ...and person B's sign-in lands in the same moment (storage events are async; no flush in between).
    store.careToken = jwt("person-b");
    for (const l of changed) l({ careToken: { newValue: jwt("person-b") } }, "local");
    await flush(12);
    // A reload as person B must not give person A's words back.
    remount();
    await flush();
    tool("Formulate").click();
    await flush();
    expect(($("toolInput") as HTMLTextAreaElement).value).toBe("");
    expect(JSON.stringify(store.careToolDrafts ?? {})).not.toContain("Person A private words");
  });

  // Cross-exam round 20: each of these survived a mutation of the code it describes.
  it("Disconnect right after typing: the save still on its way does not write the words back after they were removed", async () => {
    store.careToken = jwt("person-a");
    mount();
    await flush();
    tool("Formulate").click();
    await flush();
    type($("toolInput") as HTMLTextAreaElement, "Words that leave with the session");
    ($("dcBtn") as HTMLElement).click();
    await flush(12);
    expect(JSON.stringify(store.careToolDrafts ?? {})).not.toContain("Words that leave with the session");
  });

  it("a sign-in whose token does not say who it is gets nothing that was kept", async () => {
    store.careToken = "opaque-token";
    store.careToolDrafts = { owner: "person-a", pages: { [location.host + location.pathname + location.search + location.hash]: { at: 1, tools: { formulate: "Person A words" } } } };
    mount();
    await flush();
    tool("Formulate").click();
    await flush();
    expect(($("toolInput") as HTMLTextAreaElement).value).toBe("");
    expect(store.careToolDrafts).toBeUndefined();
  });
});


describe("C.A.R.E panel: an extension update under an open panel (supervisor round 21)", () => {
  const runtime = () => (globalThis as unknown as { chrome: { runtime: Record<string, unknown> } }).chrome.runtime;
  const host = () => document.getElementById("care-ext-overlay-host") as HTMLElement;

  it("Run says it was updated, not 'Couldn't reach C.A.R.E', typing stops, and the icon replaces it with one that gives the text back", async () => {
    store.careToken = jwt("person-a");
    mount();
    await flush();
    tool("Formulate").click();
    await flush();
    type($("toolInput") as HTMLTextAreaElement, "Refund approved, arriving Friday");
    await flush();
    const before = host();

    const rt = runtime();
    delete rt.id;
    rt.sendMessage = () => { throw new TypeError("Extension context invalidated."); };
    ($("toolRun") as HTMLButtonElement).click();
    await flush();
    const text = shadow.textContent ?? "";
    expect(text).toContain("C.A.R.E was just updated");
    expect(text).not.toContain("Couldn't reach C.A.R.E");
    expect(($("toolInput") as HTMLTextAreaElement).readOnly).toBe(true);
    expect($("staleCopy")).not.toBeNull();
    expect(before.dataset.stale).toBe("1");

    // The new version's icon click.
    rt.id = "test-ext";
    rt.sendMessage = async (m: Record<string, unknown>) => { sent.push(m); return { ok: true }; };
    manifestVersion = "1.0.1";
    delete (globalThis as { __careConfigLoaded?: boolean }).__careConfigLoaded;
    mount();
    await flush();
    expect(document.querySelectorAll("#care-ext-overlay-host")).toHaveLength(1);
    expect(host()).not.toBe(before);
    tool("Formulate").click();
    await flush();
    expect(($("toolInput") as HTMLTextAreaElement).value).toBe("Refund approved, arriving Friday");
  });

  it("an update noticed while signed out is not shown as the sign-in screen's button failing", async () => {
    delete store.careToken;
    mount();
    await flush();
    expect($("signInBtn")).not.toBeNull();
    const rt = runtime();
    delete rt.id;
    delete rt.sendMessage;
    ($("signInBtn") as HTMLButtonElement).click();
    await flush();
    expect(shadow.textContent).toContain("C.A.R.E was just updated");
  });

  it("a minimized panel opens again to say it was updated", async () => {
    store.careToken = jwt("person-a");
    mount();
    await flush();
    ($("minBtn") as HTMLButtonElement).click();
    expect($("panel")!.classList.contains("hide")).toBe(true);
    delete runtime().id;
    await vi.advanceTimersByTimeAsync(1700);
    expect($("panel")!.classList.contains("hide")).toBe(false);
    expect($("bubble")!.classList.contains("hide")).toBe(true);
    expect(shadow.textContent).toContain("C.A.R.E was just updated");
  });

  it("the same version's icon still hides and shows a working panel", async () => {
    store.careToken = jwt("person-a");
    mount();
    await flush();
    const first = host();
    delete (globalThis as { __careConfigLoaded?: boolean }).__careConfigLoaded;
    mount();
    expect(host()).toBe(first);
    expect(first.style.display).toBe("none");
  });

  it("a sign-in heard while the kept text is still loading is the one the panel goes by (cross-exam round 21)", async () => {
    delete store.careToken;
    store.careToolDrafts = { owner: "person-a", pages: { [location.host + location.pathname + location.search + location.hash]: { at: 1, tools: { formulate: "Person A words" } } } };
    mount();
    store.careToken = jwt("person-b");
    for (const l of changed) l({ careToken: { newValue: jwt("person-b") } }, "local");
    await flush(12);
    tool("Formulate").click();
    await flush();
    expect(($("toolInput") as HTMLTextAreaElement).value).toBe("");
    type($("toolInput") as HTMLTextAreaElement, "Person B words");
    await flush(10);
    const s = store.careToolDrafts as { owner?: string } | undefined;
    expect(s?.owner).toBe("person-b");
  });
});
