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
const flush = async (n = 6) => {
  for (let i = 0; i < n; i++) await vi.advanceTimersByTimeAsync(0);
};
const $ = (id: string) => shadow.getElementById(id) as HTMLElement | null;
const tool = (label: string) => Array.from(shadow.querySelectorAll<HTMLButtonElement>(".sc-tool")).find((b) => b.textContent === label)!;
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

// Cross-exam round 24: goStale marks only a `.sc-prog` progress line as "did not finish". Once the first words of a
// Suggested Response have streamed, the progress line is gone and #sc-out holds the half-formed reply with a blinking
// caret. An update that cuts the stream then leaves a half sentence under the "Suggested response" heading, still
// blinking as if it were being written, with nothing saying it was cut off (the C.A.R.E panel removes its .spin and
// says so in the same case).
describe("Sales Coach panel round 24: an update cuts a stream that has started writing", () => {
  it("the half-written reply is marked as not finished and stops looking live", async () => {
    store.salesCoachToken = jwt("rep-a");
    mount();
    await flush();
    const port = {
      disconnectListeners: [] as Array<() => void>,
      messageListeners: [] as Array<(m: unknown) => void>,
      onDisconnect: { addListener: (l: () => void) => port.disconnectListeners.push(l) },
      onMessage: { addListener: (l: (m: unknown) => void) => port.messageListeners.push(l) },
      postMessage: () => {},
      disconnect: () => {},
    };
    chromeRuntime().connect = () => port;
    tool("Suggested Response").click();
    await flush();
    (shadow.getElementById("sc-run") as HTMLButtonElement).click();
    await flush();
    port.messageListeners.forEach((l) => l({ type: "delta", text: "Happy to waive the onboarding fee if you" }));
    await flush();
    expect($("sc-out")!.querySelector(".sc-caret")).not.toBeNull();
    port.disconnectListeners.forEach((l) => l()); // the update closes the stream…
    await vi.advanceTimersByTimeAsync(100);
    delete chromeRuntime().id; // …and the extension reads as gone
    await vi.advanceTimersByTimeAsync(2000);
    expect(shadow.textContent).toContain("The Sales Coach was just updated");
    expect($("sc-out")!.querySelector(".sc-caret")).toBeNull();
    expect($("sc-out")!.textContent).toContain("This run did not finish");
  }, 10000);
});

// Mutation survivors round 24 (s-upl-wait, s-upl-gone, s-upl-afterresp): the round-23 settle-and-look-again lines in
// extractUpload (extension-sales/content.js ~line 393-400) can each be removed with the suite green. These drive the
// upload path ("Read again" after a signed-out upload re-enters extractUpload with no file picker).
describe("Sales Coach panel round 24: an upload read cut by an update", () => {
  async function signedOutUpload() {
    store.salesCoachToken = jwt("rep-a");
    answers = [{ status: 401, data: {} }];
    mount();
    await flush();
    const input = shadow.getElementById("sc-file") as HTMLInputElement | null;
    const file = new File(["Prospect: price?"], "chat.txt", { type: "text/plain" });
    Object.defineProperty(input!, "files", { value: [file], configurable: true });
    input!.dispatchEvent(new Event("change"));
    await vi.advanceTimersByTimeAsync(50);
    await flush();
    const again = Array.from(shadow.querySelectorAll<HTMLButtonElement>("button")).find((b) => /again/.test(b.textContent ?? ""));
    expect(again).toBeTruthy();
    return again!;
  }

  it("a read that fails a moment before the extension reads as gone says the panel was updated", async () => {
    const again = await signedOutUpload();
    chromeRuntime().sendMessage = async (m: Record<string, unknown>) => {
      sent.push(m);
      if (m.type === "sales-extract") {
        setTimeout(() => delete chromeRuntime().id, 100);
        throw new Error("Extension context invalidated.");
      }
      return { ok: true };
    };
    again.click();
    await vi.advanceTimersByTimeAsync(900);
    await flush();
    expect(shadow.textContent).not.toContain("Couldn't reach the Sales Coach to read that file");
    expect(shadow.textContent).toContain("The Sales Coach was just updated");
  }, 10000);

  it("a read that fails with the extension already gone says the panel was updated", async () => {
    const again = await signedOutUpload();
    chromeRuntime().sendMessage = async (m: Record<string, unknown>) => {
      sent.push(m);
      if (m.type === "sales-extract") {
        delete chromeRuntime().id;
        throw new Error("Extension context invalidated.");
      }
      return { ok: true };
    };
    again.click();
    await vi.advanceTimersByTimeAsync(900);
    await flush();
    expect(shadow.textContent).not.toContain("Couldn't reach the Sales Coach to read that file");
    expect(shadow.textContent).toContain("The Sales Coach was just updated");
  }, 10000);

  it("an answer that lands after the panel was retired does not show under the update notice", async () => {
    const again = await signedOutUpload();
    let answer: (v: unknown) => void = () => {};
    chromeRuntime().sendMessage = (m: Record<string, unknown>) => {
      sent.push(m);
      if (m.type === "sales-extract") return new Promise((r) => (answer = r));
      return Promise.resolve({ ok: true });
    };
    again.click();
    await flush();
    delete chromeRuntime().id;
    await vi.advanceTimersByTimeAsync(1700);
    expect(shadow.textContent).toContain("The Sales Coach was just updated");
    answer({ status: 500, data: { error: "The file reader is busy, try again." } });
    await flush();
    expect(shadow.textContent).not.toContain("The file reader is busy");
  }, 10000);
});

