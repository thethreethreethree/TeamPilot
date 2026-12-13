import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { withoutUngivenLinks } from "../links";

describe("withoutUngivenLinks (C.A.R.E. replies)", () => {
  const given = "Knowledge: help lives at acme.com/help and pricing at https://www.acme.com/pricing.";
  it("keeps a link it was given, matched loosely (scheme, www, trailing slash, case)", () => {
    const r = withoutUngivenLinks("See https://acme.com/help/ or https://ACME.com/pricing.", given);
    expect(r).toEqual({ text: "See https://acme.com/help/ or https://ACME.com/pricing.", removed: [] });
  });
  it("takes out a link nobody gave it, and tidies the spacing", () => {
    const r = withoutUngivenLinks("You can reset it at https://acme-login.example.com/reset , then sign in.", given);
    expect(r.removed).toEqual(["https://acme-login.example.com/reset"]);
    expect(r.text).toBe("You can reset it at, then sign in.");
  });
  it("a look-alike of a given link is not given", () => {
    expect(withoutUngivenLinks("Go to https://acme.com.evil.io/help", given).removed).toEqual(["https://acme.com.evil.io/help"]);
  });
  it("no links → unchanged", () => {
    expect(withoutUngivenLinks("Happy to help!", given)).toEqual({ text: "Happy to help!", removed: [] });
  });
});

describe("every C.A.R.E. reply path applies it after the handoff strip", () => {
  const ROUTES = ["src/app/api/care/conversations/[id]/messages/route.ts", "src/app/api/care/inbound/email/route.ts", "src/app/api/care/demo/ask/route.ts"];
  it.each(ROUTES)("%s", (f) => {
    const src = readFileSync(join(process.cwd(), f), "utf8");
    expect(src).toMatch(/withoutUngivenLinks\(/);
    // Either wrapped around the strip, or on the stripped text afterwards — never on text still holding the sentinel.
    const nested = /withoutUngivenLinks\(stripHandoffSentinel\(/.test(src);
    expect(nested || src.indexOf("withoutUngivenLinks(") > src.indexOf("stripHandoffSentinel(")).toBe(true);
  });
});
