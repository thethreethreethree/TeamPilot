import { readCall } from "@/lib/api/publicApiRead";
import { isUuid } from "@/lib/api/isUuid";

/** GET /api/v1/calls/{id} — one call, read-only (F31.1). Key auth, company-pinned; a hidden call is 404. */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!isUuid(id)) return Response.json({ error: "Not found." }, { status: 404 });
  return readCall(req, id);
}
