import { after, NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { collateralLink } from "@/lib/coach/remote/engage/collateral";
import { fireCollateralOpened } from "@/lib/coach/remote/engage/agents";

/**
 * POST /l/<token>/open — the Continue button on the collateral page (0603; Gong gap C-DEAL-69; review round 51). The page
 * at /l/<token> names who sent it, what it is and the site it opens on; only this press counts an open (at most 100 an
 * hour per link) and goes on, with a 303 to the company library's link. Never a GET: a plain elostate.com link that went
 * straight on let any company send people anywhere, and a mail service checking links counted as an open. A press from
 * another site is refused, so no other page can send someone through here. Nothing about the person is kept.
 */
// 0606 (C-ENG-04): the collateral-opened agents run after the reply, within this limit, as on the other routes that run
// agents after answering (a brief or a playbook read is an AI call).
export const maxDuration = 90;
const TOKEN = /^[A-Za-z0-9_-]{32}$/;
const HEADERS = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex" };
const NOWHERE = "This link does not lead anywhere. Ask the person who sent it for a new one.";
const LATER = "This link could not be opened just now. Try it again in a minute.";

function plain(text: string, status: number) {
  return new NextResponse(text, { status, headers: { ...HEADERS, "Content-Type": "text/plain; charset=utf-8" } });
}

/**
 * A press from the page itself: the browser's Origin names this site, and it is not marked as coming from another. An
 * "Origin: null" (what a page under a no-referrer policy sends, even to its own site) counts only when the browser also
 * says the press came from this same origin (review round 52).
 */
function fromThisSite(req: NextRequest): boolean {
  const fetchSite = req.headers.get("sec-fetch-site");
  if (fetchSite === "cross-site" || fetchSite === "same-site") return false;
  const origin = req.headers.get("origin");
  if (!origin) return true;
  if (origin === "null") return fetchSite === "same-origin";
  try {
    return new URL(origin).host === (req.headers.get("host") ?? req.nextUrl.host);
  } catch {
    return false;
  }
}

/** PostgREST / Postgres codes for a function that is not there (as src/lib/api/treeAccess.ts). */
const MISSING_FUNCTION = new Set(["PGRST202", "42883"]);

export async function POST(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const limited = rateLimit(req, { id: "collateral-open", windowMs: 60_000, max: 60 });
  if (limited) return limited;
  const { token } = await params;
  if (!TOKEN.test(token)) return plain(NOWHERE, 404);
  if (!fromThisSite(req)) return plain("Open this link from the page it came with.", 403);
  let url: string | null = null;
  // 0607 (cross-exam round 53): whether THIS press counted an open, so the agents run on a buyer's press and never on the
  // rep's own press of a link someone opened days ago.
  let counted = false;
  try {
    const db = await createClient();
    const { data, error } = await db.rpc("record_collateral_open_counted", { p_token: token });
    if (error && MISSING_FUNCTION.has(String(error.code))) {
      // 0607 not applied (code deployed before db:apply, or a rollback; cross-exam round 54): 0605's function still counts
      // the open and returns the link, so the buyer goes on. Whether this press counted is unknown, so no agents run.
      const old = await db.rpc("record_collateral_open", { p_token: token });
      if (old.error) return plain(LATER, 503);
      url = typeof old.data === "string" ? old.data : null;
    } else {
      if (error) return plain(LATER, 503);
      const got = data && typeof data === "object" ? (data as { url?: unknown; counted?: unknown }) : null;
      url = typeof got?.url === "string" ? got.url : null;
      counted = got?.counted === true;
    }
  } catch {
    return plain(LATER, 503);
  }
  // The database only stores https links (0596/0603 checks); checked again here so this never sends anyone elsewhere.
  const to = collateralLink(url);
  if (!to) return plain(NOWHERE, 404);
  // 0606 (C-ENG-04): agents on "the buyer opened collateral" run after the reply, so the buyer never waits on them, and
  // only when this press counted an open (0607).
  if (counted) after(() => fireCollateralOpened(null, token));
  return NextResponse.redirect(to, { status: 303, headers: HEADERS });
}
