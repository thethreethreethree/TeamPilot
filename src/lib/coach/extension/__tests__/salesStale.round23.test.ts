// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * The Sales Coach extension panel keeps what the rep typed (founder report 2026-12-24, the same flaw as the C.A.R.E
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
// Fake timers (sweep 2026-12-25): the panel's 1.5 s stale watch and 600 ms settle were waited out in real time, about
// 14 s a run, and under a loaded machine those waits stretched past the time limit. Time now moves only when a test
// moves it, by the same amounts.
const flush = async (n = 6) => {
  for (let i = 0; i < n; i++) await vi.advanceTimersByTimeAsync(0);
};
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const $ = (id: string) => shadow.getElementById(id) as HTMLElement | null;
const tool = (label: string) => Array.from(shadow.querySelectorAll<HTMLButtonElement>(".sc-tool")).find((b) => b.textContent === label)!;
function type(ta: HTMLTextAreaElement, v: string) {
  ta.value = v;
  ta.dispatchEvent(new Event("input"));
}
const PAGE = location.host + location.pathname + location.search + location.hash;
const jwt = (sub: string) => `h.${btoa(JSON.stringify({ sub })).replace(/=+$/, "")}.s`;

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

// Cross-exam round 23: keptInStore (extension-sales/content.js ~line 164) is keyed by tool only, while storage is keyed
// by page AND tool (saveDrafts reads pageKey() each save). On a site that changes its address without reloading (Gmail,
// a CRM) the rep types on one conversation, opens the next one, and the update notice says "What you typed is kept";
// the new panel opens at the new address and restores pages[newAddress]: nothing.
describe("Sales Coach panel round 23: 'kept' after the page changed its address", () => {
  it("the notice promises kept only if the new panel at this address gives it back", async () => {
    store.salesCoachToken = jwt("rep-a");
    history.replaceState({}, "", "/inbox/thread-1");
    mount();
    await flush();
    tool("Suggested Response").click();
    await flush();
    type($("sc-inval") as HTMLTextAreaElement, "Offer the onboarding waiver");
    await flush();
    history.pushState({}, "", "/inbox/thread-2"); // the rep opens the next conversation; the panel stays
    delete chromeRuntime().id; // the update
    await wait(1700);
    const promisesKept = /What you typed is kept/.test($("sc-out")!.textContent ?? "");

    chromeRuntime().id = "test-ext";
    manifestVersion = "1.0.1";
    mount();
    await flush();
    tool("Suggested Response").click();
    await flush();
    const givenBack = ($("sc-inval") as HTMLTextAreaElement).value === "Offer the onboarding waiver";
    history.replaceState({}, "", "/");
    expect({ promisesKept, givenBack }).not.toEqual({ promisesKept: true, givenBack: false });
  });
});

// Cross-exam round 23: the notice now goes INSIDE #sc-out (out.prepend), but a run in flight keeps repainting #sc-out
// every 1.5 s (startProgress: el.innerHTML = ...). When staleWatch notices the update mid-run, the next repaint wipes
// the notice; goStale never runs again (stale latch), so the dead panel shows "Analyzing…" with no word of the update.
describe("Sales Coach panel round 23: an update during a run keeps its notice", () => {
  it("the updated-panel notice is still on screen after the progress line repaints", async () => {
    store.salesCoachToken = jwt("rep-a");
    mount();
    await flush();
    // A request that never comes back (the worker it was sent to is gone).
    chromeRuntime().sendMessage = (m: Record<string, unknown>) => {
      sent.push(m);
      return new Promise(() => {});
    };
    tool("Prospect Intel").click();
    await flush();
    delete chromeRuntime().id;
    tool("Suggested Response").click(); // any press notices the update at once
    await flush();
    expect(shadow.textContent).toContain("The Sales Coach was just updated");
    await wait(1600);
    expect(shadow.textContent).toContain("The Sales Coach was just updated");
  }, 10000);
});

// Cross-exam round 23: keptInStore is what THIS panel last wrote, not what storage holds. The same address open in a
// second tab saves its own text for the same tool over it (saveDrafts merges per page and tool), and the first tab's
// update notice still says "What you typed is kept"; the new panel gives back the other tab's words.
describe("Sales Coach panel round 23: 'kept' when another tab on the same address saved since", () => {
  it("the notice promises kept only if the new panel gives these words back", async () => {
    store.salesCoachToken = jwt("rep-a");
    mount();
    await flush();
    tool("Suggested Response").click();
    await flush();
    type($("sc-inval") as HTMLTextAreaElement, "Offer the onboarding waiver");
    await flush();
    // The second tab on the same address saves its guidance (as its own saveDrafts would).
    const s = store.salesToolDrafts as { owner: string; pages: Record<string, { at: number; tools: Record<string, string> }> };
    s.pages[PAGE] = { at: Date.now(), tools: { suggested: "Ask about their timeline" } };
    // Chrome tells every tab of a storage change, this one included, as it does for the other tab's real save.
    for (const l of changed) l({ salesToolDrafts: { newValue: structuredClone(s) } }, "local");
    delete chromeRuntime().id;
    await wait(1700);
    const promisesKept = /What you typed is kept/.test($("sc-out")!.textContent ?? "");
    chromeRuntime().id = "test-ext";
    manifestVersion = "1.0.1";
    mount();
    await flush();
    tool("Suggested Response").click();
    await flush();
    const givenBack = ($("sc-inval") as HTMLTextAreaElement).value === "Offer the onboarding waiver";
    expect({ promisesKept, givenBack }).not.toEqual({ promisesKept: true, givenBack: false });
  });
});

