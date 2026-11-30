/**
 * The account brief (revenue Phase 12a, 0409; Gong F13.4 account briefs, F21.2 the account panel). One read of an
 * account's latest calls across its deals: where the account stands, what it cares about, the risks it raised, the
 * next steps — each point resting on transcript lines (the deal brief's rule and parser: a point with no cited line is
 * dropped, an empty brief says the calls don't show enough). Stored once per basis, stale when a call changes.
 */
export { basisKey, basisSessions, parseDealBrief as parseAccountBrief, type DealBriefBody as AccountBriefBody } from "./dealBrief";

/** How many of the account's newest calls a brief reads, and the shared line budget. */
export const ACCOUNT_CALLS = 8;
export const ACCOUNT_LINES = 1400;

export const ACCOUNT_BRIEF_SYSTEM = `You brief a sales manager on one customer account, using only the transcripts of its calls (they may be on
different deals with the same company). Answer as JSON only.

Return exactly:
{"standing": "...", "happened": [P], "risks": [P], "next": [P]}
where P is {"text": "...", "cites": [{"call": <call number>, "seq": <line number>}]}

- "standing": one plain sentence on where the relationship with this account stands now.
- "happened": what this account cares about most — its goals, priorities and what it has said it needs — at most 5.
- "risks": concerns, objections or blockers the account's people raised, at most 4.
- "next": the next steps the team should take with this account, each a short imperative (under 15 words), at most 4.
- Every point cites the lines it rests on: the call's number (C1, C2, ... as given) and the line's [number].
  A point with no line is not a point. Never guess, assume or invent. If the calls don't show something, leave it out.`;
