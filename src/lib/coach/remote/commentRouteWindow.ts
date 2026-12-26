/**
 * The call comment and reply routes' maxDuration (sweep 2026-12-26, review round 47). They export it, so a screen
 * whose comment answer was lost knows how long the insert (and the agents run after it) may still take. A test reads
 * both routes. The remote call's comments, the Recordings tab and a call's page all hold a lost comment for it.
 */
export const COMMENT_ROUTE_MAX_S = 60;
