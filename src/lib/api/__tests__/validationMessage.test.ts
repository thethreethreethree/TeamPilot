import { describe, it, expect } from "vitest";
import { z } from "zod";
import { describeIssue, fieldLabel, validationMessage } from "../validationMessage";

/** Audit 2026-12-15: a refused field is named with its reason, from the real zod issue shapes, never "Validation failed." */
const first = (schema: z.ZodType, value: unknown) => {
  const r = schema.safeParse(value);
  if (r.success) throw new Error("expected a refusal");
  return describeIssue(r.error.issues[0]!);
};

describe("validationMessage", () => {
  it("names fields in words", () => {
    expect(fieldLabel(["startDate"])).toBe("Start date");
    expect(fieldLabel(["max_concurrent"])).toBe("Max concurrent");
    expect(fieldLabel(["employeeId"])).toBe("Employee");
    expect(fieldLabel(["items", 0, "title"])).toBe("Title");
    expect(fieldLabel([])).toBe("A value");
  });

  it("says each kind of refusal plainly", () => {
    expect(first(z.object({ name: z.string().min(1) }), { name: "" })).toBe("Name is required.");
    expect(first(z.object({ name: z.string() }), {})).toBe("Name is required.");
    expect(first(z.object({ name: z.string().max(60) }), { name: "x".repeat(61) })).toBe("Name is too long (60 characters at most).");
    expect(first(z.object({ target: z.number().int().positive() }), { target: 0 })).toBe("Target must be more than 0.");
    expect(first(z.object({ pct: z.number().max(100) }), { pct: 150 })).toBe("Pct must be at most 100.");
    expect(first(z.object({ target: z.number().int() }), { target: 1.5 })).toBe("Target must be a whole number.");
    expect(first(z.object({ type: z.enum(["a", "b"]) }), { type: "c" })).toBe("Type isn't one of the allowed choices.");
    expect(first(z.object({ email: z.string().email() }), { email: "x" })).toBe("Email isn't a valid email address.");
    expect(first(z.object({ employeeId: z.string().uuid() }), { employeeId: "x" })).toBe("Employee doesn't point to a real record.");
    expect(first(z.object({ day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }), { day: "soon" })).toBe("Day isn't in the right format.");
    expect(first(z.object({}).strict(), { extra: 1 })).toBe("The request carried a field this action doesn't take.");
  });

  it("keeps a message a route wrote for a person", () => {
    const s = z.object({ a: z.string(), b: z.string() }).refine((v) => v.b >= v.a, { message: "The end date can't be before the start date." });
    expect(first(s, { a: "2026-02-01", b: "2026-01-01" })).toBe("The end date can't be before the start date.");
  });

  it("keeps a message a route set on a built-in check, and words a custom check that has none", () => {
    expect(first(z.object({ name: z.string().min(1, "The company name can't be blank.") }), { name: "" })).toBe("The company name can't be blank.");
    expect(first(z.object({ from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date like 2026-11-01.") }), { from: "x" })).toBe("Use a date like 2026-11-01.");
    expect(first(z.object({ code: z.string().refine(() => false) }), { code: "x" })).toBe("Code isn't valid.");
  });

  it("never answers the bare old phrase", () => {
    expect(validationMessage([])).not.toMatch(/Validation failed/);
  });
});
