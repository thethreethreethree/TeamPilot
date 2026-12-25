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
const PAGE = location.host + location.pathname + location.search + location.hash;
/** The kept text of this page, per tool, from the stored { owner, pages } shape. */
function keptTools(): Record<string, string> | undefined {
  const s = store.salesToolDrafts as { pages?: Record<string, { tools?: Record<string, string> }> } | undefined;
  return s?.pages?.[PAGE]?.tools;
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

describe("Sales Coach panel: what the rep typed survives", () => {
  it("switching tools and back keeps the guidance; an ended sign-in keeps it and opens nothing by itself", async () => {
    mount();
    await flush();
    tool("Suggested Response").click();
    await flush();
    type($("sc-inval") as HTMLTextAreaElement, "Lead with the onboarding fee waiver");

    answers.push({ status: 200, data: { dissect: { hasSignal: true, summary: "Comparing vendors" } } });
    tool("Prospect Intel").click();
    await flush();
    tool("Suggested Response").click();
    await flush();
    expect(($("sc-inval") as HTMLTextAreaElement).value).toBe("Lead with the onboarding fee waiver");

    answers.push({ status: 401, data: { error: "Not authenticated." } });
    ($("sc-run") as HTMLButtonElement).click();
    await flush();
    expect(($("sc-inval") as HTMLTextAreaElement).value).toBe("Lead with the onboarding fee waiver");
    expect($("sc-out")!.textContent).toContain("what you typed stays here");
    expect(sent.some((m) => m.type === "open-connect")).toBe(false);
    ($("sc-signin") as HTMLButtonElement).click();
    expect(sent.at(-1)).toEqual({ type: "open-connect" });

    store.salesCoachToken = "tok2";
    for (const l of changed) l({ salesCoachToken: { newValue: "tok2" } }, "local");
    expect($("sc-out")!.textContent).toContain("signed in again");
    expect(($("sc-inval") as HTMLTextAreaElement).value).toBe("Lead with the onboarding fee waiver");
  });

  it("signed out before a run: says so with a button, and does not switch the rep to another tab", async () => {
    delete store.salesCoachToken;
    mount();
    await flush();
    tool("Suggested Response").click();
    await flush();
    type($("sc-inval") as HTMLTextAreaElement, "My draft");
    ($("sc-run") as HTMLButtonElement).click();
    await flush();
    expect(sent.some((m) => m.type === "open-connect")).toBe(false);
    expect($("sc-signin")!.textContent).toBe("Sign in (opens a small window)");
    expect(($("sc-inval") as HTMLTextAreaElement).value).toBe("My draft");
  });

  it("the toolbar icon hides and shows the panel instead of removing it, and typed text comes back in a fresh panel", async () => {
    mount();
    await flush();
    tool("Suggested Response").click();
    await flush();
    type($("sc-inval") as HTMLTextAreaElement, "Half a thought");
    await flush();
    expect(keptTools()).toEqual({ suggested: "Half a thought" });
    const host = document.getElementById("sales-coach-ext-overlay-host")!;
    // eslint-disable-next-line no-eval
    (0, eval)(CONTENT); // second toolbar click
    expect(document.getElementById("sales-coach-ext-overlay-host")).toBe(host);
    expect(host.style.display).toBe("none");
    // eslint-disable-next-line no-eval
    (0, eval)(CONTENT); // third click shows it again, as it was
    expect(host.style.display).toBe("");
    expect(($("sc-inval") as HTMLTextAreaElement).value).toBe("Half a thought");

    host.remove(); // ✕, or a page reload
    mount();
    await flush();
    tool("Suggested Response").click();
    await flush();
    expect(($("sc-inval") as HTMLTextAreaElement).value).toBe("Half a thought");

    answers.push({ status: 200, data: { reply: "Happy to waive it.", reasoning: "Lead with value" } });
    ($("sc-run") as HTMLButtonElement).click();
    await flush();
    expect($("sc-out")!.textContent).toContain("Happy to waive it.");
    expect(keptTools()).toBeUndefined();
    expect(($("sc-inval") as HTMLTextAreaElement).value).toBe("Half a thought");
  });

  it("an upload refused because the sign-in ended is kept, and reads again with one press after signing in", async () => {
    mount();
    await flush();
    const file = new File(["Prospect: price?"], "thread.txt", { type: "text/plain" });
    const input = $("sc-file") as HTMLInputElement;
    Object.defineProperty(input, "files", { value: [file], configurable: true });
    answers.push({ status: 401, data: { error: "Not authenticated." } });
    input.dispatchEvent(new Event("change"));
    await flush(12);
    expect($("sc-selinfo")!.textContent).toContain("“thread.txt” was not read yet");
    expect(sent.some((m) => m.type === "open-connect")).toBe(false);
    const again = Array.from(shadow.querySelectorAll<HTMLButtonElement>("#sc-selinfo button")).find((b) => b.textContent?.startsWith("Read"))!;
    answers.push({ status: 200, data: { text: "Prospect: what does onboarding cost? Rep: let me check." } });
    again.click();
    await flush(12);
    const extracts = sent.filter((m) => m.type === "sales-extract");
    expect(extracts).toHaveLength(2);
    expect(extracts[1]).toMatchObject({ filename: "thread.txt", b64: extracts[0]!.b64 });
    expect($("sc-selinfo")!.textContent).toContain("55 characters captured");
  });

  it("a different person signing in clears the last person's typed text from the panel and from storage", async () => {
    store.salesCoachToken = jwt("rep-a");
    mount();
    await flush();
    tool("Suggested Response").click();
    await flush();
    type($("sc-inval") as HTMLTextAreaElement, "Rep A private note");
    await flush();
    expect((store.salesToolDrafts as { owner?: string }).owner).toBe("rep-a");

    store.salesCoachToken = jwt("rep-b");
    for (const l of changed) l({ salesCoachToken: { newValue: jwt("rep-b") } }, "local");
    await flush();
    expect(($("sc-inval") as HTMLTextAreaElement).value).toBe("");
    expect(store.salesToolDrafts).toBeUndefined();
    expect($("sc-out")!.textContent).toContain("Signed in. Pick a tool to start.");
  });

  it("kept text from one person is not given to a different person who opens a fresh panel", async () => {
    store.salesCoachToken = jwt("rep-b");
    store.salesToolDrafts = { owner: "rep-a", pages: { [PAGE]: { at: 1, tools: { suggested: "Rep A private note" } } } };
    mount();
    await flush();
    tool("Suggested Response").click();
    await flush();
    expect(($("sc-inval") as HTMLTextAreaElement).value).toBe("");
    expect(store.salesToolDrafts).toBeUndefined();
  });

  it("the same person signing in again keeps their typed text", async () => {
    store.salesCoachToken = jwt("rep-a");
    mount();
    await flush();
    tool("Suggested Response").click();
    await flush();
    type($("sc-inval") as HTMLTextAreaElement, "Still mine");
    await flush();
    store.salesCoachToken = jwt("rep-a");
    for (const l of changed) l({ salesCoachToken: { newValue: jwt("rep-a") } }, "local");
    await flush();
    expect(($("sc-inval") as HTMLTextAreaElement).value).toBe("Still mine");
    expect(keptTools()).toEqual({ suggested: "Still mine" });
  });

  it("opening and closing the panel again and again leaves one storage listener", async () => {
    mount();
    await flush();
    const before = changed.length;
    for (let i = 0; i < 3; i++) {
      document.getElementById("sales-coach-ext-overlay-host")!.remove();
      mount();
      await flush();
    }
    expect(changed.length).toBe(before);
  });

  it("another tab's kept text is neither shown here nor overwritten by this tab", async () => {
    store.salesCoachToken = jwt("rep-a");
    store.salesToolDrafts = { owner: "rep-a", pages: { "other.example/thread": { at: 1, tools: { suggested: "Other tab" } } } };
    mount();
    await flush();
    tool("Suggested Response").click();
    await flush();
    expect(($("sc-inval") as HTMLTextAreaElement).value).toBe("");
    type($("sc-inval") as HTMLTextAreaElement, "This tab");
    await flush();
    const pages = (store.salesToolDrafts as { pages: Record<string, { tools: Record<string, string> }> }).pages;
    expect(pages["other.example/thread"]!.tools).toEqual({ suggested: "Other tab" });
    expect(pages[PAGE]!.tools).toEqual({ suggested: "This tab" });
  });
});

describe("Sales Coach panel: pages and people (supervisor and cross-exam round 19)", () => {
  const signIn = async (sub: string) => {
    store.salesCoachToken = jwt(sub);
    for (const l of changed) l({ salesCoachToken: { newValue: jwt(sub) } }, "local");
    await flush(10);
  };

  it("opened while signed out, the kept text is not shown until the same person signs in", async () => {
    delete store.salesCoachToken;
    store.salesToolDrafts = { owner: "rep-a", pages: { [PAGE]: { at: 1, tools: { suggested: "Rep A note" } } } };
    mount();
    await flush();
    tool("Suggested Response").click();
    await flush();
    expect(($("sc-inval") as HTMLTextAreaElement).value).toBe("");
    await signIn("rep-a");
    expect(($("sc-inval") as HTMLTextAreaElement).value).toBe("Rep A note");
  });

  it("opened while signed out, a different person signing in never sees it, and it leaves storage", async () => {
    delete store.salesCoachToken;
    store.salesToolDrafts = { owner: "rep-a", pages: { [PAGE]: { at: 1, tools: { suggested: "Rep A note" } } } };
    mount();
    await flush();
    tool("Suggested Response").click();
    await flush();
    await signIn("rep-b");
    expect(($("sc-inval") as HTMLTextAreaElement).value).toBe("");
    expect(store.salesToolDrafts).toBeUndefined();
  });

  it("a different person signing in drops the last person's waiting upload and the line about it", async () => {
    store.salesCoachToken = jwt("rep-a");
    mount();
    await flush();
    const file = new File(["Prospect: price?"], "thread.txt", { type: "text/plain" });
    const input = $("sc-file") as HTMLInputElement;
    Object.defineProperty(input, "files", { value: [file], configurable: true });
    answers.push({ status: 401, data: { error: "Not authenticated." } });
    input.dispatchEvent(new Event("change"));
    await flush(12);
    const again = Array.from(shadow.querySelectorAll<HTMLButtonElement>("#sc-selinfo button")).find((b) => b.textContent?.startsWith("Read"))!;
    await signIn("rep-b");
    expect($("sc-selinfo")!.textContent).not.toContain("thread.txt");
    again.click();
    await flush(12);
    expect(sent.filter((m) => m.type === "sales-extract")).toHaveLength(1);
  });

  it("text typed after the page changed its address without reloading is kept under the new address", async () => {
    store.salesCoachToken = jwt("rep-a");
    const start = location.href;
    try {
      mount();
      await flush();
      tool("Suggested Response").click();
      await flush();
      type($("sc-inval") as HTMLTextAreaElement, "First thread");
      await flush();
      history.pushState({}, "", "#thread-2");
      type($("sc-inval") as HTMLTextAreaElement, "Second thread");
      await flush();
      const pages = (store.salesToolDrafts as { pages: Record<string, { tools: Record<string, string> }> }).pages;
      expect(pages[PAGE]!.tools).toEqual({ suggested: "First thread" });
      expect(pages[location.host + location.pathname + location.search + "#thread-2"]!.tools).toEqual({ suggested: "Second thread" });
    } finally {
      history.replaceState({}, "", start);
    }
  });

  it("a save still on its way when a different person signs in never writes the last person's words back", async () => {
    store.salesCoachToken = jwt("rep-a");
    mount();
    await flush();
    tool("Suggested Response").click();
    await flush();
    type($("sc-inval") as HTMLTextAreaElement, "Rep A private note");
    // No flush: the save is still reading the store when rep B arrives.
    store.salesCoachToken = jwt("rep-b");
    for (const l of changed) l({ salesCoachToken: { newValue: jwt("rep-b") } }, "local");
    await flush(10);
    expect(JSON.stringify(store.salesToolDrafts ?? {})).not.toContain("Rep A private note");
  });

  // Cross-exam round 20 (converted from its test): opened signed out, nothing of the last person's was put on the panel,
  // so what is typed there belongs to whoever signs in, even a different person from the one who kept text before.
  it("opened signed out where another rep once kept text: what this rep types before signing in survives the sign-in", async () => {
    delete store.salesCoachToken;
    store.salesToolDrafts = { owner: "rep-a", pages: { "other.example/thread": { at: 1, tools: { suggested: "Rep A note" } } } };
    mount();
    await flush();
    tool("Suggested Response").click();
    await flush();
    type($("sc-inval") as HTMLTextAreaElement, "Rep B: lead with the onboarding fee waiver");
    ($("sc-run") as HTMLButtonElement).click();
    await flush();
    expect($("sc-out")!.textContent).toContain("What you typed stays here");
    await signIn("rep-b");
    expect(($("sc-inval") as HTMLTextAreaElement).value).toBe("Rep B: lead with the onboarding fee waiver");
    // Rep A's kept text is gone; rep B's is kept under rep B.
    const s = store.salesToolDrafts as { owner?: string; pages?: Record<string, { tools?: Record<string, string> }> };
    expect(s.owner).toBe("rep-b");
    expect(JSON.stringify(s.pages)).not.toContain("Rep A note");
    expect(keptTools()?.suggested).toBe("Rep B: lead with the onboarding fee waiver");
  });

  it("opened signed out, a file this rep dropped in still reads after they sign in as a different person from the last", async () => {
    delete store.salesCoachToken;
    store.salesToolDrafts = { owner: "rep-a", pages: {} };
    mount();
    await flush();
    const file = new File(["Prospect: price?"], "thread.txt", { type: "text/plain" });
    const input = $("sc-file") as HTMLInputElement;
    Object.defineProperty(input, "files", { value: [file], configurable: true });
    answers.push({ status: 401, data: { error: "Not authenticated." } });
    input.dispatchEvent(new Event("change"));
    await flush(12);
    await signIn("rep-b");
    expect($("sc-selinfo")!.textContent).toContain("thread.txt");
  });

  // Cross-exam round 20: the restore waiting for a sign-in reads storage first. A different person signing in before
  // that read answers must not get the last person's words when it does.
  it("the same person signs in and, before their kept text is read back, a different person signs in: nothing is given back", async () => {
    delete store.salesCoachToken;
    store.salesToolDrafts = { owner: "rep-a", pages: { [PAGE]: { at: 1, tools: { suggested: "Rep A note" } } } };
    mount();
    await flush();
    tool("Suggested Response").click();
    await flush();
    store.salesCoachToken = jwt("rep-a");
    for (const l of changed) l({ salesCoachToken: { newValue: jwt("rep-a") } }, "local");
    store.salesCoachToken = jwt("rep-b");
    for (const l of changed) l({ salesCoachToken: { newValue: jwt("rep-b") } }, "local");
    await flush(10);
    expect(($("sc-inval") as HTMLTextAreaElement).value).toBe("");
  });
});

describe("Sales Coach panel: an extension update under an open panel (supervisor round 21)", () => {
  const chromeRuntime = () => (globalThis as unknown as { chrome: { runtime: Record<string, unknown> } }).chrome.runtime;
  const host = () => document.getElementById("sales-coach-ext-overlay-host") as HTMLElement;

  it("says it was updated instead of asking to sign in, stops taking typing, and the icon replaces it with one that gives the text back", async () => {
    store.salesCoachToken = jwt("rep-a");
    mount();
    await flush();
    tool("Suggested Response").click();
    await flush();
    type($("sc-inval") as HTMLTextAreaElement, "Ten seats at the team price if they sign by Friday");
    await flush();
    const before = host();

    // The update: the old panel loses its link to the extension.
    delete chromeRuntime().id;
    ($("sc-run") as HTMLButtonElement).click();
    await flush();
    const out = $("sc-out")!.textContent ?? "";
    expect(out).toContain("The Sales Coach was just updated");
    expect(out).not.toContain("Sign in");
    expect(($("sc-inval") as HTMLTextAreaElement).readOnly).toBe(true);
    expect($("sc-copy-typed")).not.toBeNull();
    expect(before.dataset.stale).toBe("1");
    expect(sent.filter((m) => m.type === "sales-tool")).toHaveLength(0);

    // The new version's icon click: the dead panel goes and a working one gives the kept text back.
    chromeRuntime().id = "test-ext";
    manifestVersion = "1.0.1";
    mount();
    await flush();
    expect(document.querySelectorAll("#sales-coach-ext-overlay-host")).toHaveLength(1);
    expect(host()).not.toBe(before);
    tool("Suggested Response").click();
    await flush();
    expect(($("sc-inval") as HTMLTextAreaElement).value).toBe("Ten seats at the team price if they sign by Friday");
  });

  it("a sign-in press on a panel whose extension is gone says so and throws nothing", async () => {
    delete store.salesCoachToken;
    mount();
    await flush();
    tool("Suggested Response").click();
    await flush();
    ($("sc-run") as HTMLButtonElement).click();
    await flush();
    const signInBtn = $("sc-signin") as HTMLButtonElement;
    expect(signInBtn).not.toBeNull();
    const runtime = chromeRuntime();
    delete runtime.id;
    delete runtime.sendMessage;
    signInBtn.click();
    await flush();
    expect($("sc-out")!.textContent).toContain("The Sales Coach was just updated");
  });

  it("noticed without a press, so the rep is told before typing more", async () => {
    mount();
    await flush();
    delete chromeRuntime().id;
    await vi.advanceTimersByTimeAsync(1700);
    expect(host().dataset.stale).toBe("1");
    expect($("sc-out")!.textContent).toContain("The Sales Coach was just updated");
  });

  it("a minimized panel opens again to say it was updated", async () => {
    mount();
    await flush();
    ($("sc-min") as HTMLButtonElement).click();
    expect($("sc-panel")!.classList.contains("sc-hide")).toBe(true);
    delete chromeRuntime().id;
    await vi.advanceTimersByTimeAsync(1700);
    expect($("sc-panel")!.classList.contains("sc-hide")).toBe(false);
    expect($("sc-bubble")!.classList.contains("sc-hide")).toBe(true);
    expect($("sc-out")!.textContent).toContain("The Sales Coach was just updated");
  });

  it("the same version's icon still hides and shows a working panel; an older version's panel is replaced", async () => {
    mount();
    await flush();
    const first = host();
    mount();
    expect(host()).toBe(first);
    expect(first.style.display).toBe("none");
    manifestVersion = "1.0.1";
    mount();
    await flush();
    expect(host()).not.toBe(first);
    expect(host().dataset.version).toBe("1.0.1");
    expect(document.querySelectorAll("#sales-coach-ext-overlay-host")).toHaveLength(1);
  });

  it("opened signed out, a box with kept text says it comes back after signing in, and the note goes once signed in", async () => {
    delete store.salesCoachToken;
    store.salesToolDrafts = { owner: "rep-a", pages: { [PAGE]: { at: 1, tools: { suggested: "Kept guidance" } } } };
    mount();
    await flush();
    tool("Suggested Response").click();
    await flush();
    expect($("sc-keptnote")!.textContent).toContain("comes back after you sign in");
    expect(($("sc-inval") as HTMLTextAreaElement).value).toBe("");
    store.salesCoachToken = jwt("rep-a");
    for (const l of changed) l({ salesCoachToken: { newValue: jwt("rep-a") } }, "local");
    await flush(10);
    expect($("sc-keptnote")).toBeNull();
    expect(($("sc-inval") as HTMLTextAreaElement).value).toBe("Kept guidance");
  });

  // Mutation survivor M23 (cross-exam round 22): the note is decided after storage is read, and a sign-in can land in
  // between. Then the kept text is coming back, so no "comes back after you sign in" note may appear over it.
  it("a sign-in that lands while the note is still being decided leaves no note", async () => {
    delete store.salesCoachToken;
    store.salesToolDrafts = { owner: "rep-a", pages: { [PAGE]: { at: 1, tools: { suggested: "Kept guidance" } } } };
    mount();
    await flush();
    tool("Suggested Response").click();
    // No flush: the note's storage read is still pending when the sign-in arrives.
    store.salesCoachToken = jwt("rep-a");
    for (const l of changed) l({ salesCoachToken: { newValue: jwt("rep-a") } }, "local");
    await flush(10);
    expect($("sc-keptnote")).toBeNull();
    expect(($("sc-inval") as HTMLTextAreaElement).value).toBe("Kept guidance");
  });

  it("no note when nothing was kept for that tool on this page", async () => {
    delete store.salesToolDrafts;
    delete store.salesCoachToken;
    mount();
    await flush();
    tool("Suggested Response").click();
    await flush();
    expect($("sc-keptnote")).toBeNull();
  });
});

describe("Sales Coach panel round 26: a retired panel drops the kept note (cross-exam)", () => {
  it("'Typing here now replaces it' goes once the box is read-only after an update", async () => {
    delete store.salesCoachToken;
    store.salesToolDrafts = { owner: "rep-a", pages: { [PAGE]: { at: 1, tools: { suggested: "Kept guidance" } } } };
    mount();
    await flush();
    tool("Suggested Response").click();
    await flush();
    expect($("sc-keptnote")).toBeTruthy();
    delete (globalThis as unknown as { chrome: { runtime: { id?: string } } }).chrome.runtime.id;
    await vi.advanceTimersByTimeAsync(1700);
    expect($("sc-out")!.textContent).toContain("The Sales Coach was just updated");
    expect($("sc-keptnote")).toBeNull();
  }, 10000);
});

