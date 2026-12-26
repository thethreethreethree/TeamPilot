/**
 * A why-patterns build whose answer was lost (sweep 2026-12-26), on the Sessions page. A set with enough data is saved,
 * so it is read back and one saved since the press is shown. Until then, and until the route's time is up since the
 * press, the build button is held behind a read-only Check again; after that, a read that worked and showed none frees
 * it as "Build again anyway". A second press while one is building is the route's 409 `building`, held the same way.
 * PATTERNS_MAX_S is the why-patterns route's maxDuration.
 */
import { stoppedRunLine } from "@/lib/http/lostAnswer";

export const PATTERNS_MAX_S = 60;
export const PATTERNS_RUNNING = "Your patterns have not come back yet and may still be being built, so the button stays off until they are saved or their time is up.";
/** The platform stopped the run (504/408): held until the server lets go of it (review round 48). */
export const PATTERNS_STOPPED = stoppedRunLine("Building your patterns", "the button stays off");
export const PATTERNS_UNREAD = "Couldn't check whether your patterns were saved, so the button stays off. Use Try again to read them.";
export const PATTERNS_FREED = "No new patterns were saved, so you can build them again.";
