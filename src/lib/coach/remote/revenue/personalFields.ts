import { coerceValue, valueWord, type FieldValue } from "./aiFields";

/**
 * A person's own fields on deals (0600; Gong gap C-DEAL-63, "Add any additional fields you want, they will be visible
 * only to you. Add / Remove Fields"). Pure: the list rules (rss_valid_personal_fields mirrored), a value in its field's
 * type (0470's coerceValue, so the database's rss_valid_ai_field_value accepts it), and the field id a press makes.
 *
 * Only the owner reads or writes these in the product (owner-only RLS): the route reads with the caller's own client, and
 * no agent, Ask, AI prompt or manager view names these tables. The one exception is the customer data copy and erasure
 * (erasure/export, the erasure search), which read a text value that names the customer with the service role; the
 * panel says so (review round 46).
 */
export const PERSONAL_TYPES = ["text", "yes_no", "number", "date"] as const;
export type PersonalType = (typeof PERSONAL_TYPES)[number];
export type PersonalField = { id: string; name: string; type: PersonalType };
export const MAX_PERSONAL_FIELDS = 20;
export const TYPE_WORD: Record<PersonalType, string> = { text: "Text", yes_no: "Yes / no", number: "Number", date: "Date" };

const KEY_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isPressKey = (k: unknown): k is string => typeof k === "string" && KEY_RE.test(k);

/**
 * A new field's id, from the press's key: the same press always makes the same id, so a list read back after a press
 * with no answer shows whether that press landed (and an "again anyway" sends the same field, never a second one).
 */
export function fieldIdOfKey(key: string): string {
  return `p${key.replace(/-/g, "").toLowerCase().slice(0, 31)}`;
}

/** The list as stored, checked as the database does; anything else reads as an empty list. */
export function readList(raw: unknown): PersonalField[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (f): f is PersonalField =>
      !!f && typeof f === "object" && typeof (f as PersonalField).id === "string" && typeof (f as PersonalField).name === "string" && PERSONAL_TYPES.includes((f as PersonalField).type),
  );
}

/** The list after adding one field; a sentence when it can't be added. */
export function withField(list: PersonalField[], key: string, name: string, type: string): PersonalField[] | string {
  const n = name.trim();
  if (n.length < 1 || n.length > 40) return "Give the field a name of 1 to 40 characters.";
  if (!PERSONAL_TYPES.includes(type as PersonalType)) return "Pick a type: text, yes / no, number or date.";
  if (list.length >= MAX_PERSONAL_FIELDS) return `You have ${MAX_PERSONAL_FIELDS} fields, the most there can be. Remove one first.`;
  if (list.some((f) => f.name.trim().toLowerCase() === n.toLowerCase())) return "You already have a field with that name.";
  return [...list, { id: fieldIdOfKey(key), name: n, type: type as PersonalType }];
}

/** A person's value in the field's type, or null when it doesn't fit. */
export function personalValue(f: PersonalField, raw: unknown): FieldValue | null {
  return coerceValue({ id: f.id, name: f.name, question: f.name, type: f.type }, raw);
}

export type PersonalValue = { fieldId: string; value: FieldValue | null; at: string };

/** The current value of each field on the list, from the live rows (the latest row per field and type; a clear is empty). */
export function currentValues(list: PersonalField[], live: Array<{ field_id: string; field_type: string; action: string; value: unknown; created_at: string }>): PersonalValue[] {
  return list.flatMap((f) => {
    const row = live.find((r) => r.field_id === f.id && r.field_type === f.type);
    if (!row) return [];
    return [{ fieldId: f.id, value: row.action === "write" ? (row.value as FieldValue) : null, at: row.created_at }];
  });
}

/** What the input shows for a value. */
export function draftOf(v: FieldValue | null | undefined): string {
  if (!v) return "";
  if ("yes" in v) return v.yes ? "yes" : "no";
  if ("number" in v) return String(v.number);
  return valueWord(v);
}
