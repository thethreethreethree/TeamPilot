import { NextResponse } from "next/server";
import { authenticateApiKey } from "@/lib/api/publicApi";
import { bookMeeting } from "@/lib/api/publicApiMeetings";

/** POST /api/v1/meetings — book a deal's next call (0435; Engage plan E26; Gong F31.4; key scope "meetings"). */
export async function POST(req: Request) {
  const caller = await authenticateApiKey(req, "meetings", "/api/v1/meetings");
  if (caller instanceof NextResponse) return caller;
  return bookMeeting(req, caller);
}
