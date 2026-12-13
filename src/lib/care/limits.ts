/**
 * AI replies one C.A.R.E conversation may get in an hour (outside review 2026-12-14). A real chat stays far below one
 * a minute; past this the AI pauses for that chat and the customer is pointed to a person. Counted in the database
 * (support_messages), so it holds across server instances, unlike the per-IP in-memory rate limit.
 */
export const CARE_AI_REPLIES_PER_HOUR = 60;
