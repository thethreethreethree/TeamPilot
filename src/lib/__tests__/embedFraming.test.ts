import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/** Call embeds (0405): only /embed pages may be framed by other sites; every other page keeps X-Frame-Options. */
const cfg = readFileSync(join(process.cwd(), "next.config.ts"), "utf8");
describe("framing", () => {
  it("the frame-protected routes exclude only the widget and /embed", () => {
    expect(cfg).toContain('source: "/((?!widget/care/|embed$|embed/).*)"');
    const re = new RegExp("^/((?!widget/care/|embed$|embed/).*)$");
    for (const p of ["/dashboard", "/share", "/embedded-thing", "/embeds"]) expect(re.test(p)).toBe(true);
    for (const p of ["/embed", "/embed/call/x", "/widget/care/x"]) expect(re.test(p)).toBe(false);
  });
  it("/embed pages say who may frame them", () => {
    expect(cfg).toMatch(/source: "\/embed",\s*headers: \[\.\.\.BASE_SECURITY_HEADERS, \{ key: "Content-Security-Policy", value: "frame-ancestors \*" \}\]/);
  });
});
