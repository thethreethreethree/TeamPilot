import { describe, expect, it } from "vitest";
import { isOriginAllowed } from "../config";
import { originOf, widgetCallerOrigin } from "../widgetCaller";

/**
 * The C.A.R.E widget is an iframe on our own address, so its calls carry our Origin (or, for a GET, only a Referer
 * of the iframe URL). Before 2026-12-15 those were matched against the tenant's allowed list and never matched, so
 * the widget was refused on every customer site. These pin the fix and the boundaries that must not loosen.
 */
const OWN = "https://elostate.com";
const allowed = ["https://acme.com"];
const admits = (o: string | null) => isOriginAllowed({ origin: o ?? "", allowedOrigins: allowed, isProduction: true });

describe("widgetCallerOrigin", () => {
  it("our widget GET (no Origin, Referer = iframe URL) is judged by the embedding site", () => {
    const o = widgetCallerOrigin({ origin: null, referer: `${OWN}/widget/care/abc123`, host: "https://acme.com", ownOrigin: OWN });
    expect(o).toBe("https://acme.com");
    expect(admits(o)).toBe(true);
  });

  it("our widget POST (Origin = our address) is judged by the embedding site", () => {
    expect(admits(widgetCallerOrigin({ origin: OWN, referer: null, host: "https://acme.com", ownOrigin: OWN }))).toBe(true);
  });

  it("our widget embedded on an unlisted site is refused", () => {
    expect(admits(widgetCallerOrigin({ origin: OWN, referer: null, host: "https://evil.com", ownOrigin: OWN }))).toBe(false);
  });

  it("our widget with no embedding report fails closed", () => {
    expect(widgetCallerOrigin({ origin: OWN, referer: null, host: null, ownOrigin: OWN })).toBeNull();
    expect(admits(widgetCallerOrigin({ origin: null, referer: `${OWN}/widget/care/x`, host: "", ownOrigin: OWN }))).toBe(false);
  });

  it("a report that is not a bare http(s) origin is refused, not trimmed", () => {
    for (const host of ["https://acme.com/page", "acme.com", "javascript:alert(1)", "https://acme.com.evil.com"])
      expect(admits(widgetCallerOrigin({ origin: OWN, referer: null, host, ownOrigin: OWN }))).toBe(false);
  });

  it("a direct cross-site call is judged by its own Origin; its host report is ignored", () => {
    expect(widgetCallerOrigin({ origin: "https://evil.com", referer: null, host: "https://acme.com", ownOrigin: OWN })).toBe("https://evil.com");
    expect(widgetCallerOrigin({ origin: "https://acme.com", referer: null, host: "https://evil.com", ownOrigin: OWN })).toBe("https://acme.com");
  });

  it("a cross-site Referer is reduced to its origin before matching", () => {
    expect(admits(widgetCallerOrigin({ origin: null, referer: "https://acme.com/", host: null, ownOrigin: OWN }))).toBe(true);
  });

  it("originOf accepts only http(s) URLs", () => {
    expect(originOf("https://a.com/x?y=1")).toBe("https://a.com");
    expect(originOf("ftp://a.com")).toBeNull();
    expect(originOf("not a url")).toBeNull();
    expect(originOf(null)).toBeNull();
  });
});
