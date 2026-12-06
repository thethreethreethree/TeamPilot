import { NextResponse } from "next/server";
import { authenticateApiKey } from "@/lib/api/publicApi";
import { logActivity } from "@/lib/api/publicApiActivities";
import { readResource } from "@/lib/api/publicApiRead";

/** GET /api/v1/activities — the activities logged on the company's deals, newest logged first (key scope "read"). */
export async function GET(req: Request) {
  return readResource(req, "activities");
}

/** POST /api/v1/activities — log an email, message or meeting from another tool on a deal (0438; Engage E28; Gong F4.7; key scope "activities"). */
export async function POST(req: Request) {
  const caller = await authenticateApiKey(req, "activities", "/api/v1/activities");
  if (caller instanceof NextResponse) return caller;
  return logActivity(req, caller);
}
