import { NextRequest, NextResponse } from "next/server";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { noteRateLimitHit, rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { readJsonObject } from "@/lib/api/readJsonObject";
import { getSession } from "@/lib/data/salesCoach";
import { isRemoteContext } from "@/lib/coach/sessionContext";
import { liveListenNoted } from "@/lib/coach/remote/liveAudio";
import { readIn } from "@/lib/supabase/paginate";

const TIP_MAX = 280;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NOT_LISTENING = "Tips go to the rep from someone listening to the call. Press Listen first.";
const ENDED = "The call has ended, so the tip wasn't sent.";

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f]/;
const LONE_SURROGATE = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;
// Characters that draw nothing: spaces, format characters (soft hyphen, direction marks, bidi controls, zero-width),
// combining marks on their own, and the letters and symbols that are blank by design (Hangul fillers, Braille blank).
const BLANK = /[\s\p{Cf}\p{M}\u115f\u1160\u3164\uffa0\u2800]/gu;
const unstorable = (t: string) => CONTROL.test(t) || LONE_SURROGATE.test(t);
const visible = (t: string) => /[\p{L}\p{N}\p{P}\p{S}]/u.test(t.replace(BLANK, ""));

type TipRow = { id: number; sender_id: string | null; body: string; created_at: string; client_key: string };

