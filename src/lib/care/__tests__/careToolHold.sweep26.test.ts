// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";

/**
 * Sweep 2026-12-26: a C.A.R.E tool whose answer was lost (no answer, a 2xx cut off, a 5xx or 408 with no sentence) or
 * that the server says is still running (409 `building`) may still be paying for the model, and no tool saves its
 * answer, so a second press paid twice. That tool's Run now stays held with a plain line until the route's maxDuration
 * plus 15 s from the press, then frees with one sentence, and a panel closed and opened inside the window keeps it held.
 * Loads the real extension/content.js (with config.js) with a stubbed `chrome` and fake timers.
 */
const read = (f: string) => readFileSync(join(process.cwd(), "extension", f), "utf8");
const CONFIG = read("config.js");
const CONTENT = read("content.js");

type Store = Record<string, unknown>;
type Answer = { status: number; data?: unknown } | undefined | "throw";
let store: Store;
let sent: Array<Record<string, unknown>>;
let answers: Answer[];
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
const flush = async (n = 8) => {
  for (let i = 0; i < n; i++) await vi.advanceTimersByTimeAsync(0);
};
const $ = (id: string) => shadow.getElementById(id) as HTMLElement | null;
const tool = (label: string) =>
  Array.from(shadow.querySelectorAll<HTMLButtonElement>(".tool")).find((b) => b.textContent?.includes(label))!;
