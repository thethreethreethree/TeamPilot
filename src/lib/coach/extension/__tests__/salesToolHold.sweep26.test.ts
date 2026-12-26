// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { claimStaleMs, LOST_MARGIN_MS, stoppedRunLine } from "@/lib/http/lostAnswer";

/**
 * Sweep 2026-12-26: a Sales Coach tool whose answer was lost (no answer, a 2xx cut off, a 5xx or 408 with no sentence)
 * or that the server says is still running (409 `building`) may still be paying for the model, and neither tool saves
 * its answer, so a second press paid twice. That tool's Run now stays held with a plain line until the route's
 * maxDuration plus 15 s from the press, then frees with one sentence, and a panel closed and opened inside the window
 * keeps it held. Loads the real extension-sales/config.js + content.js with a stubbed `chrome` and fake timers.
 */
const read = (f: string) => readFileSync(join(process.cwd(), "extension-sales", f), "utf8");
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
const tool = (label: string) => Array.from(shadow.querySelectorAll<HTMLButtonElement>(".sc-tool")).find((b) => b.textContent === label)!;
const holdLine = (key: string) => shadow.querySelector<HTMLElement>(`#sc-holds [data-hold="${key}"]`);
const toolCalls = () => sent.filter((m) => m.type === "sales-tool").length;
function type(ta: HTMLTextAreaElement, v: string) {
  ta.value = v;
  ta.dispatchEvent(new Event("input"));
}
async function press(label: string) {
  tool(label).click();
  await flush();
}
const PAGE = location.host + location.pathname + location.search + location.hash;
const WINDOW_MS = 75_000;
const STOPPED_MS = 135_000;
const START_URL = location.href;
const holdKeys = () => Object.keys((store.salesToolHolds as Record<string, unknown>) || {});
const select = (text: string) => {
  window.getSelection = (() => ({ toString: () => text })) as unknown as typeof window.getSelection;
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
  store = { salesCoachToken: "tok" };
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
        set: async (obj: Store) => void Object.assign(store, structuredClone(obj)),
        remove: async (keys: string | string[]) => void ([] as string[]).concat(keys).forEach((k) => delete store[k]),
      },
      onChanged: { addListener: () => {}, removeListener: () => {} },
    },
    runtime: {
      // No connect: the request path.
      id: "test-ext",
      getManifest: () => ({ version: "1.0.0" }),
      sendMessage: async (m: Record<string, unknown>) => {
        sent.push(m);
        if (m.type !== "sales-tool") return { ok: true };
        const a = answers.shift();
        if (a === "throw") throw new Error("The message port closed before a response was received.");
        return a;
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
  if (location.href !== START_URL) history.replaceState(null, "", START_URL);
});