/**
 * /api/coach/remote/:id/live-tips — a short written tip to the rep while their remote call is live (C-CI-34, 2027-01-02;
 * live_tips, 0614).
 *
 * GET: the newest 200 tips on this call, oldest first, through the caller's own RLS read: the rep and the managers over them see
 * every one, anyone else only their own. A failed read is a 503, never an empty list.
 *
 * POST { text, key }: someone other than the rep, who can open the live call and is on its listen record (live_listens),
 * sends one line of up to 280 characters. `key` is a uuid the page makes once per press: sending the same press again
 * (the page couldn't tell whether it landed) writes nothing new and answers with the tip already written.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  // A coarse limit by address first, so a signed-out flood doesn't reach the sign-in check unbounded (cross-exam
  // round 70). Only refused sign-ins count toward it (cross-exam round 71): counting signed-in polls too put an office
  // of 21 people on one address over it. The per-person limit follows the sign-in.
  const addr = { id: "remote-live-tips-read-addr", windowMs: 60_000, max: 240 };
  const flood = rateLimit(req, { ...addr, peek: true });
  if (flood) return flood;
  const ctx = await resolveApiAuth(req);
  if (!ctx) {
    noteRateLimitHit(req, addr);
    return NextResponse.json({ error: "Your sign-in has ended. Sign in again." }, { status: 401 });
  }
  // Per person, not per address (supervisor round 69): an office of reps on one address polling their own live calls
  // shared one bucket and were told their checks failed.
  const limited = rateLimit(req, { id: `remote-live-tips-read:${ctx.userId}`, windowMs: 60_000, max: 30, perCaller: true });
  if (limited) return limited;
  const { id } = await params;
  const db = callerScopedDb(req) ?? (await createClient());
  const session = await getSession(id, db);
  if (!session || !isRemoteContext(session.context)) {
    return NextResponse.json({ error: "Call not found or not accessible." }, { status: 404 });
  }
  const { data, error } = await db
    .from("live_tips")
    .select("id, sender_id, body, created_at, client_key")
    .eq("company_id", session.companyId)
    .eq("session_id", id)
    // The newest 200, then put back in order (cross-exam round 69: ascending with a limit dropped the newest).
    .order("id", { ascending: false })
    .limit(200);
  if (error) {
    console.error(`[live-tips] read failed session=${id}: ${error.message}`);
    return NextResponse.json({ error: "Couldn't check the tips sent on this call." }, { status: 503 });
  }
  const rows = ((data ?? []) as TipRow[]).reverse();
  const names = await senderNames(session.companyId, rows);
  if (!names) return NextResponse.json({ error: "Couldn't check the tips sent on this call." }, { status: 503 });
  return NextResponse.json({ tips: rows.map((r) => shape(r, ctx.userId, names)) }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  // A coarse limit by address first, so a signed-out flood doesn't reach the sign-in check unbounded (cross-exam
  // round 70). Only refused sign-ins count toward it (cross-exam round 71): counting signed-in polls too put an office
  // of 21 people on one address over it. The per-person limit follows the sign-in.
  const addr = { id: "remote-live-tips-send-addr", windowMs: 60_000, max: 240 };
  const flood = rateLimit(req, { ...addr, peek: true });
  if (flood) return flood;
  const ctx = await resolveApiAuth(req);
  if (!ctx) {
    noteRateLimitHit(req, addr);
    return NextResponse.json({ error: "Your sign-in has ended. Sign in again." }, { status: 401 });
  }
  // Per person, not per address (supervisor round 69): an office of reps on one address polling their own live calls
  // shared one bucket and were told their checks failed.
  const limited = rateLimit(req, { id: `remote-live-tips-send:${ctx.userId}`, windowMs: 60_000, max: 20, perCaller: true });
  if (limited) return limited;
  const { id } = await params;
  let body: { text?: unknown; key?: unknown };
  try {
    body = await readJsonObject(req);
  } catch {
    return NextResponse.json({ error: "Couldn't read the tip." }, { status: 400 });
  }
  const text = typeof body.text === "string" ? body.text.trim() : "";
  const key = typeof body.key === "string" ? body.key : "";
  if (!text) return NextResponse.json({ error: "Write the tip first." }, { status: 400 });
  // A control character or a lone half of a surrogate pair can't be stored (a NUL or "\ud800" fails every write), and a
  // tip of only invisible characters shows blank on the rep's card (cross-exam rounds 70 and 71).
  if (unstorable(text)) return NextResponse.json({ error: "The tip has a character that can't be sent. Retype it." }, { status: 400 });
  if (!visible(text)) return NextResponse.json({ error: "Write the tip first." }, { status: 400 });
  if (text.length > TIP_MAX) return NextResponse.json({ error: `A tip is up to ${TIP_MAX} characters.` }, { status: 400 });
  if (!UUID.test(key)) return NextResponse.json({ error: "Couldn't read the tip." }, { status: 400 });

  const session = await getSession(id, callerScopedDb(req) ?? (await createClient()));
  if (!session || !isRemoteContext(session.context)) {
    return NextResponse.json({ error: "Call not found or not accessible." }, { status: 404 });
  }
  if (ctx.userId === session.agentId) {
    return NextResponse.json({ error: "Tips go to the rep from someone listening; this is your own call." }, { status: 403 });
  }
  const admin = createAdminClient();
  // The same press sent again: answer with the tip it already wrote, even once the call has ended.
  const again = await findByKey(admin, session.companyId, id, ctx.userId, key);
  if (again === "failed") return NextResponse.json({ error: "Couldn't send the tip just now. It is kept here; try again." }, { status: 503 });
  if (again) return NextResponse.json({ tip: await shapeOne(again, ctx.userId, session.companyId) });

  if (session.status !== "active") return NextResponse.json({ ended: true, error: ENDED }, { status: 409 });
  try {
    if (!(await liveListenNoted(session.companyId, id, ctx.userId))) {
      return NextResponse.json({ error: NOT_LISTENING }, { status: 403 });
    }
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    return NextResponse.json({ error: "Couldn't send the tip just now. It is kept here; try again." }, { status: 503 });
  }
  const { error } = await admin
    .from("live_tips")
    .upsert(
      { company_id: session.companyId, session_id: id, rep_id: session.agentId ?? null, sender_id: ctx.userId, body: text, client_key: key },
      { onConflict: "session_id,sender_id,client_key", ignoreDuplicates: true },
    );
  if (error) {
    console.error(`[live-tips] write failed session=${id}: ${error.message}`);
    return NextResponse.json({ error: "Couldn't send the tip just now. It is kept here; try again." }, { status: 503 });
  }
  const row = await findByKey(admin, session.companyId, id, ctx.userId, key);
  if (!row || row === "failed") {
    // Written (no error), but not read back: the page reads the list again rather than offering a second send.
    return NextResponse.json({ sent: true }, { status: 201 });
  }
  return NextResponse.json({ tip: await shapeOne(row, ctx.userId, session.companyId) }, { status: 201 });
}

async function findByKey(
  admin: ReturnType<typeof createAdminClient>,
  companyId: string,
  sessionId: string,
  senderId: string,
  key: string,
): Promise<TipRow | null | "failed"> {
  const { data, error } = await admin
    .from("live_tips")
    .select("id, sender_id, body, created_at, client_key")
    .eq("company_id", companyId)
    .eq("session_id", sessionId)
    .eq("sender_id", senderId)
    .eq("client_key", key)
    .maybeSingle();
  if (error) {
    console.error(`[live-tips] key read failed session=${sessionId}: ${error.message}`);
    return "failed";
  }
  return (data as TipRow | null) ?? null;
}

async function senderNames(companyId: string, rows: TipRow[]): Promise<Map<string, string> | null> {
  const ids = [...new Set(rows.map((r) => r.sender_id).filter((x): x is string => !!x))];
  const names = new Map<string, string>();
  if (!ids.length) return names;
  const admin = createAdminClient();
  const { data: people, error } = await readIn<{ id: string; full_name: string | null }>(
    ids,
    (chunk) => admin.from("profiles").select("id, full_name").eq("company_id", companyId).in("id", chunk).order("id").limit(chunk.length),
    { cap: ids.length },
  );
  if (error) {
    console.error(`[live-tips] names read failed: ${error.message}`);
    return null;
  }
  for (const p of people) names.set(p.id, p.full_name?.trim() || "A teammate");
  return names;
}

function shape(r: TipRow, viewer: string, names: Map<string, string>) {
  return {
    id: r.id,
    at: r.created_at,
    text: r.body,
    key: r.sender_id === viewer ? r.client_key : null,
    you: r.sender_id === viewer,
    name: r.sender_id ? names.get(r.sender_id) ?? "A former teammate" : "A former teammate",
  };
}

async function shapeOne(r: TipRow, viewer: string, companyId: string) {
  return shape(r, viewer, (await senderNames(companyId, [r])) ?? new Map());
}
