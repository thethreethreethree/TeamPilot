import { describe, it, expect } from "vitest";
import { frameAncestorsFor } from "../frameAncestors";

describe("frameAncestorsFor", () => {
  it("no list, an empty list or only junk → no restriction (today's behaviour)", () => {
    expect(frameAncestorsFor(null)).toBeNull();
    expect(frameAncestorsFor([])).toBeNull();
    expect(frameAncestorsFor(["not a url", "javascript:alert(1)", 7])).toBeNull();
  });
  it("each site reduced to its origin; self always allowed", () => {
    expect(frameAncestorsFor(["https://shop.example.com/checkout?x=1", "http://localhost:3000"])).toBe("frame-ancestors 'self' https://shop.example.com http://localhost:3000");
  });
  it("an entry can't smuggle another directive", () => {
    expect(frameAncestorsFor(["https://a.com; script-src *"])).toBeNull();
    expect(frameAncestorsFor(["https://a.com; script-src *", "https://b.com"])).toBe("frame-ancestors 'self' https://b.com");
  });
});