describe("Sales Coach panel: a lost answer holds that tool's Run (sweep 2026-12-26)", () => {
  it("no answer: Prospect Intel is held with a plain line until 75 s after the press, then freed with one sentence", async () => {
    mount();
    await flush();
    answers.push(undefined);
    await press("Prospect Intel");
    expect(toolCalls()).toBe(1);
    expect(tool("Prospect Intel").disabled).toBe(true);
    expect(holdLine("dissect")?.textContent).toMatch(/^Prospect Intel did not answer, so it may still be working\. It stays held until .+, so it is not paid for twice\.$/);
    expect(holdLine("dissect")?.getAttribute("role")).toBe("status");
    expect(shadow.textContent).not.toMatch(/failed|Couldn't reach|network|Not enough here/i);
    expect(tool("Suggested Response").disabled).toBe(false);
    tool("Prospect Intel").disabled = false;
    await press("Prospect Intel");
    expect(toolCalls()).toBe(1);
    expect(tool("Prospect Intel").disabled).toBe(true);
    await vi.advanceTimersByTimeAsync(WINDOW_MS - 1_000);
    expect(tool("Prospect Intel").disabled).toBe(true);
    await vi.advanceTimersByTimeAsync(1_000);
    await flush();
    expect(tool("Prospect Intel").disabled).toBe(false);
    expect(holdLine("dissect")?.textContent).toBe("Prospect Intel did not come back. You can ask for it again.");
    expect(holdKeys()).toEqual([]);
    answers.push({ status: 200, data: { dissect: { hasSignal: true, summary: "They are price shopping." } } });
    await press("Prospect Intel");
    expect(toolCalls()).toBe(2);
    expect($("sc-out")?.textContent).toContain("They are price shopping.");
    expect(holdLine("dissect")).toBeNull();
  });

  it.each([
    ["a message channel that closed", "throw" as const],
    ["the worker's network status", { status: 0, data: { error: "network", host: "elostate.com" } }],
    ["a 2xx cut off on the way (an empty body)", { status: 200, data: {} }],
    ["a 2xx cut off on the way (not JSON)", { status: 200, data: { _nonjson: "{\"dissect\":{\"hasSig" } }],
    ["a 502 with no sentence", { status: 502, data: { _nonjson: "Bad gateway" } }],
  ])("%s is held", async (_n, answer) => {
    mount();
    await flush();
    answers.push(answer);
    await press("Prospect Intel");
    await vi.advanceTimersByTimeAsync(700);
    expect(tool("Prospect Intel").disabled).toBe(true);
    expect(holdLine("dissect")?.textContent).toMatch(/^Prospect Intel did not answer, so it may still be working\./);
    expect(shadow.textContent).not.toMatch(/network|Request failed|Not enough here/);
  });

  it("the server's 409 says the run is still being worked on, and holds", async () => {
    mount();
    await flush();
    answers.push({ status: 409, data: { error: "This is still being worked on. Check again in a minute.", building: true } });
    await press("Prospect Intel");
    expect(tool("Prospect Intel").disabled).toBe(true);
    expect(holdLine("dissect")?.textContent).toMatch(/^Prospect Intel is still being worked on\. It stays held until .+, so it is not paid for twice\.$/);
  });

  it("a refusal with a sentence shows that sentence and holds nothing", async () => {
    mount();
    await flush();
    answers.push({ status: 502, data: { error: "Dissect couldn't reach the AI. Try again in a moment." } });
    await press("Prospect Intel");
    expect($("sc-out")?.textContent).toContain("Dissect couldn't reach the AI. Try again in a moment.");
    expect(tool("Prospect Intel").disabled).toBe(false);
    expect(holdLine("dissect")).toBeNull();
  });

  it("what was typed stays in the box and in storage while Suggested Response is held", async () => {
    mount();
    await flush();
    await press("Suggested Response");
    type($("sc-inval") as HTMLTextAreaElement, "Lead with the onboarding fee waiver");
    await flush();
    answers.push(undefined);
    ($("sc-run") as HTMLButtonElement).click();
    await flush();
    expect(($("sc-run") as HTMLButtonElement).disabled).toBe(true);
    expect(($("sc-inval") as HTMLTextAreaElement).value).toBe("Lead with the onboarding fee waiver");
    const kept = store.salesToolDrafts as { pages: Record<string, { tools: Record<string, string> }> };
    expect(kept.pages[PAGE]?.tools.suggested).toBe("Lead with the onboarding fee waiver");
    expect(holdLine("suggested")?.textContent).toMatch(/^Suggested Response did not answer/);
    // Away to Prospect Intel and back: the box is rebuilt held, with the text.
    answers.push({ status: 200, data: { dissect: { hasSignal: false } } });
    await press("Prospect Intel");
    await press("Suggested Response");
    expect(($("sc-run") as HTMLButtonElement).disabled).toBe(true);
    expect(($("sc-inval") as HTMLTextAreaElement).value).toBe("Lead with the onboarding fee waiver");
    await vi.advanceTimersByTimeAsync(WINDOW_MS);
    await flush();
    expect(($("sc-run") as HTMLButtonElement).disabled).toBe(false);
    expect(($("sc-inval") as HTMLTextAreaElement).value).toBe("Lead with the onboarding fee waiver");
  });

  it("a panel closed and opened inside the window comes back held, and frees at the same moment", async () => {
    mount();
    await flush();
    answers.push(undefined);
    await press("Prospect Intel");
    await vi.advanceTimersByTimeAsync(30_000);
    ($("sc-close") as HTMLButtonElement).click();
    expect(document.getElementById("sales-coach-ext-overlay-host")).toBeNull();
    mount();
    await flush();
    expect(tool("Prospect Intel").disabled).toBe(true);
    expect(holdLine("dissect")?.textContent).toMatch(/^Prospect Intel did not answer/);
    tool("Prospect Intel").disabled = false;
    await press("Prospect Intel");
    expect(toolCalls()).toBe(1);
    await vi.advanceTimersByTimeAsync(WINDOW_MS - 30_000);
    await flush();
    expect(tool("Prospect Intel").disabled).toBe(false);
    expect(holdLine("dissect")?.textContent).toBe("Prospect Intel did not come back. You can ask for it again.");
  });

  it("the 75 s window is both tool routes' maxDuration (60) plus 15; a stopped run's is the claim's stale time plus 15", () => {
    expect(CONTENT).toContain("const RUN_HOLD_MS = (60 + 15) * 1000;");
    expect(CONTENT).toContain("const STOPPED_HOLD_MS = (60 + 60 + 15) * 1000;");
    expect(STOPPED_MS).toBe(claimStaleMs(60) + LOST_MARGIN_MS);
    for (const r of ["dissect", "suggest"]) {
      expect(readFileSync(join(process.cwd(), "src/app/api/coach/extension", r, "route.ts"), "utf8")).toMatch(/export const maxDuration = 60;/);
    }
  });

  // Review round 48 (supervisor): a 504 or 408 on the claimed route never released its claim, so the next press was told
  // "still being worked on" for another minute after the 75 s hold freed it.
  it.each([
    ["a 504", { status: 504, data: { _nonjson: "An error occurred with your deployment" } }],
    ["a 408", { status: 408, data: {} }],
  ])("%s on Prospect Intel holds until the claim goes stale, with the stopped sentence", async (_n, answer) => {
    mount();
    await flush();
    answers.push(answer);
    await press("Prospect Intel");
    expect(tool("Prospect Intel").disabled).toBe(true);
    const line = holdLine("dissect")?.textContent ?? "";
    expect(line.startsWith(stoppedRunLine("Prospect Intel", "it stays off"))).toBe(true);
    expect(line).toMatch(/ It frees at .+\.$/);
    expect(shadow.textContent).not.toMatch(/Request failed|An error occurred/);
    // Closed and opened again soon after the press: still held, still the stopped sentence.
    await vi.advanceTimersByTimeAsync(5_000);
    ($("sc-close") as HTMLButtonElement).click();
    mount();
    await flush();
    expect(tool("Prospect Intel").disabled).toBe(true);
    expect(holdLine("dissect")?.textContent?.startsWith(stoppedRunLine("Prospect Intel", "it stays off"))).toBe(true);
    await vi.advanceTimersByTimeAsync(WINDOW_MS - 5_000 + 1_000);
    expect(tool("Prospect Intel").disabled).toBe(true);
    await vi.advanceTimersByTimeAsync(STOPPED_MS - WINDOW_MS - 2_000);
    expect(tool("Prospect Intel").disabled).toBe(true);
    await vi.advanceTimersByTimeAsync(1_000);
    await flush();
    expect(tool("Prospect Intel").disabled).toBe(false);
    expect(holdLine("dissect")?.textContent).toBe("Prospect Intel did not come back. You can ask for it again.");
    expect(holdKeys()).toEqual([]);
  });

  it("a 504 on Suggested Response, whose route takes no claim, keeps the 75 s hold", async () => {
    mount();
    await flush();
    await press("Suggested Response");
    answers.push({ status: 504, data: {} });
    ($("sc-run") as HTMLButtonElement).click();
    await flush();
    expect(($("sc-run") as HTMLButtonElement).disabled).toBe(true);
    expect(holdLine("suggested")?.textContent).toMatch(/^Suggested Response did not answer, so it may still be working\./);
    await vi.advanceTimersByTimeAsync(WINDOW_MS);
    await flush();
    expect(($("sc-run") as HTMLButtonElement).disabled).toBe(false);
  });

  it("`claimed` marks exactly the tools whose route takes a run claim", () => {
    mount();
    const tools = (globalThis as unknown as { SALES_TOOLS: Array<{ key: string; endpoint: string; claimed?: boolean }> }).SALES_TOOLS;
    for (const t of tools) {
      const src = readFileSync(join(process.cwd(), "src", "app", t.endpoint, "route.ts"), "utf8");
      expect(!!t.claimed, t.key).toBe(src.includes("withAiRunClaim("));
    }
    expect(tools.filter((t) => t.claimed).map((t) => t.key)).toEqual(["dissect"]);
  });

  // Review round 48: the server's claim is keyed on the conversation, so a lost run on one thread holds only that thread.
  it("a hold is kept per conversation: on another thread the tool runs, and back on the first a press is refused", async () => {
    mount();
    await flush();
    answers.push(undefined);
    await press("Prospect Intel");
    expect(tool("Prospect Intel").disabled).toBe(true);
    expect(holdKeys()).toHaveLength(1);
    expect(holdKeys()[0]).toMatch(/^dissect\|[0-9a-f]{16}\.\d+$/);
    expect(JSON.stringify(store.salesToolHolds)).not.toContain("onboarding");
    // Gmail-style: the address moves to the next thread without a reload.
    history.pushState(null, "", "/thread-b");
    select("Prospect: can we start next week? Legal signed off already.");
    await vi.advanceTimersByTimeAsync(1_500);
    await flush();
    expect(tool("Prospect Intel").disabled).toBe(false);
    expect(holdLine("dissect")).toBeNull();
    answers.push({ status: 200, data: { dissect: { hasSignal: true, summary: "They are ready to sign." } } });
    await press("Prospect Intel");
    expect(toolCalls()).toBe(2);
    expect($("sc-out")?.textContent).toContain("They are ready to sign.");
    // Back on the first thread: the press reads it, finds its hold, and sends nothing.
    history.pushState(null, "", START_URL);
    select("Prospect: what does onboarding cost? We are comparing two vendors.");
    await vi.advanceTimersByTimeAsync(1_500);
    await press("Prospect Intel");
    expect(toolCalls()).toBe(2);
    expect(tool("Prospect Intel").disabled).toBe(true);
    expect(holdLine("dissect")?.textContent).toMatch(/^Prospect Intel did not answer/);
  });

  it("a hold an earlier version stored under the bare tool key still holds that tool, on every thread", async () => {
    store.salesToolHolds = { dissect: { until: Date.now() + 30_000, busy: false } };
    mount();
    await flush();
    expect(tool("Prospect Intel").disabled).toBe(true);
    expect(holdLine("dissect")?.textContent).toMatch(/^Prospect Intel did not answer/);
    tool("Prospect Intel").disabled = false;
    select("Prospect: can we start next week? Legal signed off already.");
    await press("Prospect Intel");
    expect(toolCalls()).toBe(0);
    await vi.advanceTimersByTimeAsync(30_000);
    await flush();
    expect(tool("Prospect Intel").disabled).toBe(false);
    expect(holdKeys()).toEqual([]);
  });

  // Cross-exam M37 (the Sales Coach equivalent): a Suggested Response answer through the request path is shown and holds
  // nothing.
  it("a Suggested Response answer is shown and holds nothing", async () => {
    mount();
    await flush();
    await press("Suggested Response");
    answers.push({ status: 200, data: { reply: "Happy to walk you through onboarding on a call this week.", reasoning: "" } });
    ($("sc-run") as HTMLButtonElement).click();
    await flush();
    expect(toolCalls()).toBe(1);
    expect($("sc-out")?.textContent).toContain("Happy to walk you through onboarding on a call this week.");
    expect(holdLine("suggested")).toBeNull();
    expect(holdKeys()).toEqual([]);
    expect(($("sc-run") as HTMLButtonElement).disabled).toBe(false);
  });
});