// Mutation survivor round 24 (s-prog-guard): the record calls startProgress's `if (stale) return () => {}` unreachable
// ("every caller checks alive() synchronously just before, with nothing awaited in between"). runTool checks alive()
// BEFORE `await getToken()`; runToolStreaming (and its startProgress) runs after that await with no second check. If the
// panel is retired while the token is being read, the progress line paints over the update notice.
describe("Sales Coach panel round 24: retired while the token is being read", () => {
  it("the update notice is still there after the run that was waiting on the token goes on", async () => {
    store.salesCoachToken = jwt("rep-a");
    mount();
    await flush();
    tool("Suggested Response").click();
    await flush();
    const local = (globalThis as unknown as { chrome: { storage: { local: { get: (k: unknown) => Promise<unknown> } } } }).chrome.storage.local;
    const realGet = local.get;
    let letTokenThrough: () => void = () => {};
    local.get = async (k: unknown) => {
      if (k === "salesCoachToken") await new Promise<void>((r) => (letTokenThrough = r));
      return realGet(k);
    };
    chromeRuntime().connect = () => ({
      onDisconnect: { addListener: () => {} },
      onMessage: { addListener: () => {} },
      postMessage: () => {},
      disconnect: () => {},
    });
    (shadow.getElementById("sc-run") as HTMLButtonElement).click();
    await flush();
    delete chromeRuntime().id;
    tool("Prospect Intel").click(); // any press retires the panel
    await flush();
    expect(shadow.textContent).toContain("The Sales Coach was just updated");
    letTokenThrough();
    await flush();
    expect(shadow.textContent).toContain("The Sales Coach was just updated");
  }, 10000);
});

// Mutation survivor round 24 (s-post-true): runToolStreaming's postMessage catch calls fallback(true). An update that
// cuts the port as the start message goes out is the same cut as a disconnect; fallback() without the settle sends the
// plain request at once, while the extension still reads as present, to the version that is replacing it.
describe("Sales Coach panel round 24: the start message cut by an update", () => {
  it("sends no plain request and says the panel was updated", async () => {
    store.salesCoachToken = jwt("rep-a");
    mount();
    await flush();
    chromeRuntime().connect = () => ({
      onDisconnect: { addListener: () => {} },
      onMessage: { addListener: () => {} },
      postMessage: () => {
        setTimeout(() => delete chromeRuntime().id, 100);
        throw new Error("Attempting to use a disconnected port object");
      },
      disconnect: () => {},
    });
    tool("Suggested Response").click();
    await flush();
    sent.length = 0;
    (shadow.getElementById("sc-run") as HTMLButtonElement).click();
    await vi.advanceTimersByTimeAsync(2000);
    expect(sent.filter((m) => m.type === "sales-tool")).toEqual([]);
    expect(shadow.textContent).toContain("The Sales Coach was just updated");
  }, 10000);
});
