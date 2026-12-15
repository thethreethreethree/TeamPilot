import { NextRequest, NextResponse } from "next/server";
import { isUuid } from "@/lib/api/isUuid";
import { createClient } from "@/lib/supabase/server";
import { getDissectTopic } from "@/lib/data/dissect";

/**
 * GET /api/dissect/topics/[id] — load one saved dissection.
 *
 * Owner-private: getDissectTopic uses the RLS user client, so a topic that isn't
 * the caller's own returns null → 404. No cross-user read.
 */
export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth?.user) {
    return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  }
  const { id } = await context.params;
  if (!isUuid(id)) return NextResponse.json({ error: "Not found." }, { status: 404 });
  let topic: Awaited<ReturnType<typeof getDissectTopic>>;
  try {
    topic = await getDissectTopic(id);
  } catch (e) {
    console.error(`[dissect/topics/:id] read failed id=${id}: ${e instanceof Error ? e.message : String(e)}`);
    return NextResponse.json({ error: "Couldn't open that saved dissection." }, { status: 500 });
  }
  if (!topic) {
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  }
  return NextResponse.json({ topic });
}
