import { describe, it, expect } from "vitest";
import { countOf } from "../countOf";

describe("countOf", () => {
  it("is singular for exactly one and plural otherwise, zero included", () => {
    expect(countOf(1, "day")).toBe("1 day");
    expect(countOf(2, "day")).toBe("2 days");
    expect(countOf(0, "call")).toBe("0 calls");
    expect(countOf(1.5, "day")).toBe("1.5 days");
  });
  it("takes an irregular plural", () => {
    expect(countOf(1, "person", "people")).toBe("1 person");
    expect(countOf(4, "person", "people")).toBe("4 people");
  });
});
