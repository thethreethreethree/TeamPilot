import { describe, it, expect } from "vitest";
import { parseJsonReply } from "../parseJsonReply";

describe("parseJsonReply", () => {
  it("parses plain JSON", () => expect(parseJsonReply('{"a":1}')).toEqual({ a: 1 }));
  it("parses a ```json fence", () => expect(parseJsonReply('```json\n{"a":1}\n```')).toEqual({ a: 1 }));
  it("parses a bare ``` fence", () => expect(parseJsonReply("```\n[1,2]\n```")).toEqual([1, 2]));
  it("parses JSON after a lead-in line", () => expect(parseJsonReply('Here is the task:\n{"title":"x"}')).toEqual({ title: "x" }));
  it("keeps braces inside strings", () => expect(parseJsonReply('{"t":"a {b} c"}')).toEqual({ t: "a {b} c" }));
  it("throws on prose", () => expect(() => parseJsonReply("I can't help with that.")).toThrow(SyntaxError));
  it("throws on empty text", () => expect(() => parseJsonReply("")).toThrow(SyntaxError));
});
