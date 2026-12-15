/**
 * Parse a request body that must be a JSON object (audit 2026-12-15).
 *
 * `req.json()` accepts any JSON value, so a body of `null`, `42` or `"x"` parsed without error and the route then
 * read `body.field` off it: `null` threw a TypeError, an unhandled 500, on every route shaped that way (51 of them,
 * plus the `.catch(() => ({}))` routes that destructure the result). This throws instead, exactly as a malformed body
 * does, so each route's own parse-failure path (its catch block or `.catch` fallback) answers.
 *
 * Arrays pass: they are objects, a route reading `.field` off one gets undefined and refuses it in its own checks.
 *
 * The return type is req.json()'s own, so a route keeps the typing it had (`b = await readJsonObject(req)` into a
 * declared shape) without a new cast at each call site.
 */
export class NotAJsonObject extends Error {
  constructor() {
    super("Request body must be a JSON object.");
    this.name = "NotAJsonObject";
  }
}

export async function readJsonObject(req: Pick<Request, "json">): ReturnType<Request["json"]> {
  const v: unknown = await req.json();
  if (typeof v !== "object" || v === null) throw new NotAJsonObject();
  return v;
}
