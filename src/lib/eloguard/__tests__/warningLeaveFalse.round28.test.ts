// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";

/**
 * Cross-exam round 28. background.js "leave" now answers FALSE when the tab could not be moved, "so the page leaves on its
 * own" (its comment). content.js does (`if (ok !== true) location.replace("about:blank")`), but the full-page warning
 * (warning.js) only has a .catch: a resolved `false` does nothing, and "Back to safety" stays disabled with the person
 * still on the warning page.
 */
async function pressLeave(answer: () => Promise<unknown>) {
  const root = join(process.cwd(), "extension-eloguard");
  const doc = document.implementation.createHTMLDocument("warning");
  doc.documentElement.innerHTML = readFileSync(join(root, "warning.html"), "utf8");
  const dom = { window: { document: doc } };
  const replaced: string[] = [];
  const location = { search: "?rule=lookalike&severity=high&host=bad.test", replace: (u: string) => void replaced.push(u) };
  const chrome = { runtime: { sendMessage: () => answer(), getURL: (p: string) => p }, storage: { local: { get: async () => ({}) } } };
  const ctx = vm.createContext({ document: dom.window.document, location, chrome, URLSearchParams, setTimeout, console });
  vm.runInContext(readFileSync(join(root, "warning.js"), "utf8"), ctx);
  (dom.window.document.getElementById("leave") as HTMLButtonElement).click();
  await new Promise((r) => setTimeout(r, 20));
  return { replaced, button: dom.window.document.getElementById("leave") as HTMLButtonElement };
}

describe("Eloguard warning page: Back to safety when the worker could not move the tab (cross-exam 28)", () => {
  it("a `false` answer leaves the page on its own, as content.js does", async () => {
    const { replaced } = await pressLeave(async () => false);
    expect(replaced).toEqual(["about:blank"]);
  });
  it("no answer at all (rejected) leaves the page", async () => {
    const { replaced } = await pressLeave(async () => { throw new Error("port closed"); });
    expect(replaced).toEqual(["about:blank"]);
  });
  it("a `true` answer stays, because the worker moved the tab", async () => {
    const { replaced } = await pressLeave(async () => true);
    expect(replaced).toEqual([]);
  });
});
