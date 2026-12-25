// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Sweep 2026-12-25: a capture C.A.R.E did not answer showed the worker's raw word "network" and invited a second press
 * that saves the thread twice. It now says the capture may have been saved, and the next "Capture selected" reads
 * "Capture again anyway" until a capture gets an answer. Loads the real extension/content.js with a stubbed `chrome`.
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
// A token as the worker stores it: a JWT whose payload names the person (sub).
const jwt = (sub: string) => `h.${btoa(JSON.stringify({ sub })).replace(/=+$/, "")}.s`;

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


const runtime = () => (globalThis as unknown as { chrome: { runtime: Record<string, unknown> } }).chrome.runtime;

async function capture(answer: unknown) {
  runtime().sendMessage = async (m: Record<string, unknown>) => {
    sent.push(m);
    if (m.type === "care-rcd-ingest") return answer;
    return { ok: true };
  };
  $("readSelBtn")!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
  await flush();
  $("captureBtn")!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
  await flush();
}

describe("C.A.R.E panel: a capture with no answer", () => {
  for (const [name, answer] of [["no answer", { status: 0, data: { error: "network" } }], ["a server failure", { status: 502, data: {} }]] as const) {
    it(`${name}: says it may have been saved, never "network", and the next capture reads "Capture again anyway"`, async () => {
      store.careToken = jwt("person-a");
      mount();
      await flush();
      await capture(answer);
      expect($("capDo")!.textContent).toBe("Capture selected");
      ($("capDo") as HTMLButtonElement).click();
      await flush();
      const line = $("selInfo")!.textContent ?? "";
      expect(line).toBe("C.A.R.E did not answer, so the capture may have been saved. Check the C.A.R.E app before capturing it again.");
      expect(line).not.toMatch(/network/);
      await capture({ status: 200, data: { conversationId: "c1", uploads: [] } });
      expect($("capDo")!.textContent).toBe("Capture again anyway");
      ($("capDo") as HTMLButtonElement).click();
      await flush();
      expect($("selInfo")!.textContent).toMatch(/^Captured 1 message\(s\)/);
      await capture({ status: 200, data: {} });
      expect($("capDo")!.textContent).toBe("Capture selected");
    });
  }

  it("a closed message channel may have saved: the same sentence, and the picker says why it reads again anyway (supervisor round 38)", async () => {
    store.careToken = jwt("person-a");
    mount();
    await flush();
    runtime().sendMessage = async (m: Record<string, unknown>) => {
      sent.push(m);
      if (m.type === "care-rcd-ingest") throw new Error("The message port closed before a response was received.");
      return { ok: true };
    };
    $("readSelBtn")!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    await flush();
    $("captureBtn")!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    await flush();
    ($("capDo") as HTMLButtonElement).click();
    // The panel waits a moment to tell a closed channel from an extension that was removed.
    await new Promise((r) => setTimeout(r, 700));
    await flush();
    expect($("selInfo")!.textContent).toBe("C.A.R.E did not answer, so the capture may have been saved. Check the C.A.R.E app before capturing it again.");
    await capture({ status: 200, data: {} });
    expect($("capDo")!.textContent).toBe("Capture again anyway");
    expect($("capMaySaved")?.getAttribute("role")).toBe("status");
    expect($("capMaySaved")!.textContent).toMatch(/may have been saved/);
  });

  it("a server failure that says what failed shows that sentence and keeps the plain label (cross-exam round 38, D3)", async () => {
    store.careToken = jwt("person-a");
    mount();
    await flush();
    await capture({ status: 503, data: { error: "RCD isn't enabled on this deployment yet (pending migration)." } });
    ($("capDo") as HTMLButtonElement).click();
    await flush();
    expect($("selInfo")!.textContent).toBe("RCD isn't enabled on this deployment yet (pending migration).");
    await capture({ status: 200, data: {} });
    expect($("capDo")!.textContent).toBe("Capture selected");
    expect($("capMaySaved")).toBeNull();
  });

  it("a 408 with no sentence may have saved", async () => {
    store.careToken = jwt("person-a");
    mount();
    await flush();
    await capture({ status: 408, data: {} });
    ($("capDo") as HTMLButtonElement).click();
    await flush();
    expect($("selInfo")!.textContent).toMatch(/may have been saved/);
  });

  it("the hold is for the page it happened on: another ticket in the same panel starts plain (cross-exam round 38, D7)", async () => {
    store.careToken = jwt("person-a");
    mount();
    await flush();
    await capture({ status: 502, data: {} });
    ($("capDo") as HTMLButtonElement).click();
    await flush();
    const first = location.href;
    history.pushState({}, "", "/ticket/2");
    await capture({ status: 200, data: {} });
    expect($("capDo")!.textContent).toBe("Capture selected");
    expect($("capMaySaved")).toBeNull();
    history.pushState({}, "", first);
    await capture({ status: 200, data: {} });
    expect($("capDo")!.textContent).toBe("Capture again anyway");
  });

  // Cross-exam round 39, D4: one held page only, matched on the whole address.
  it("two tickets with no answer each stay held (cross-exam round 39, D4)", async () => {
    store.careToken = jwt("person-a");
    mount();
    await flush();
    history.pushState({}, "", "/ticket/a");
    await capture({ status: 502, data: {} });
    ($("capDo") as HTMLButtonElement).click();
    await flush();
    history.pushState({}, "", "/ticket/b");
    await capture({ status: 502, data: {} });
    ($("capDo") as HTMLButtonElement).click();
    await flush();
    history.pushState({}, "", "/ticket/a");
    await capture({ status: 200, data: {} });
    expect($("capDo")!.textContent).toBe("Capture again anyway");
  });

  it("a hash or query change on the same ticket keeps the hold (cross-exam round 39, D4)", async () => {
    store.careToken = jwt("person-a");
    mount();
    await flush();
    history.pushState({}, "", "/ticket/h");
    await capture({ status: 502, data: {} });
    ($("capDo") as HTMLButtonElement).click();
    await flush();
    history.pushState({}, "", "/ticket/h?tab=notes#reply");
    await capture({ status: 200, data: {} });
    expect($("capDo")!.textContent).toBe("Capture again anyway");
  });

  // Review round 41: a hash that is a route names the thread, so each thread keeps its own hold.
  it("hash-routed threads each keep their own hold, and an answer on one does not free another (review round 41)", async () => {
    store.careToken = jwt("person-a");
    mount();
    await flush();
    history.pushState({}, "", "/mail/u/0/#inbox/FMfcgzQXJWDsKmlTkxw");
    await capture({ status: 502, data: {} });
    ($("capDo") as HTMLButtonElement).click();
    await flush();
    history.pushState({}, "", "/mail/u/0/#inbox/FMfcgzQXJWDsKmlTzzz");
    await capture({ status: 200, data: {} });
    expect($("capDo")!.textContent).toBe("Capture selected");
    expect($("capMaySaved")).toBeNull();
    await capture({ status: 200, data: { conversationId: "c2", uploads: [] } });
    ($("capDo") as HTMLButtonElement).click();
    await flush();
    expect($("selInfo")!.textContent).toMatch(/^Captured 1 message\(s\)/);
    history.pushState({}, "", "/mail/u/0/#inbox/FMfcgzQXJWDsKmlTkxw");
    await capture({ status: 200, data: {} });
    expect($("capDo")!.textContent).toBe("Capture again anyway");
  });

  // Review round 44: a query inside a hash route is not part of the page, so a Gmail compose popout keeps the hold.
  it("a compose popout on a hash-routed thread keeps the thread's hold, and stays a different page from another thread (review round 44)", async () => {
    store.careToken = jwt("person-a");
    mount();
    await flush();
    history.pushState({}, "", "/mail/u/0/#inbox/FMfcgzQXJWDsKmlTkxw");
    await capture({ status: 502, data: {} });
    ($("capDo") as HTMLButtonElement).click();
    await flush();
    history.pushState({}, "", "/mail/u/0/#inbox/FMfcgzQXJWDsKmlTkxw?compose=new");
    await capture({ status: 200, data: {} });
    expect($("capDo")!.textContent).toBe("Capture again anyway");
    history.pushState({}, "", "/mail/u/0/#inbox/FMfcgzQXJWDsKmlTzzz?compose=new");
    await capture({ status: 200, data: {} });
    expect($("capDo")!.textContent).toBe("Capture selected");
  });

  it("a #/ route is part of the page, a plain anchor is not (review round 41)", async () => {
    store.careToken = jwt("person-a");
    mount();
    await flush();
    history.pushState({}, "", "/app#/tickets/41");
    await capture({ status: 502, data: {} });
    ($("capDo") as HTMLButtonElement).click();
    await flush();
    history.pushState({}, "", "/app#/tickets/42");
    await capture({ status: 200, data: {} });
    expect($("capDo")!.textContent).toBe("Capture selected");
    history.pushState({}, "", "/app#/tickets/41");
    await capture({ status: 200, data: {} });
    expect($("capDo")!.textContent).toBe("Capture again anyway");
  });

  it("an answered capture on another ticket does not free this one (cross-exam round 39, survivor 1)", async () => {
    store.careToken = jwt("person-a");
    mount();
    await flush();
    history.pushState({}, "", "/ticket/s1");
    await capture({ status: 502, data: {} });
    ($("capDo") as HTMLButtonElement).click();
    await flush();
    history.pushState({}, "", "/ticket/s2");
    await capture({ status: 200, data: { conversationId: "c2", uploads: [] } });
    ($("capDo") as HTMLButtonElement).click();
    await flush();
    expect($("selInfo")!.textContent).toMatch(/^Captured 1 message\(s\)/);
    history.pushState({}, "", "/ticket/s1");
    await capture({ status: 200, data: {} });
    expect($("capDo")!.textContent).toBe("Capture again anyway");
  });

  it("a refusal says the server's sentence and keeps the plain label", async () => {
    store.careToken = jwt("person-a");
    mount();
    await flush();
    await capture({ status: 413, data: { error: "Too many attachments in one capture (90 > 60)." } });
    ($("capDo") as HTMLButtonElement).click();
    await flush();
    expect($("selInfo")!.textContent).toBe("Too many attachments in one capture (90 > 60).");
    await capture({ status: 200, data: {} });
    expect($("capDo")!.textContent).toBe("Capture selected");
  });
});
