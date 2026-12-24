// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach } from "vitest";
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
  for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0));
};
const $ = (id: string) => shadow.getElementById(id) as HTMLElement | null;
const tool = (label: string) => Array.from(shadow.querySelectorAll<HTMLButtonElement>(".sc-tool")).find((b) => b.textContent === label)!;
function type(ta: HTMLTextAreaElement, v: string) {
  ta.value = v;
  ta.dispatchEvent(new Event("input"));
}
const jwt = (sub: string) => `h.${btoa(JSON.stringify({ sub })).replace(/=+$/, "")}.s`;

beforeEach(() => {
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
      id: "test-ext",
      // No connect: the request path (streaming has its own tests).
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
  Element.prototype.attachShadow = realAttach;
  document.getElementById("sales-coach-ext-overlay-host")?.remove();
  delete (globalThis as { __salesCoachConfigLoaded?: boolean }).__salesCoachConfigLoaded;
  delete (globalThis as { chrome?: unknown }).chrome;
  delete (window as { __salesStorageListener?: unknown }).__salesStorageListener;
});


const signInNow = (sub: string) => {
  store.salesCoachToken = jwt(sub);
  for (const l of changed) l({ salesCoachToken: { newValue: jwt(sub) } }, "local");
};

// Cross-exam round 21: extension-sales/content.js draftsLoaded (lines ~100-116) reads the token, then storage, and only
// then sets draftOwner/restorePending. A sign-in heard by onStorage in between is overwritten: draftOwner goes back to
// the LAST person and restorePending is set although someone is signed in.
describe("Sales Coach panel: a sign-in heard while the kept text is still loading", () => {
  it("rep B signs in the moment the panel opens signed out; what B types is not handed to rep A later", async () => {
    delete store.salesCoachToken;
    store.salesToolDrafts = { owner: "rep-a", pages: {} };
    mount();
    // No flush: draftsLoaded is still awaiting getToken/readStore.
    signInNow("rep-b");
    await flush(10);
    tool("Suggested Response").click();
    await flush();
    type($("sc-inval") as HTMLTextAreaElement, "Rep B private angle");
    await flush(10);
    // B's words are B's: never stored under A's name.
    const s = store.salesToolDrafts as { owner?: string } | undefined;
    expect(s?.owner).toBe("rep-b");
  });
});
