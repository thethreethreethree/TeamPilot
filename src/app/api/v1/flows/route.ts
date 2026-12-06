import { NextResponse } from "next/server";
import { authenticateApiKey } from "@/lib/api/publicApi";
import { readResource } from "@/lib/api/publicApiRead";
import { writeFlows } from "@/lib/api/publicApiFlows";

/** GET /api/v1/flows — the public read API (Engage plan E16; Gong F31.3 / F24.7). Key auth ("read"), company-pinned. */
export async function GET(req: Request) {
  return readResource(req, "flows");
}

/** POST /api/v1/flows — assign a contact to a company flow, or take an enrolment out (0433; key scope "flows"). */
export async function POST(req: Request) {
  const caller = await authenticateApiKey(req, "flows", "/api/v1/flows");
  if (caller instanceof NextResponse) return caller;
  return writeFlows(req, caller);
}
