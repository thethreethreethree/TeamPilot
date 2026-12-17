/**
 * What the §3.4 control window does NOT switch off, said where the window is shown (Settings, Company Brain). Before
 * this (review 2026-12-17) both pages said only "AI guidance is suppressed", while call coaching runs from day one
 * (controlExempt in src/lib/claude.ts, founder 2026-06-30) — an admin could read it as coaching being off.
 * Mirrors the exempt/gated split in claude.ts: exempt = live cues, call reads and briefs, trackers, Ask the coach;
 * gated = chat guidance and AI that drafts what a person will send.
 */
export const CONTROL_WINDOW_SCOPE =
  "Call coaching keeps working during this window: live cues, call and deal briefs, trackers and Ask the coach. What waits is AI guidance in chats and AI that drafts messages for your team.";
