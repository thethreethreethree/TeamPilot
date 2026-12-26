/**
 * /api/schedule/events' maxDuration (review round 47): how long a schedule change whose answer was lost may still be
 * landing. Before then a read that still shows the old schedule may have come before the write, so the grid says the
 * change may still be landing rather than that it failed. A test reads the route.
 */
export const SCHEDULE_EVENTS_MAX_S = 30;
