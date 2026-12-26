import { NextRequest, NextResponse } from "next/server";
import { DissectBody } from "@/lib/coach/extension/dissectBody";
import { guardExtensionRequest } from "@/lib/api/extensionGuard";
import { resolveRepName } from "@/lib/coach/extension/repName";
import { generateSalesTextDissect, SalesTextDissectUnavailableError } from "@/lib/coach/extension/salesTextDissect";
import { withAiRunClaim } from "@/lib/api/aiRunClaim";
import { salesDissectRunKey } from "@/lib/care/extensionRunKeys";

/**
 * POST /api/coach/extension/dissect — Dissect a sales conversation, for the Sales Coach browser extension.
 *
 * Text-in → a SALES read (what's working, the opportunity, the next move) grounded in the pasted thread.
 * Uses the text-in engine (generateSalesTextDissect) because the extension's only input is the raw text of
 * the conversation the rep is viewing on an external platform — the segment-based v5 sales dissect needs a
 * DB session and does not fit. Honest-empty (hasSignal:false) on a thin thread — never a fabricated read
 * (§0 / §3.4).
 *
 * Gates + rate limiting reuse the shared, product-neutral guard (guardExtensionRequest): coarse per-IP
 * guard before auth, per-USER limit after; requireEntitledExtensionUser rejects removed users +
 * non-entitled tenants — the SAME posture as the C.A.R.E extension routes. EPHEMERAL: the scanned text is
 * processed and NOT stored.
 * ONE RUN AT A TIME (sweep 2026-12-26): because nothing is stored, the same conversation pressed again while it is read
 * (from the extension or the phone) is a 409 with `building: true` (extensionRunKeys.salesDissectRunKey), and nothing is
 * paid twice.
 */

export const runtime = "nodejs";
export const maxDuration = 60;


export async function POST(req: NextRequest) {
  const guard = await guardExtensionRequest(req, { tool: "coach-dissect", perUserMax: 20, schema: DissectBody, productLabel: "Sales Coach extension" });
  if (!guard.ok) return guard.response;
  const { user, body } = guard;

  // Rep identity anchor: the scanned thread is unlabeled, so name the rep to keep the read from
  // mis-attributing the prospect's words to the rep. Best-effort — a miss degrades, never fabricates.
  const repName = await resolveRepName(user.userId);

  // One paid read at a time per rep and conversation (sweep 2026-12-26), taken after the gate and the name read.
  const key = salesDissectRunKey(user.userId, { conversation: body.conversation });
  return withAiRunClaim({ key, companyId: user.companyId, maxDurationSeconds: maxDuration, label: "coach/extension/dissect" }, async () => {
    let dissect;
    try {
      dissect = await generateSalesTextDissect({
        // Review 2026-12-14: without the company the call was billed to nobody and never reached the company's meter.
        companyId: user.companyId,
        sourceText: body.conversation,
        repName,
      });
    } catch (e) {
      if (!(e instanceof SalesTextDissectUnavailableError)) throw e;
      return NextResponse.json({ error: "Dissect couldn't reach the AI. Try again in a moment." }, { status: 502 });
    }
    return NextResponse.json({ dissect });
  });
}