const holdLine = (key: string) => shadow.querySelector<HTMLElement>(`#holdInfo [data-hold="${key}"]`);
const toolCalls = () => sent.filter((m) => m.type === "care-tool").length;
const jwt = (sub: string) => `h.${btoa(JSON.stringify({ sub })).replace(/=+$/, "")}.s`;
function type(ta: HTMLTextAreaElement, v: string) {
  ta.value = v;
  ta.dispatchEvent(new Event("input"));
}
async function press(label: string) {
  tool(label).click();
  await flush();
}
const WINDOW_MS = 75_000;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
  store = { careToken: jwt("person-a") };
  sent = [];
  answers = [];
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
      onChanged: { addListener: () => {}, removeListener: () => {} },
    },
    runtime: {
      id: "test-ext",
      getManifest: () => ({ version: "1.0.0" }),
      sendMessage: async (m: Record<string, unknown>) => {
        sent.push(m);
        if (m.type !== "care-tool") return { ok: true };
        const a = answers.shift();
        if (a === "throw") throw new Error("The message port closed before a response was received.");
        return a;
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

describe("C.A.R.E panel: a lost answer holds that tool's Run (sweep 2026-12-26)", () => {
  it("no answer: held with a plain line until 75 s after the press, then freed with one sentence", async () => {
    mount();
    await flush();
    answers.push(undefined);
    await press("Summarize");
    expect(toolCalls()).toBe(1);
    expect(tool("Summarize").disabled).toBe(true);
    expect(holdLine("summarize")?.textContent).toMatch(/^Summarize did not answer, so it may still be working\. It stays held until .+, so it is not paid for twice\.$/);
    expect(holdLine("summarize")?.getAttribute("role")).toBe("status");
    // Never says it failed, and never the worker's own word.
    expect(shadow.textContent).not.toMatch(/failed|Couldn't reach|network/i);
    // Other tools are not held.
    expect(tool("Dissect").disabled).toBe(false);
    // A press while held sends nothing (the button is disabled; a forced click is refused too).
    tool("Summarize").disabled = false;
    await press("Summarize");
    expect(toolCalls()).toBe(1);
    expect(tool("Summarize").disabled).toBe(true);
    await vi.advanceTimersByTimeAsync(WINDOW_MS - 1_000);
    expect(tool("Summarize").disabled).toBe(true);
    await vi.advanceTimersByTimeAsync(1_000);
    await flush();
    expect(tool("Summarize").disabled).toBe(false);
    expect(holdLine("summarize")?.textContent).toBe("Summarize did not come back. You can ask for it again.");
    expect((store.careToolHolds as Record<string, unknown>).summarize).toBeUndefined();
    answers.push({ status: 200, data: { summary: "Caught up." } });
    await press("Summarize");
    expect(toolCalls()).toBe(2);
    expect($("result")?.textContent).toContain("Caught up.");
    expect(holdLine("summarize")).toBeNull();
  });

  it.each([
    ["a message channel that closed", "throw" as const],
    ["the worker's network status", { status: 0, data: { error: "network" } }],
    ["a 2xx cut off on the way", { status: 200, data: {} }],
    ["a 504 with no sentence", { status: 504, data: {} }],
    ["a 408 with no sentence", { status: 408, data: {} }],
  ])("%s is held", async (_n, answer) => {
    mount();
    await flush();
    answers.push(answer);
    await press("Dissect");
    await vi.advanceTimersByTimeAsync(700);
    expect(tool("Dissect").disabled).toBe(true);
    expect(holdLine("dissect")?.textContent).toMatch(/^Dissect did not answer, so it may still be working\./);
    expect(shadow.textContent).not.toMatch(/network|\{\}/);
  });

  it("the server's 409 says the run is still being worked on, and holds", async () => {
    mount();
    await flush();
    answers.push({ status: 409, data: { error: "This is still being worked on. Check again in a minute.", building: true } });
    await press("Spawn task");
    expect(tool("Spawn task").disabled).toBe(true);
    expect(holdLine("spawn")?.textContent).toMatch(/^Spawn task is still being worked on\. It stays held until .+, so it is not paid for twice\.$/);
  });

  it("a refusal with a sentence shows that sentence and holds nothing", async () => {
    mount();
    await flush();
    answers.push({ status: 502, data: { error: "Dissect couldn't reach the AI. Try again in a moment." } });
    await press("Dissect");
    expect($("result")?.textContent).toContain("Dissect couldn't reach the AI. Try again in a moment.");
    expect(tool("Dissect").disabled).toBe(false);
    expect(holdLine("dissect")).toBeNull();
    answers.push({ status: 429, data: { error: "Too many requests. Wait a moment." } });
    await press("Dissect");
    expect($("result")?.textContent).toContain("Too many requests. Wait a moment.");
    expect(tool("Dissect").disabled).toBe(false);
  });

  it("what was typed stays in the box and in storage while the form's Run is held", async () => {
    mount();
    await flush();
    await press("Ask Coach");
    type($("toolInput") as HTMLTextAreaElement, "Sorry for the wait, your refund is on its way");
    await flush();
    answers.push(undefined);
    ($("toolRun") as HTMLButtonElement).click();
    await flush();
    expect(($("toolRun") as HTMLButtonElement).disabled).toBe(true);
    expect(($("toolInput") as HTMLTextAreaElement).value).toBe("Sorry for the wait, your refund is on its way");
    const drafts = store.careToolDrafts as { pages: Record<string, { tools: Record<string, string> }> };
    expect(Object.values(drafts.pages)[0]?.tools.coach).toBe("Sorry for the wait, your refund is on its way");
    expect(holdLine("coach")?.textContent).toMatch(/^Ask Coach did not answer/);
    // Another tool leaves and comes back: the form is rebuilt held, with the text.
    answers.push({ status: 200, data: { summary: "Caught up." } });
    await press("Summarize");
    await press("Ask Coach");
    expect(($("toolRun") as HTMLButtonElement).disabled).toBe(true);
    expect(($("toolInput") as HTMLTextAreaElement).value).toBe("Sorry for the wait, your refund is on its way");
    expect(holdLine("coach")).not.toBeNull();
    await vi.advanceTimersByTimeAsync(WINDOW_MS);
    await flush();
    expect(($("toolRun") as HTMLButtonElement).disabled).toBe(false);
    expect(($("toolInput") as HTMLTextAreaElement).value).toBe("Sorry for the wait, your refund is on its way");
  });

  it("a panel closed and opened inside the window comes back held, and frees at the same moment", async () => {
    mount();
    await flush();
    answers.push(undefined);
    await press("Summarize");
    await vi.advanceTimersByTimeAsync(30_000);
    ($("closeBtn") as HTMLButtonElement).click();
    expect(document.getElementById("care-ext-overlay-host")).toBeNull();
    mount();
    await flush();
    expect(tool("Summarize").disabled).toBe(true);
    expect(holdLine("summarize")?.textContent).toMatch(/^Summarize did not answer/);
    tool("Summarize").disabled = false;
    await press("Summarize");
    expect(toolCalls()).toBe(1);
    await vi.advanceTimersByTimeAsync(WINDOW_MS - 30_000);
    await flush();
    expect(tool("Summarize").disabled).toBe(false);
    expect(holdLine("summarize")?.textContent).toBe("Summarize did not come back. You can ask for it again.");
  });

  it("reading the conversation again leaves a held tool held", async () => {
    mount();
    await flush();
    answers.push(undefined);
    await press("Summarize");
    ($("readSelBtn") as HTMLButtonElement).dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
    await flush();
    expect(tool("Summarize").disabled).toBe(true);
    expect(tool("Dissect").disabled).toBe(false);
  });

  it("a hold whose time passed while the panel was closed is gone when it opens", async () => {
    store.careToolHolds = { summarize: { until: Date.now() - 1, busy: false } };
    mount();
    await flush();
    expect(tool("Summarize").disabled).toBe(false);
    expect(holdLine("summarize")).toBeNull();
    expect((store.careToolHolds as Record<string, unknown>).summarize).toBeUndefined();
  });

  it("the 75 s window is every tool route's maxDuration (60) plus 15", () => {
    expect(CONTENT).toContain("const RUN_HOLD_MS = (60 + 15) * 1000;");
    const dir = join(process.cwd(), "src/app/api/care/extension");
    const tools = readdirSync(dir).filter((d) => !["__tests__", "rcd", "refresh"].includes(d) && existsSync(join(dir, d, "route.ts")));
    expect(tools.length).toBeGreaterThanOrEqual(6);
    for (const t of tools) expect(readFileSync(join(dir, t, "route.ts"), "utf8")).toMatch(/export const maxDuration = 60;/);
  });
});
