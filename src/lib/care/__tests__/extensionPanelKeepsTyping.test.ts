// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach } from "vitest";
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
  for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0));
};
const $ = (id: string) => shadow.getElementById(id) as HTMLElement | null;
const tool = (label: string) =>
  Array.from(shadow.querySelectorAll<HTMLButtonElement>(".tool")).find((b) => b.textContent?.includes(label))!;
async function setToken(token: string | null) {
  if (token) store.careToken = token;
  else delete store.careToken;
  for (const l of changed) l({ careToken: { newValue: token ?? undefined } }, "local");
  await flush();
}
// What is kept for this page (owner- and page-keyed since cross-exam round 18).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const keptTools = () => Object.values(((store.careToolDrafts as any)?.pages ?? {}) as Record<string, { tools: Record<string, string> }>)[0]?.tools ?? {};
// A token as the worker stores it: a JWT whose payload names the person (sub).
const jwt = (sub: string) => `h.${btoa(JSON.stringify({ sub })).replace(/=+$/, "")}.s`;
function type(ta: HTMLTextAreaElement, v: string) {
  ta.value = v;
  ta.dispatchEvent(new Event("input"));
}

beforeEach(() => {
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
  Element.prototype.attachShadow = realAttach;
  document.getElementById("care-ext-overlay-host")?.remove();
  delete (globalThis as { __careConfigLoaded?: boolean }).__careConfigLoaded;
  delete (globalThis as { chrome?: unknown }).chrome;
});

