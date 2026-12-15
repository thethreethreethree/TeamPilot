import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { AssessBody, PLATFORMS, parseAssessment } from "../assess";
import { ELOGUARD_CONNECT_TYPE, ELOGUARD_EXTENSION_ID } from "../extensionId";

/**
 * The shipped extension (extension-eloguard/) against POST /api/eloguard/assess (2026-12-15). The route's body is
 * strict, and the extension reads any refusal as "no opinion" without saying so, so a drift between the two switches
 * the second opinion off silently. Re-run after every copy of a new build.
 */
const read = (f: string) => readFileSync(join(process.cwd(), "extension-eloguard", f), "utf8");
const content = read("content.js");
const background = read("background.js");

const between = (src: string, start: string, end: string) => {
  const i = src.indexOf(start);
  expect(i, `${start} not found`).toBeGreaterThan(-1);
  return src.slice(i, src.indexOf(end, i));
};

describe("Eloguard extension ↔ assess route", () => {
  it("every inbox platform the extension watches is one the route accepts", () => {
    const table = between(content, "var INBOXES = [", "function inboxFor");
    const platforms = [...table.matchAll(/platform: "([a-z]+)"/g)].map((m) => m[1]!);
    expect(platforms.length).toBeGreaterThan(0);
    for (const p of platforms) expect(PLATFORMS as readonly string[], p).toContain(p);
  });

  it("every local signal name fits the route's 40 characters", () => {
    const rules = between(content, "var RULES = [", "];");
    const names = [...rules.matchAll(/\["([a-z-]+)"/g)].map((m) => m[1]!);
    expect(names.length).toBeGreaterThan(0);
    for (const n of names) expect(n.length, n).toBeLessThanOrEqual(40);
  });

  it("the body the background sends has the route's fields, and its caps are the route's", () => {
    expect(background).toMatch(/const body = \{ text: clean, platform, signals: signals\.slice\(0, 13\), local \};/);
    const cap = Number(/AI_MAX_CHARS = ([0-9e.]+)/.exec(background)?.[1]);
    expect(cap).toBeGreaterThan(0);
    expect(cap).toBeLessThanOrEqual(2000);
    expect(content).toMatch(/const local = r\.verdict === "caution" \? "caution" : "none";/);
  });

  it("the reply the route sends is one the extension reads: the same three verdicts and a reason", () => {
    const parser = between(background, "function parseOpinion(body)", "// src/lib/redact.ts");
    const theirs = [...parser.matchAll(/verdict !== "([a-z]+)"/g)].map((m) => m[1]!).sort();
    expect(theirs).toEqual(["safe", "scam", "suspicious"]);
    expect(parser).toMatch(/const \{ verdict, reason \} = body;/);
    for (const v of theirs) expect(parseAssessment(JSON.stringify({ verdict: v, reason: "ok" }))).toMatchObject({ verdict: v });
    expect(parseAssessment(JSON.stringify({ verdict: "maybe", reason: "ok" }))).toBeNull();
  });

  it("the connect page reaches this build: the pinned id is the manifest key's id, and the message is the one it takes", () => {
    const manifest = JSON.parse(read("manifest.json")) as { key: string; externally_connectable?: { matches?: string[] } };
    // Chrome's id: the first 32 hex digits of the key's SHA-256, each digit mapped 0-f → a-p.
    const hex = createHash("sha256").update(Buffer.from(manifest.key, "base64")).digest("hex").slice(0, 32);
    expect([...hex].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join("")).toBe(ELOGUARD_EXTENSION_ID);
    expect(manifest.externally_connectable?.matches).toEqual(["https://elostate.com/*"]);
    const listener = between(background, "chrome.runtime.onMessageExternal.addListener", "return true;");
    expect(listener).toContain(`m?.type !== "${ELOGUARD_CONNECT_TYPE}"`);
    expect(listener).toMatch(/m\.token/);
    expect(listener).toMatch(/m\.refreshToken/);
  });

  it("a body built the extension's way passes the route's schema", () => {
    const ok = AssessBody.safeParse({ text: "x".repeat(2000), platform: "booking", signals: Array.from({ length: 13 }, () => "off-platform-payment"), local: "caution" });
    expect(ok.success).toBe(true);
  });
});
