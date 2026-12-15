import { describe, it, expect } from "vitest";
import { errorText } from "../errorText";

describe("errorText", () => {
  it("a dropped connection reads as one plain sentence", () => {
    expect(errorText(new TypeError("Failed to fetch"), "Couldn't save.")).toBe("Couldn't reach the server. Check your connection and try again.");
    expect(errorText(new TypeError("Load failed"))).toBe("Couldn't reach the server. Check your connection and try again.");
  });
  it("a bare status reads as the fallback", () => {
    for (const m of ["HTTP 500", "tags 404", "chunk 3 HTTP 502"]) expect(errorText(new Error(m), "Couldn't load the tags.")).toBe("Couldn't load the tags.");
  });
  it("a sentence keeps its words and loses a trailing status", () => {
    expect(errorText(new Error("Couldn't load (HTTP 500)"), "x")).toBe("Couldn't load");
    expect(errorText(new Error("That stage still has deals in it."), "x")).toBe("That stage still has deals in it.");
    expect(errorText(new Error("Max 500"), "x")).toBe("Max 500");
    expect(errorText(new Error("Could not load growth (status 503)."), "x")).toBe("Could not load growth.");
  });
  it("a code, JSON blob or stack reads as the fallback", () => {
    expect(errorText(new Error("PGRST116"), "x")).toBe("x");
    expect(errorText(new Error('{"code":"23505"}'), "x")).toBe("x");
    expect(errorText(new Error("boom at foo.js:12"), "x")).toBe("x");
    expect(errorText(undefined, "x")).toBe("x");
    expect(errorText(new SyntaxError(`Unexpected token '<', "<!DOCTYPE "... is not valid JSON`), "x")).toBe("x");
    expect(errorText(new Error("Unexpected end of JSON input"), "x")).toBe("x");
    expect(errorText(new Error('new row violates row-level security policy for table "deals"'), "x")).toBe("x");
    expect(errorText(new Error('column "stage_id" does not exist'), "x")).toBe("x");
  });
});
