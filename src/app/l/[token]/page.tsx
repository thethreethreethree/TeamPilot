import { createClient } from "@/lib/supabase/server";
import { collateralLink } from "@/lib/coach/remote/engage/collateral";

/**
 * /l/<token> — a piece of collateral a rep added to an email on a deal (0603; Gong gap C-DEAL-69; review round 51).
 * Public: the buyer has no account. The page names the company that sent it, the collateral and the site it opens on,
 * and Continue (a POST to /l/<token>/open) counts the open and goes on. Opening this page counts nothing. Never a
 * straight redirect: any company makes its own library, so one would let anyone send people anywhere from elostate.com.
 */
const TOKEN = /^[A-Za-z0-9_-]{32}$/;
type Info = { name: string; company: string; host: string } | "nowhere" | "failed";

async function readInfo(token: string): Promise<Info> {
  if (!TOKEN.test(token)) return "nowhere";
  try {
    const db = await createClient();
    const { data, error } = await db.rpc("collateral_link_info", { p_token: token });
    if (error) return "failed";
    const row = (Array.isArray(data) ? data[0] : null) as { name?: unknown; company_name?: unknown; link_url?: unknown } | null | undefined;
    const to = collateralLink(typeof row?.link_url === "string" ? row.link_url : null);
    if (!row || !to || typeof row.name !== "string") return "nowhere";
    return { name: row.name, company: typeof row.company_name === "string" && row.company_name.trim() ? row.company_name : "A company", host: new URL(to).host };
  } catch {
    return "failed";
  }
}

export default async function CollateralLinkPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const info = await readInfo(token);
  return (
    <main className="flex min-h-screen items-center justify-center bg-base p-6">
      <meta name="robots" content="noindex" />
      {/* same-origin, never no-referrer: under no-referrer a browser sends "Origin: null" on Continue's own POST and the
          open route could not tell it from another site (review round 52). The hop to the outside site carries
          Referrer-Policy: no-referrer on the 303, so the token never leaves either way. */}
      <meta name="referrer" content="same-origin" />
      <div className="w-full max-w-md space-y-4 rounded-2xl border border-default bg-surface p-6 text-center">
        {info === "nowhere" ? (
          <p role="alert" className="text-sm text-primary">This link does not lead anywhere. Ask the person who sent it for a new one.</p>
        ) : info === "failed" ? (
          <p role="alert" className="text-sm text-primary">This link could not be opened just now. Try it again in a minute.</p>
        ) : (
          <>
            <p className="text-sm text-primary">
              <span className="font-semibold">{info.company}</span> shared <span className="font-semibold">“{info.name}”</span> with you.
            </p>
            <p className="text-xs text-secondary">
              It opens on <span className="font-semibold text-primary">{info.host}</span>, a site outside EloState.
            </p>
            {/* The names above are the sending company's own words (review round 52): say who wrote them. */}
            <p className="text-xs text-secondary">The names above come from the company that sent this. EloState did not write them and has not checked {info.host}.</p>
            <form method="post" action={`/l/${token}/open`}>
              <button type="submit" className="rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-black">
                Continue to {info.host}
              </button>
            </form>
            <p className="text-[11px] text-muted">EloState tells the sender that it was opened, never who opened it.</p>
          </>
        )}
      </div>
    </main>
  );
}
