import type { Change } from "./pipelineChanges";

/**
 * Team activity feed (gap C-CI-88; Gong's activity view: "calls happening, deals worked, emails going out"). One list,
 * newest first, merged from three records the caller may already read — never a new store:
 *   · calls: remote sales sessions that started in the window (in progress when not yet ended);
 *   · deals: pipelineChanges in the window (new, won, lost, stage moved, amount changed, close date moved);
 *   · engage: flow steps done, replies and meetings booked (engage_activities).
 * Pure; capped so a busy team's week stays readable, and the cap is said.
 */
export const FEED_CAP = 200;

export type FeedItem =
  | { kind: "call"; at: string; repId: string; sessionId: string; label: string | null; inProgress: boolean; outcome: string | null }
  | { kind: "deal"; at: string; prospectId: string; name: string | null; change: Change["kind"]; repId: string | null }
  | { kind: "engage"; at: string; repId: string; prospectId: string | null; name: string | null; action: "complete_step" | "replied" | "meeting_booked" };

export function mergeFeed(items: FeedItem[], cap = FEED_CAP): { items: FeedItem[]; capped: boolean } {
  const sorted = [...items].sort((a, b) => b.at.localeCompare(a.at));
  return { items: sorted.slice(0, cap), capped: sorted.length > cap };
}
