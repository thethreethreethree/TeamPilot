import { readResource } from "@/lib/api/publicApiRead";

/** GET /api/v1/coaching — coaching activity per manager over ?days 7 | 30 | 90 (F31.3). Key auth, company-pinned, counts only. */
export async function GET(req: Request) {
  return readResource(req, "coaching");
}
