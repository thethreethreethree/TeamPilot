import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// Eloguard's page script on a tab left open across an update (supervisor round 22): chrome.runtime.sendMessage throws
// at once, so a helper that only chained .catch threw into the warning that called it. The helper is taken from the
// shipped bundle and run against both kinds of runtime.
const src = readFileSync(join(process.cwd(), "extension-eloguard", "content.js"), "utf8");
const body = src.match(/var send = \(m\) => \{[\s\S]*?\n  \};/);

function helper(sendMessage: (m: unknown) => Promise<unknown>) {
  expect(body).not.toBeNull();
  // eslint-disable-next-line no-new-func
  return new Function("chrome", `${body![0]}; return send;`)({ runtime: { sendMessage } }) as (m: unknown) => Promise<unknown>;
}

describe("Eloguard content send()", () => {
  it("a runtime that throws at once (extension updated under the page) reads as no answer", async () => {
    const send = helper(() => {
      throw new Error("Extension context invalidated.");
    });
    await expect(send({ type: "shown" })).resolves.toBeUndefined();
  });
  it("a refusal that arrives later reads as no answer", async () => {
    const send = helper(() => Promise.reject(new Error("no receiver")));
    await expect(send({ type: "shown" })).resolves.toBeUndefined();
  });
  it("a live answer passes through", async () => {
    const send = helper(async () => ["blocked.example"]);
    await expect(send({ type: "getBlocklist" })).resolves.toEqual(["blocked.example"]);
  });
});

// Supervisor round 23: on a page left open across an update, "Leave this page" only closed the warning, because the tab
// is moved by the background, which no longer answers that page. The block's onLeave is taken from the bundle.
const leaveSrc = src.match(/onLeave: \(\) => send\(\{ type: "leave"[\s\S]*?\n {6}\}\),/);
function onLeave(answer: unknown) {
  expect(leaveSrc).not.toBeNull();
  const loc = { replace: (u: string) => void (loc.went = u), went: null as string | null };
  const fn = new Function(
    "send", "location", "rule", "severity", "platform", "domain",
    `return ({ ${leaveSrc![0]} }).onLeave;`,
  )(async () => answer, loc, "r", "critical", "p", "d") as () => Promise<void>;
  return { run: fn, loc };
}

describe("Eloguard Leave this page", () => {
  it("leaves by itself when the background does not answer", async () => {
    const { run, loc } = onLeave(undefined);
    await run();
    expect(loc.went).toBe("about:blank");
  });
  it("lets the background move the tab when it answers", async () => {
    const { run, loc } = onLeave(true);
    await run();
    expect(loc.went).toBeNull();
  });
});
