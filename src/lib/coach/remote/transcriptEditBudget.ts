/**
 * The transcript-edit route's maxDuration, in seconds (src/app/api/coach/sales-session/[id]/transcript-edit/route.ts).
 * A notes refresh runs after the route answers, within that time, so a refresh whose answer was lost may still land
 * until it has passed (review round 43). The client cannot import the route (it pulls in server-only code), so the
 * value lives here and a test checks it against the route's own export (CLAUDE.md §2.2).
 */
export const TRANSCRIPT_EDIT_MAX_S = 300;
