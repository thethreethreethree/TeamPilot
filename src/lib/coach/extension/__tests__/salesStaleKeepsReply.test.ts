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
function type(ta: HTMLTextAreaElement, v: string) {
  ta.value = v;
  ta.dispatchEvent(new Event("input"));
}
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


// Cross-exam round 22: goStale (extension-sales/content.js ~line 79) tells the rep "What you typed is kept: click the
// Sales Coach icon in the toolbar to open the new panel." After a run, ranWith() has already taken the text out of
// storage (it stays only in the dead box), so the new panel opens with an empty box: the sentence is false.
describe("Sales Coach panel: the updated-panel notice only promises what is kept", () => {
  const chromeRuntime = () => (globalThis as unknown as { chrome: { runtime: Record<string, unknown> } }).chrome.runtime;
  it("after a run, an update says the box text is kept only if the new panel gives it back", async () => {
    store.salesCoachToken = jwt("rep-a");
    mount();
    await flush();
    tool("Suggested Response").click();
    await flush();
    type($("sc-inval") as HTMLTextAreaElement, "Lead with the onboarding waiver");
    await flush();
    answers.push({ status: 200, data: { reply: "Happy to waive it.", reasoning: "Lead with value" } });
    ($("sc-run") as HTMLButtonElement).click();
    await flush();
    expect(($("sc-inval") as HTMLTextAreaElement).value).toBe("Lead with the onboarding waiver");

    delete chromeRuntime().id; // the update
    tool("Suggested Response").click();
    await flush();
    const notice = $("sc-out")!.textContent ?? "";
    const promisesKept = /What you typed is kept/.test(notice);

    chromeRuntime().id = "test-ext";
    manifestVersion = "1.0.1";
    mount();
    await flush();
    tool("Suggested Response").click();
    await flush();
    const givenBack = ($("sc-inval") as HTMLTextAreaElement).value === "Lead with the onboarding waiver";
    // Either the words come back, or the notice did not promise they would.
    expect(promisesKept && !givenBack).toBe(false);
  });
});

// Cross-exam round 22: goStale replaces #sc-out wholesale (out.innerHTML = notice), so a Suggested Response the rep has
// not copied yet vanishes the moment staleWatch notices an update (no press needed), and the new panel does not have it.
describe("Sales Coach panel: an update does not take away a reply the Coach already wrote", () => {
  const chromeRuntime = () => (globalThis as unknown as { chrome: { runtime: Record<string, unknown> } }).chrome.runtime;
  it("the finished reply is still on the dead panel to copy", async () => {
    store.salesCoachToken = jwt("rep-a");
    mount();
    await flush();
    tool("Suggested Response").click();
    await flush();
    answers.push({ status: 200, data: { reply: "Happy to waive the onboarding fee for ten seats.", reasoning: "Lead with value" } });
    ($("sc-run") as HTMLButtonElement).click();
    await flush();
    expect($("sc-out")!.textContent).toContain("Happy to waive the onboarding fee");
    delete chromeRuntime().id; // the update, noticed by staleWatch with no press
    await vi.advanceTimersByTimeAsync(1700);
    expect(shadow.textContent).toContain("The Sales Coach was just updated");
    expect(shadow.textContent).toContain("Happy to waive the onboarding fee");
  });
});

describe("Sales Coach panel: what the update notice says, by state (round 22)", () => {
  const chromeRuntime = () => (globalThis as unknown as { chrome: { runtime: Record<string, unknown> } }).chrome.runtime;
  const gone = async () => {
    delete chromeRuntime().id;
    await vi.advanceTimersByTimeAsync(1700);
  };
  it("after a run: says to copy it first, and offers the copy", async () => {
    store.salesCoachToken = jwt("rep-a");
    mount();
    await flush();
    tool("Suggested Response").click();
    await flush();
    type($("sc-inval") as HTMLTextAreaElement, "Lead with the onboarding waiver");
    await flush();
    answers.push({ status: 200, data: { reply: "Happy to waive it.", reasoning: "Lead with value" } });
    ($("sc-run") as HTMLButtonElement).click();
    await flush(10);
    await gone();
    const said = $("sc-stalenote")!.textContent ?? "";
    expect(said).toContain("will not be in the new panel: copy it first");
    expect(said).not.toContain("is kept");
    expect($("sc-copy-typed")).not.toBeNull();
  });
  it("typed and saved: says it is kept", async () => {
    store.salesCoachToken = jwt("rep-a");
    mount();
    await flush();
    tool("Suggested Response").click();
    await flush();
    type($("sc-inval") as HTMLTextAreaElement, "Lead with the onboarding waiver");
    await flush();
    await gone();
    expect($("sc-stalenote")!.textContent).toContain("What you typed is kept");
  });
  it("an empty box promises nothing, and the dead buttons are disabled and dimmed", async () => {
    store.salesCoachToken = jwt("rep-a");
    mount();
    await flush();
    tool("Suggested Response").click();
    await flush();
    await gone();
    const said = $("sc-stalenote")!.textContent ?? "";
    expect(said).not.toContain("kept");
    expect(said).toContain("Click the Sales Coach icon");
    expect(($("sc-run") as HTMLButtonElement).disabled).toBe(true);
    expect(shadow.innerHTML).toMatch(/\.sc-tool:disabled, \.sc-run:disabled[^{]*\{[^}]*opacity:\.45/);
  });
});
