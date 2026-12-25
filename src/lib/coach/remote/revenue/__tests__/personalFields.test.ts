import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { currentValues, fieldIdOfKey, MAX_PERSONAL_FIELDS, personalValue, readList, withField, type PersonalField } from "../personalFields";

/** C-DEAL-63: the list rules mirror rss_valid_personal_fields (0600); a value is in its field's type. */
const K = "aaaaaaaa-0000-4000-8000-00000000000f";
describe("personal deal fields", () => {
  it("a press makes one stable id the database accepts", () => {
    expect(fieldIdOfKey(K)).toBe(fieldIdOfKey(K));
    expect(fieldIdOfKey(K)).toMatch(/^[a-z0-9][a-z0-9_-]{0,39}$/);
  });

  it("adds a field, refusing an empty or long name, an unknown type, a duplicate name and a 21st field", () => {
    expect(withField([], K, " Champion ", "text")).toEqual([{ id: fieldIdOfKey(K), name: "Champion", type: "text" }]);
    expect(withField([], K, " ", "text")).toMatch(/name of 1 to 40/);
    expect(withField([], K, "x".repeat(41), "text")).toMatch(/name of 1 to 40/);
    expect(withField([], K, "A", "choice")).toMatch(/Pick a type/);
    expect(withField([{ id: "a", name: "champion", type: "text" }], K, "Champion", "date")).toMatch(/already have/);
    const full: PersonalField[] = Array.from({ length: MAX_PERSONAL_FIELDS }, (_, i) => ({ id: `f${i}`, name: `F${i}`, type: "text" }));
    expect(withField(full, K, "One more", "text")).toMatch(/most there can be/);
    expect(MAX_PERSONAL_FIELDS).toBe(20);
    // The same cap as the database's check.
    expect(readFileSync(join(process.cwd(), "supabase/migrations/0600_personal_deal_fields.sql"), "utf8")).toMatch(/jsonb_array_length\(p\) between 0 and 20/);
  });

  it("a value is in its field's type", () => {
    expect(personalValue({ id: "a", name: "A", type: "number" }, "1,200")).toEqual({ number: 1200 });
    expect(personalValue({ id: "a", name: "A", type: "date" }, "2026-02-30")).toBeNull();
    expect(personalValue({ id: "a", name: "A", type: "yes_no" }, false)).toEqual({ yes: false });
    expect(personalValue({ id: "a", name: "A", type: "text" }, "  ")).toBeNull();
  });

  it("reads only well-formed fields, and a clear is an empty value", () => {
    expect(readList([{ id: "a", name: "A", type: "text" }, { id: "b", name: "B", type: "choice" }, null])).toEqual([{ id: "a", name: "A", type: "text" }]);
    const list: PersonalField[] = [{ id: "a", name: "A", type: "text" }, { id: "b", name: "B", type: "number" }];
    expect(currentValues(list, [
      { field_id: "a", field_type: "text", action: "clear", value: null, created_at: "t1" },
      { field_id: "b", field_type: "text", action: "write", value: { text: "old type" }, created_at: "t0" },
    ])).toEqual([{ fieldId: "a", value: null, at: "t1" }]);
  });
});