// Mutation survivor S2 (round 23): restoreKept's keptInStore[k] = v can be deleted with the suite green. Text given back
// from storage and left untouched IS kept; without that line the notice tells the rep it will be lost and to copy it.
describe("Sales Coach panel round 23: text given back from storage is called kept", () => {
  it("an update right after the box was restored says what is in it is kept", async () => {
    store.salesCoachToken = jwt("rep-a");
    store.salesToolDrafts = { owner: "rep-a", pages: { [PAGE]: { at: Date.now(), tools: { suggested: "Offer the onboarding waiver" } } } };
    mount();
    await flush();
    tool("Suggested Response").click();
    await flush();
    expect(($("sc-inval") as HTMLTextAreaElement).value).toBe("Offer the onboarding waiver");
    delete chromeRuntime().id;
    await wait(1700);
    expect($("sc-out")!.textContent).toContain("What you typed is kept");
  });
});

// Supervisor round 23: an update closes the stream a moment before the extension reads as gone. The panel used to fall
// back to a plain request at once: billed, sent to the new version, its answer landing nowhere, and its progress line
// wiping the notice. Now it looks again after a moment.
describe("Sales Coach panel round 23 fix: a stream cut by an update", () => {
  function streamingPort() {
    const port = {
      disconnectListeners: [] as Array<() => void>,
      onDisconnect: { addListener: (l: () => void) => port.disconnectListeners.push(l) },
      onMessage: { addListener: () => {} },
      postMessage: () => {},
      disconnect: () => {},
    };
    chromeRuntime().connect = () => port;
    return port;
  }
  const runSuggested = async () => {
    tool("Suggested Response").click();
    await flush();
    (shadow.getElementById("sc-run") as HTMLButtonElement).click();
    await flush();
  };

  it("sends no second request, says the panel was updated, and the notice stays", async () => {
    store.salesCoachToken = jwt("rep-a");
    mount();
    await flush();
    const port = streamingPort();
    await runSuggested();
    sent.length = 0;
    port.disconnectListeners.forEach((l) => l()); // the update closes the stream…
    await wait(100);
    delete chromeRuntime().id; // …and a moment later the extension reads as gone
    await wait(2000);
    expect(sent.filter((m) => m.type === "sales-tool")).toEqual([]);
    expect(shadow.textContent).toContain("The Sales Coach was just updated");
    expect(shadow.textContent).not.toContain("Drafting your response");
  }, 10000);

  it("a stream cut while the extension is still there falls back to the plain request", async () => {
    store.salesCoachToken = jwt("rep-a");
    answers = [{ status: 200, data: { reply: "Happy to walk you through onboarding.", reasoning: "" } }];
    mount();
    await flush();
    const port = streamingPort();
    await runSuggested();
    port.disconnectListeners.forEach((l) => l());
    await wait(900);
    await flush();
    expect(sent.filter((m) => m.type === "sales-tool").length).toBe(1);
    expect(shadow.textContent).not.toContain("was just updated");
  }, 10000);

  it("a run cut off by the update says it did not finish instead of a progress line", async () => {
    store.salesCoachToken = jwt("rep-a");
    mount();
    await flush();
    chromeRuntime().sendMessage = (m: Record<string, unknown>) => {
      sent.push(m);
      return new Promise(() => {});
    };
    tool("Prospect Intel").click();
    await flush();
    expect($("sc-out")!.querySelector(".sc-prog")).not.toBeNull();
    delete chromeRuntime().id;
    await wait(1700);
    expect($("sc-out")!.textContent).toContain("This run did not finish");
    expect($("sc-out")!.querySelector(".sc-prog")).toBeNull();
  }, 10000);
});

// Mutation survivors round 23 (s-req-wait, s-after-resp): the plain request path when an update cuts it.
describe("Sales Coach panel round 23 fix: a plain request cut by an update", () => {
  it("a request that fails a moment before the extension reads as gone says the panel was updated, not to check the connection", async () => {
    store.salesCoachToken = jwt("rep-a");
    mount();
    await flush();
    chromeRuntime().sendMessage = async (m: Record<string, unknown>) => {
      sent.push(m);
      if (m.type === "sales-tool") {
        setTimeout(() => delete chromeRuntime().id, 100); // the extension reads as gone just after the request fails
        throw new Error("Extension context invalidated.");
      }
      return { ok: true };
    };
    tool("Prospect Intel").click();
    await wait(900);
    await flush();
    expect(shadow.textContent).not.toContain("Couldn't reach the Sales Coach");
    expect(shadow.textContent).toContain("The Sales Coach was just updated");
  }, 10000);

  it("an answer that lands after the panel was retired does not replace the update notice", async () => {
    store.salesCoachToken = jwt("rep-a");
    mount();
    await flush();
    let answer: (v: unknown) => void = () => {};
    chromeRuntime().sendMessage = (m: Record<string, unknown>) => {
      sent.push(m);
      if (m.type === "sales-tool") return new Promise((r) => (answer = r));
      return Promise.resolve({ ok: true });
    };
    tool("Prospect Intel").click();
    await flush();
    delete chromeRuntime().id;
    await wait(1700);
    expect(shadow.textContent).toContain("The Sales Coach was just updated");
    answer({ status: 402, data: { error: "Your plan doesn't include the Sales Coach extension." } });
    await flush();
    expect(shadow.textContent).toContain("The Sales Coach was just updated");
    expect(shadow.textContent).not.toContain("Your plan doesn't include");
  }, 10000);
});
