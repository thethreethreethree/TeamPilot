/**
 * One plain sentence for a refused request field (audit 2026-12-15).
 *
 * readBody answered every refused field with "Validation failed.", and most pages show a reply's `error` as it is, so a
 * person saw "Validation failed." with no word on which field or why. This turns the first zod issue into a sentence
 * that names the field and the reason. A message a route wrote itself (a refine/custom issue) is already meant for a
 * person and is kept as written. Pure; no zod import, so it reads only the issue's plain fields.
 */

export type IssueLike = {
  code?: string;
  path?: ReadonlyArray<PropertyKey>;
  message?: string;
  origin?: string;
  minimum?: number | bigint;
  maximum?: number | bigint;
  inclusive?: boolean;
  expected?: string;
  format?: string;
};

/** "startDate" / "start_date" → "Start date"; "employeeId" → "Employee"; no named field → "A value". */
export function fieldLabel(path: ReadonlyArray<PropertyKey> | undefined): string {
  const last = [...(path ?? [])].reverse().find((p): p is string => typeof p === "string" && p.length > 0);
  if (!last) return "A value";
  const words = last
    .replace(/_/g, " ")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .replace(/\s+id$/, "")
    .replace(/\s+ids$/, "s")
    .trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : "A value";
}

const n = (v: number | bigint | undefined) => (v === undefined ? "" : String(v));

/** zod's own wording (v4: "Too small: …", "Invalid input: …", "Invalid option: …", "Unrecognized key: …"; v3: "String must …",
 *  "Required"). Any other message was written by a route for a person, on any check, and is kept as written. */
const ZOD_DEFAULT = /^(Too small|Too big|Invalid|Unrecognized key|Number must|String must|Array must|Expected|Required$)/;
export function isAuthored(message: string | undefined): message is string {
  return typeof message === "string" && message.trim() !== "" && !ZOD_DEFAULT.test(message.trim());
}

export function describeIssue(issue: IssueLike): string {
  if (isAuthored(issue.message)) return issue.message.trim();
  const field = fieldLabel(issue.path);
  const missing = typeof issue.message === "string" && /received undefined/.test(issue.message);
  switch (issue.code) {
    case "custom":
      return `${field} isn't valid.`;
    case "too_small":
      if (issue.origin === "string") return Number(issue.minimum ?? 0) <= 1 ? `${field} is required.` : `${field} needs at least ${n(issue.minimum)} characters.`;
      if (issue.origin === "array" || issue.origin === "set") return `${field} needs at least ${n(issue.minimum)}.`;
      return `${field} must be ${issue.inclusive === false ? "more than" : "at least"} ${n(issue.minimum)}.`;
    case "too_big":
      if (issue.origin === "string") return `${field} is too long (${n(issue.maximum)} characters at most).`;
      if (issue.origin === "array" || issue.origin === "set") return `${field} can have at most ${n(issue.maximum)}.`;
      return `${field} must be ${issue.inclusive === false ? "less than" : "at most"} ${n(issue.maximum)}.`;
    case "invalid_type":
      if (missing) return `${field} is required.`;
      if (issue.expected === "int") return `${field} must be a whole number.`;
      if (issue.expected === "number") return `${field} must be a number.`;
      return `${field} isn't the right kind of value.`;
    case "invalid_value":
    case "invalid_enum_value":
      return `${field} isn't one of the allowed choices.`;
    case "invalid_format":
    case "invalid_string":
      if (issue.format === "email") return `${field} isn't a valid email address.`;
      if (issue.format === "uuid" || issue.format === "guid") return `${field} doesn't point to a real record.`;
      if (issue.format === "url") return `${field} isn't a valid web address.`;
      return `${field} isn't in the right format.`;
    case "unrecognized_keys":
      return "The request carried a field this action doesn't take.";
    default:
      return `${field} isn't valid.`;
  }
}

/** The reply's `error` text for a refused body: the first issue, said plainly. */
export function validationMessage(issues: ReadonlyArray<IssueLike>): string {
  return issues.length > 0 ? describeIssue(issues[0]!) : "Something in the request isn't valid.";
}