describe("C.A.R.E extension panel: what the agent typed survives the sign-in", () => {
  it("an ended sign-in keeps the Formulate text on screen, signs in in a small window, and the text is still there after", async () => {
    mount();
    await flush();
    tool("Formulate").click();
    await flush();
    const ta = $("toolInput") as HTMLTextAreaElement;
    type(ta, "Refund approved, it takes 5 days");

    answers.push({ status: 401, data: { error: "Not authenticated." } });
    ($("toolRun") as HTMLButtonElement).click();
    await flush();
    await setToken(null); // the worker cleared the session
    await new Promise((r) => setTimeout(r, 700)); // past the old 600 ms rebuild
    await flush();

    // Same box, same text: nothing was rebuilt.
    expect($("toolInput")).toBe(ta);
    expect(ta.value).toBe("Refund approved, it takes 5 days");
    expect($("result")!.textContent).toContain("Your sign-in has ended");
    expect($("result")!.textContent).toContain("what you typed stays here");
    expect($("signBar")).toBeTruthy();
    expect($("signInBtn")).toBeNull(); // not the Sign in screen
    expect(sent.find((m) => m.type === "care-tool")).toMatchObject({ endpoint: "/api/care/extension/formulate", intent: "Refund approved, it takes 5 days" });

    ($("signBarBtn") as HTMLButtonElement).click();
    expect(sent.at(-1)).toEqual({ type: "open-connect" });

    await setToken("tok2");
    expect($("signBar")).toBeNull();
    expect($("toolInput")).toBe(ta);
    expect(ta.value).toBe("Refund approved, it takes 5 days");
    expect($("result")!.textContent).toContain("signed in again");

    answers.push({ status: 200, data: { reply: "Good news: your refund is approved.", reasoning: "Lead with the outcome" } });
    ($("toolRun") as HTMLButtonElement).click();
    await flush();
    expect($("result")!.textContent).toContain("Good news: your refund is approved.");
    expect(($("toolInput") as HTMLTextAreaElement).value).toBe("Refund approved, it takes 5 days");
  });

  it("the typed text is kept in the extension's storage until the tool runs, and comes back in a fresh panel", async () => {
    mount();
    await flush();
    tool("Formulate").click();
    await flush();
    type($("toolInput") as HTMLTextAreaElement, "Half a thought");
    await flush();
    expect(keptTools()).toEqual({ formulate: "Half a thought" });

    // The page reloads (or the panel is closed) mid sign-in: a new panel shows it back.
    document.getElementById("care-ext-overlay-host")?.remove();
    delete (globalThis as { __careConfigLoaded?: boolean }).__careConfigLoaded;
    mount();
    await flush();
    tool("Formulate").click();
    await flush();
    expect(($("toolInput") as HTMLTextAreaElement).value).toBe("Half a thought");

    answers.push({ status: 200, data: { reply: "Sent text" } });
    ($("toolRun") as HTMLButtonElement).click();
    await flush();
    expect(keptTools()).toEqual({});
    expect(($("toolInput") as HTMLTextAreaElement).value).toBe("Half a thought");
  });

  it("a failed run or another tool never loses the text, and each tool keeps its own", async () => {
    mount();
    await flush();
    tool("Ask Coach").click();
    await flush();
    type($("toolInput") as HTMLTextAreaElement, "My draft reply");
    answers.push({ status: 500, data: { error: "Something broke." } });
    ($("toolRun") as HTMLButtonElement).click();
    await flush();
    expect($("result")!.textContent).toContain("Something broke.");
    expect(($("toolInput") as HTMLTextAreaElement).value).toBe("My draft reply");

    tool("Formulate").click();
    await flush();
    expect(($("toolInput") as HTMLTextAreaElement).value).toBe("");
    type($("toolInput") as HTMLTextAreaElement, "My intent");
    answers.push({ status: 200, data: { summary: "A summary" } });
    tool("Summarize").click();
    await flush();
    expect($("toolForm")!.classList.contains("hide")).toBe(true);
    tool("Ask Coach").click();
    await flush();
    expect(($("toolInput") as HTMLTextAreaElement).value).toBe("My draft reply");
    tool("Formulate").click();
    await flush();
    expect(($("toolInput") as HTMLTextAreaElement).value).toBe("My intent");
  });

  it("Disconnect, which is chosen, goes to the Sign in screen and forgets the kept text", async () => {
    mount();
    await flush();
    tool("Formulate").click();
    await flush();
    type($("toolInput") as HTMLTextAreaElement, "Private words");
    await flush();
    ($("dcBtn") as HTMLElement).click();
    await flush();
    await setToken(null);
    expect($("signInBtn")).toBeTruthy();
    expect(store.careToolDrafts).toBeUndefined();
  });

  // Cross-exam round 18, adapted from the cross-examiner's tests.
  it("BLEED: a different person signing in on this browser never sees the last person's typed text", async () => {
    store.careToken = jwt("person-a");
    mount();
    await flush();
    tool("Formulate").click();
    await flush();
    type($("toolInput") as HTMLTextAreaElement, "Person A: customer 4411 gets a refund");
    await flush();
    await setToken(null);
    document.getElementById("care-ext-overlay-host")?.remove();
    delete (globalThis as { __careConfigLoaded?: boolean }).__careConfigLoaded;
    store.careToken = jwt("person-b");
    mount();
    await flush();
    tool("Formulate").click();
    await flush();
    expect(($("toolInput") as HTMLTextAreaElement).value).toBe("");
    expect(store.careToolDrafts).toBeUndefined();
  });

  it("BLEED, panel open: a different person's sign-in clears the last person's text and results from the panel", async () => {
    store.careToken = jwt("person-a");
    mount();
    await flush();
    tool("Formulate").click();
    await flush();
    type($("toolInput") as HTMLTextAreaElement, "Person A words");
    answers.push({ status: 200, data: { reply: "Person A result" } });
    ($("toolRun") as HTMLButtonElement).click();
    await flush();
    await setToken(null);
    await setToken(jwt("person-b"));
    expect(shadow.textContent).not.toContain("Person A words");
    expect(shadow.textContent).not.toContain("Person A result");
    tool("Formulate").click();
    await flush();
    expect(($("toolInput") as HTMLTextAreaElement).value).toBe("");
  });

  it("the same person signing in again gets their text back after a reload", async () => {
    store.careToken = jwt("person-a");
    mount();
    await flush();
    tool("Formulate").click();
    await flush();
    type($("toolInput") as HTMLTextAreaElement, "Still mine");
    await flush();
    await setToken(null);
    document.getElementById("care-ext-overlay-host")?.remove();
    delete (globalThis as { __careConfigLoaded?: boolean }).__careConfigLoaded;
    store.careToken = jwt("person-a");
    mount();
    await flush();
    tool("Formulate").click();
    await flush();
    expect(($("toolInput") as HTMLTextAreaElement).value).toBe("Still mine");
  });

  it("TRIM: a successful run of text ending in a newline is no longer kept", async () => {
    mount();
    await flush();
    tool("Formulate").click();
    await flush();
    type($("toolInput") as HTMLTextAreaElement, "Refund approved\n");
    answers.push({ status: 200, data: { reply: "ok" } });
    ($("toolRun") as HTMLButtonElement).click();
    await flush();
    expect(keptTools()).toEqual({});
  });

  it("TWO TABS: a second panel's typing never removes the first panel's kept text", async () => {
    mount();
    await flush();
    const shadowA = shadow;
    document.getElementById("care-ext-overlay-host")!.id = "tabA-host";
    delete (globalThis as { __careConfigLoaded?: boolean }).__careConfigLoaded;
    mount();
    await flush();
    const shadowB = shadow;
    const toolIn = (sh: ShadowRoot, label: string) => Array.from(sh.querySelectorAll<HTMLButtonElement>(".tool")).find((b) => b.textContent?.includes(label))!;
    toolIn(shadowA, "Formulate").click();
    await flush();
    type(shadowA.getElementById("toolInput") as HTMLTextAreaElement, "Tab A intent");
    await flush();
    toolIn(shadowB, "Ask Coach").click();
    await flush();
    type(shadowB.getElementById("toolInput") as HTMLTextAreaElement, "Tab B draft");
    await flush();
    document.getElementById("tabA-host")?.remove();
    expect(keptTools()).toEqual({ formulate: "Tab A intent", coach: "Tab B draft" });
  });
});
