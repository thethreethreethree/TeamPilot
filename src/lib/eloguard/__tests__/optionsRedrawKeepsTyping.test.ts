// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * The Eloguard settings page keeps half-typed passwords when the account list is redrawn (founder 2026-12-24). The
 * bundle has no source in this repository, so the shipped renderAccounts is taken from extension-eloguard/options.js
 * and run against a real DOM with its few neighbors stubbed. A new build copied in without this keeps failing here.
 */
const src = readFileSync(join(process.cwd(), "extension-eloguard", "options.js"), "utf8");
const start = src.indexOf("  function renderAccounts(s2) {");
const end = src.indexOf("  function renderProtection", start);

type Render = (s: { secrets: Array<{ platform: string; length: number }> }) => void;
let openForm: Set<string>;
let render: Render;
const $ = (id: string) => document.getElementById(id);

beforeEach(() => {
  expect(start, "renderAccounts not found in the bundle").toBeGreaterThan(-1);
  document.body.innerHTML = `<div id="acc-grid"></div>`;
  openForm = new Set();
  const ACCOUNTS = [
    { id: "google", name: "Google", loginHosts: ["accounts.google.com"], domains: ["google.com"] },
    { id: "microsoft", name: "Microsoft", loginHosts: ["login.live.com"], domains: ["live.com"] },
  ];
  const make = new Function(
    "$", "openForm", "ACCOUNTS", "BADGE", "ICON", "esc", "unverifiedPlatforms", "setCount",
    `${src.slice(start, end)}\nreturn renderAccounts;`,
  );
  render = make($, openForm, ACCOUNTS, {}, { check: "", alert: "" }, (s: string) => String(s), () => [], () => {}) as Render;
});

describe("Eloguard settings: a redraw keeps what is typed", () => {
  it("opening a second account keeps the password half-typed in the first, with its message and focus", () => {
    openForm.add("google");
    render({ secrets: [] });
    ($("pw-google") as HTMLInputElement).value = "hunter2";
    ($("pw2-google") as HTMLInputElement).value = "hunt";
    $("msg-google")!.textContent = "The two passwords are different.";
    ($("pw2-google") as HTMLInputElement).focus();

    openForm.add("microsoft");
    render({ secrets: [] });
    expect(($("pw-google") as HTMLInputElement).value).toBe("hunter2");
    expect(($("pw2-google") as HTMLInputElement).value).toBe("hunt");
    expect($("msg-google")!.textContent).toBe("The two passwords are different.");
    expect(document.activeElement?.id).toBe("pw2-google");
    expect(($("pw-microsoft") as HTMLInputElement).value).toBe("");
  });

  it("a form that was closed does not bring its password back when opened again", () => {
    openForm.add("google");
    render({ secrets: [] });
    ($("pw-google") as HTMLInputElement).value = "hunter2";
    openForm.delete("google");
    render({ secrets: [] });
    openForm.add("google");
    render({ secrets: [] });
    expect(($("pw-google") as HTMLInputElement).value).toBe("");
  });
});
