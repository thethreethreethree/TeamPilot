import "server-only";
import { aiRunStaleMs, claimServerRun } from "@/lib/api/aiRunClaim";
import { pitchScoreRunKey } from "@/lib/coach/remote/macroRunKeys";
import { PITCH_SCORE_HOLDER_MAX_S } from "@/lib/coach/v5/sessionRunWindow";
import { scoreSession, type ScoreOutcome } from "./scoreSession";

/**
 * A grading the server starts itself (finalize, label-transcript, attribute-unlabelled, the pitch-score backfill), under
 * the run claim a press of Score this pitch takes (review round 50). Before, a press while the call was being graded
 * after it ended, or two of these at once, found no score yet and paid for the whole grading twice. Resolves to null when
 * another run holds the call's claim: the caller skips it, because the run already going stores the score. A claim that
 * cannot be made runs without one (claimServerRun). scoreSession itself never throws, and neither does this.
 */
export async function scoreSessionOnce(args: Parameters<typeof scoreSession>[0]): Promise<ScoreOutcome | null> {
  const release = await claimServerRun({
    key: pitchScoreRunKey(args.sessionId),
    companyId: args.companyId,
    staleMs: aiRunStaleMs(PITCH_SCORE_HOLDER_MAX_S),
    label: "scoreSession",
  });
  if (!release) return null;
  try {
    return await scoreSession(args);
  } finally {
    await release();
  }
}
