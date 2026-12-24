// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * The Eloguard settings page keeps the passwords half-typed in an open form when it redraws (founder 2026-12-24:
 * "revise all similar faulty structure"). Opening a second account, cancelling one, or a button that refreshes the page
 * redrew every account card and wiped the forms. This loads the real options.html and options.js with a stubbed `chrome`.
 * (extension-eloguard/ is a built bundle; no source for it is in this repository, so the fix and this test are on it.)
 */
const read = (f: string) => readFileSync(join(process.cwd(), "extension-eloguard", f), "utf8");
const HTML = read("options.html");
const JS = read("options.js");
const settle = () => new Promise((r) => setTimeout(r, 20));

beforeEach(async () => {
  const body = HTML.slice(HTML.indexOf("<body"), HTML.lastIndexOf("</body>"));
  document.body.innerHTML = body.replace(/^<body[^>]*>/, "").replace(/<script[^>]*><\/script>/g, "");
  (globalThis as unknown as { chrome: unknown }).chrome = {
    runtime: { id: "x", sendMessage: async (m: { type?: string }) => (m?.type === "getBlocklist" ? [] : true), getManifest: () => ({ version: "0.0.0" }) },
    storage: { local: { get: async () => ({}) }, managed: { get: async () => ({}) }, onChanged: { addListener: () => {} } },
    management: { getAll: async () => [], setEnabled: async () => {}, uninstall: async () => {} },
    tabs: { create: async () => {} },
  };
  new Function(JS)();
  await settle();
});

const openButtons = () => Array.from(document.querySelectorAll<HTMLButtonElement>("button[data-open]"));
const input = (id: string) => document.getElementById(id) as HTMLInputElement;

describe("Eloguard settings keep what is typed in an open password form", () => {
  it("opening a second account keeps the first account's half-typed passwords", async () => {
    const [first, second] = openButtons();
    expect(first && second).toBeTruthy();
    const a = first!.dataset.open!, b = second!.dataset.open!;
    first!.click();
    await settle();
    input(`pw-${a}`).value = "half-typed";
    input(`pw2-${a}`).value = "half";
    openButtons().find((x) => x.dataset.open === b)!.click();
    await settle();
    expect(input(`pw-${a}`).value).toBe("half-typed");
    expect(input(`pw2-${a}`).value).toBe("half");
    expect(input(`pw-${b}`)).toBeTruthy();
  });

  it("cancelling one form keeps the other's passwords and its message", async () => {
    const [first, second] = openButtons();
    const a = first!.dataset.open!, b = second!.dataset.open!;
    first!.click();
    await settle();
    openButtons().find((x) => x.dataset.open === b)!.click();
    await settle();
    input(`pw-${b}`).value = "kept";
    const msg = document.getElementById(`msg-${b}`)!;
    msg.textContent = "The two passwords do not match.";
    msg.className = "msg err";
    (document.querySelector(`button[data-cancel="${a}"]`) as HTMLButtonElement).click();
    await settle();
    expect(input(`pw-${a}`)).toBeNull();
    expect(input(`pw-${b}`).value).toBe("kept");
    expect(document.getElementById(`msg-${b}`)!.textContent).toBe("The two passwords do not match.");
  });
});
