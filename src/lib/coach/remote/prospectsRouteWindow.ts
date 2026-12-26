/**
 * /api/coach/remote/prospects' maxDuration (review round 47). The route exports it, so a screen whose add got no answer
 * knows how long the insert (and the agents run after it) may still take: before then a read that does not show the
 * new prospect may have come before the insert, and offering "again anyway" there invited a second deal. A test reads
 * the route.
 */
export const PROSPECTS_ROUTE_MAX_S = 60;
