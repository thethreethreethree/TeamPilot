// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { claimStaleMs, LOST_MARGIN_MS, stoppedRunLine } from "@/lib/http/lostAnswer";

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
const STOPPED_MS = 135_000;
const holdKeys = () => Object.keys((store.careToolHolds as Record<string, unknown>) || {});
const select = (text: string) => {
  window.getSelection = (() => ({ toString: () => text })) as unknown as typeof window.getSelection;
};
async function readSelected() {
  ($("readSelBtn") as HTMLButtonElement).dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
  await flush();
}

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
    expect(holdKeys()).toEqual([]);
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
    ["a 502 with no sentence", { status: 502, data: {} }],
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

  it("the 75 s window is every tool route's maxDuration (60) plus 15; a stopped run's is the claim's stale time plus 15", () => {
    expect(CONTENT).toContain("const RUN_HOLD_MS = (60 + 15) * 1000;");
    expect(CONTENT).toContain("const STOPPED_HOLD_MS = (60 + 60 + 15) * 1000;");
    expect(STOPPED_MS).toBe(claimStaleMs(60) + LOST_MARGIN_MS);
    const dir = join(process.cwd(), "src/app/api/care/extension");
    const tools = readdirSync(dir).filter((d) => !["__tests__", "rcd", "refresh"].includes(d) && existsSync(join(dir, d, "route.ts")));
    expect(tools.length).toBeGreaterThanOrEqual(6);
    for (const t of tools) expect(readFileSync(join(dir, t, "route.ts"), "utf8")).toMatch(/export const maxDuration = 60;/);
  });

  // Review round 48 (supervisor): a 504 or 408 on a claimed route never released its claim, so the next press was told
  // "still being worked on" for another minute after the 75 s hold freed it.
  it.each([
    ["a 504", { status: 504, data: {} }],
    ["a 408", { status: 408, data: {} }],
  ])("%s on a claimed tool holds until the claim goes stale, with the stopped sentence", async (_n, answer) => {
    mount();
    await flush();
    answers.push(answer);
    await press("Dissect");
    expect(tool("Dissect").disabled).toBe(true);
    const line = holdLine("dissect")?.textContent ?? "";
    expect(line.startsWith(stoppedRunLine("Dissect", "it stays off"))).toBe(true);
    expect(line).toMatch(/ It frees at .+\.$/);
    expect(holdLine("dissect")?.getAttribute("role")).toBe("status");
    // Closed and opened again soon after the press: still held, still the stopped sentence.
    await vi.advanceTimersByTimeAsync(5_000);
    ($("closeBtn") as HTMLButtonElement).click();
    mount();
    await flush();
    expect(tool("Dissect").disabled).toBe(true);
    expect(holdLine("dissect")?.textContent?.startsWith(stoppedRunLine("Dissect", "it stays off"))).toBe(true);
    await vi.advanceTimersByTimeAsync(WINDOW_MS - 5_000 + 1_000);
    expect(tool("Dissect").disabled).toBe(true);
    await vi.advanceTimersByTimeAsync(STOPPED_MS - WINDOW_MS - 2_000);
    expect(tool("Dissect").disabled).toBe(true);
    await vi.advanceTimersByTimeAsync(1_000);
    await flush();
    expect(tool("Dissect").disabled).toBe(false);
    expect(holdLine("dissect")?.textContent).toBe("Dissect did not come back. You can ask for it again.");
    expect(holdKeys()).toEqual([]);
  });

  it("a 504 on a tool whose route takes no claim keeps the 75 s hold", async () => {
    mount();
    await flush();
    answers.push({ status: 504, data: {} });
    await press("AI Co-pilot");
    expect(tool("AI Co-pilot").disabled).toBe(true);
    expect(holdLine("copilot")?.textContent).toMatch(/^AI Co-pilot did not answer, so it may still be working\./);
    await vi.advanceTimersByTimeAsync(WINDOW_MS);
    await flush();
    expect(tool("AI Co-pilot").disabled).toBe(false);
  });

  it("`claimed` marks exactly the tools whose route takes a run claim", () => {
    mount();
    const tools = (globalThis as unknown as { CARE_TOOLS: Array<{ key: string; endpoint: string | null; claimed?: boolean }> }).CARE_TOOLS;
    for (const t of tools) {
      if (!t.endpoint) continue;
      const src = readFileSync(join(process.cwd(), "src", "app", t.endpoint, "route.ts"), "utf8");
      expect(!!t.claimed, t.key).toBe(src.includes("withAiRunClaim("));
    }
    expect(tools.filter((t) => t.claimed).map((t) => t.key).sort()).toEqual(["coach", "dissect", "spawn", "summarize"]);
  });

  // Review round 48: the server's claim is keyed on the conversation, so a lost run on one thread holds only that thread.
  it("a hold is kept per conversation: another thread runs, and the first is still held when it is read again", async () => {
    mount();
    await flush();
    answers.push(undefined);
    await press("Dissect");
    expect(tool("Dissect").disabled).toBe(true);
    // Stored under the tool and a key of the conversation, never the conversation's words.
    expect(holdKeys()).toHaveLength(1);
    expect(holdKeys()[0]).toMatch(/^dissect\|[0-9a-f]{16}\.\d+$/);
    expect(JSON.stringify(store.careToolHolds)).not.toContain("refund");
    select("Customer: my parcel never arrived, can you check?");
    await readSelected();
    expect(tool("Dissect").disabled).toBe(false);
    expect(holdLine("dissect")).toBeNull();
    answers.push({ status: 200, data: { dissect: { hasSignal: false } } });
    await press("Dissect");
    expect(toolCalls()).toBe(2);
    expect($("result")?.textContent).toContain("Not enough in the selected text");
    select("Customer: where is my refund?");
    await readSelected();
    expect(tool("Dissect").disabled).toBe(true);
    expect(holdLine("dissect")?.textContent).toMatch(/^Dissect did not answer/);
    tool("Dissect").disabled = false;
    await press("Dissect");
    expect(toolCalls()).toBe(2);
    // The other thread's hold freeing while the first is read says nothing about it.
    await vi.advanceTimersByTimeAsync(WINDOW_MS);
    await flush();
    expect(tool("Dissect").disabled).toBe(false);
  });

  it("a hold an earlier version stored under the bare tool key still holds that tool, on every thread", async () => {
    store.careToolHolds = { dissect: { until: Date.now() + 30_000, busy: false } };
    mount();
    await flush();
    expect(tool("Dissect").disabled).toBe(true);
    expect(holdLine("dissect")?.textContent).toMatch(/^Dissect did not answer/);
    select("Customer: my parcel never arrived, can you check?");
    await readSelected();
    expect(tool("Dissect").disabled).toBe(true);
    await vi.advanceTimersByTimeAsync(30_000);
    await flush();
    expect(tool("Dissect").disabled).toBe(false);
    expect(holdKeys()).toEqual([]);
  });

  // Review round 49: the server's Ask Coach claim is keyed on the conversation and the draft (careCoachRunKey), so the
  // hold is too. An edited draft is a different run the server takes; the draft that was lost stays held.
  it("Ask Coach is held on the draft sent: an edited draft runs, and the lost draft is still held", async () => {
    mount();
    await flush();
    await press("Ask Coach");
    const ta = () => $("toolInput") as HTMLTextAreaElement;
    const run = () => $("toolRun") as HTMLButtonElement;
    type(ta(), "Sorry for the wait, your refund is on its way");
    answers.push({ status: 504 });
    run().click();
    await flush();
    expect(toolCalls()).toBe(1);
    expect(run().disabled).toBe(true);
    expect(holdLine("coach")?.textContent).toMatch(/^Ask Coach stopped before it finished/);
    // Stored under the tool, a key of the conversation and a key of the draft, never their words.
    expect(holdKeys()).toHaveLength(1);
    expect(holdKeys()[0]).toMatch(/^coach\|[0-9a-f]{16}\.\d+\|[0-9a-f]{16}\.\d+$/);
    expect(JSON.stringify(store.careToolHolds)).not.toContain("refund");
    type(ta(), "Your refund was sent today and lands in five days");
    await flush();
    expect(run().disabled).toBe(false);
    expect(holdLine("coach")).toBeNull();
    answers.push({ status: 200, data: { coach: { classification: "correct", affirmation: "Warm and clear." } } });
    run().click();
    await flush();
    expect(toolCalls()).toBe(2);
    expect($("result")?.textContent).toContain("Warm and clear.");
    // The same words as the lost press, with spaces around them as a press trims them: held again, and nothing is sent.
    type(ta(), "  Sorry for the wait, your refund is on its way ");
    await flush();
    expect(run().disabled).toBe(true);
    expect(holdLine("coach")?.textContent).toMatch(/^Ask Coach stopped before it finished/);
    run().disabled = false;
    run().click();
    await flush();
    expect(toolCalls()).toBe(2);
    // Summarize takes no text: its hold stays on the conversation alone.
    answers.push(undefined);
    await press("Summarize");
    expect(holdKeys().find((k) => k.startsWith("summarize|"))).toMatch(/^summarize\|[0-9a-f]{16}\.\d+$/);
  });

  it("an Ask Coach hold an earlier version stored on the conversation alone still holds every draft on it", async () => {
    mount();
    await flush();
    await press("Ask Coach");
    type($("toolInput") as HTMLTextAreaElement, "Sorry for the wait");
    answers.push(undefined);
    ($("toolRun") as HTMLButtonElement).click();
    await flush();
    const [key] = holdKeys();
    const held = (store.careToolHolds as Record<string, unknown>)[key!];
    // The same hold as the older version wrote it: on the tool and the conversation, no draft.
    store.careToolHolds = { [key!.split("|").slice(0, 2).join("|")]: held };
    ($("closeBtn") as HTMLButtonElement).click();
    mount();
    await flush();
    await press("Ask Coach");
    type($("toolInput") as HTMLTextAreaElement, "A different draft altogether");
    await flush();
    expect(($("toolRun") as HTMLButtonElement).disabled).toBe(true);
    expect(holdLine("coach")?.textContent).toMatch(/^Ask Coach did not answer/);
  });

  // Cross-exam M37: every answer shape a tool gives back is shown and holds nothing.
  it.each([
    ["Ask Coach", "coach", { coach: { classification: "correct", affirmation: "Warm and clear." } }, "Warm and clear."],
    ["Dissect", "dissect", { dissect: { hasSignal: false } }, "Not enough in the selected text"],
    ["Spawn task", "spawn", { task: { title: "Refund follow-up", description: "Check the refund", steps: [] } }, "Refund follow-up"],
    ["AI Co-pilot", "copilot", { reply: "Your refund is on its way.", reasoning: "" }, "Your refund is on its way."],
    ["Formulate C.A.R.E", "formulate", { reply: "It takes five days.", reasoning: "" }, "It takes five days."],
    ["Summarize", "summarize", { summary: "Caught up." }, "Caught up."],
    ["Summarize", "summarize", { suppressed: true, message: "Month-1 control window." }, "Month-1 control window."],
  ])("a %s answer (%s) is shown and holds nothing", async (label, key, data, shown) => {
    mount();
    await flush();
    answers.push({ status: 200, data });
    await press(label);
    const form = $("toolInput") as HTMLTextAreaElement | null;
    if (form && !form.closest(".hide")) {
      type(form, "Sorry for the wait, your refund is on its way");
      ($("toolRun") as HTMLButtonElement).click();
      await flush();
    }
    expect(toolCalls()).toBe(1);
    expect($("result")?.textContent).toContain(shown);
    expect(holdLine(key)).toBeNull();
    expect(holdKeys()).toEqual([]);
    if (form) expect(($("toolRun") as HTMLButtonElement).disabled).toBe(false);
    else expect(tool(label).disabled).toBe(false);
  });
});
