// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";

/**
 * Eloguard full-page warning (extension-eloguard/warning.js). Its answer checks are `ok !== true`, not `ok === false`:
 * a background worker still on an older version, or one that answered with nothing, resolves `undefined`. That is not
 * a "yes, done", so it must be treated like a failure: "Back to safety" leaves the page on its own, and "Continue to
 * the site" says it cannot open the page. Only `false`, a rejection and `true` were pinned before.
 */
function loadWarning(answer: () => Promise<unknown>, search = "?rule=lookalike&severity=high&host=bad.test&target=https://bad.test/") {
  const root = join(process.cwd(), "extension-eloguard");
  const doc = document.implementation.createHTMLDocument("warning");
  doc.documentElement.innerHTML = readFileSync(join(root, "warning.html"), "utf8");
  const replaced: string[] = [];
  const location = { search, replace: (u: string) => void replaced.push(u) };
  const chrome = { runtime: { sendMessage: () => answer(), getURL: (p: string) => p }, storage: { local: { get: async () => ({}) } } };
  const ctx = vm.createContext({ document: doc, location, chrome, URLSearchParams, URL, setTimeout, console });
  vm.runInContext(readFileSync(join(root, "warning.js"), "utf8"), ctx);
  return { doc, replaced };
}
const settle = () => new Promise((r) => setTimeout(r, 20));

describe("Eloguard warning page: an undefined answer is not a yes", () => {
  it("Back to safety with an undefined answer leaves the page on its own, like a false one", async () => {
    const { doc, replaced } = loadWarning(async () => undefined);
    (doc.getElementById("leave") as HTMLButtonElement).click();
    await settle();
    expect(replaced).toEqual(["about:blank"]);
  });

  it("Continue to the site with an undefined answer says the page cannot be opened from here", async () => {
    const { doc } = loadWarning(async () => undefined);
    (doc.getElementById("note") as HTMLTextAreaElement).value = "Checked with the manager by phone.";
    (doc.getElementById("go") as HTMLButtonElement).click();
    await settle();
    expect(doc.getElementById("hint")?.textContent).toBe("This page cannot be opened from here. Ask the manager.");
  });
});
