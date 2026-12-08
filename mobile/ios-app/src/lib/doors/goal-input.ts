/**
 * The rule for the goal a rep types on the home screen (0455, 2026-12-08). It imports nothing native, so it is
 * tested directly.
 *
 * WHY A WHOLE NUMBER FROM 1 TO 100. The server takes exactly that (the table's check and the route's own check), so
 * the phone refuses the same things the server would, and says why before anything is sent. A goal of 0 is not a
 * goal, and a decimal can't be sold.
 */
export const GOAL_MIN = 1;
export const GOAL_MAX = 100;

export type GoalInput = { ok: true; goal: number } | { ok: false; message: string };

export function readGoalInput(text: string): GoalInput {
  const t = text.trim();
  if (t === '') return { ok: false, message: 'Type how many sales you want today.' };
  if (!/^\d+$/.test(t)) return { ok: false, message: 'Use a whole number, like 3.' };
  const goal = Number(t);
  if (goal < GOAL_MIN || goal > GOAL_MAX) {
    return { ok: false, message: `Pick a number from ${GOAL_MIN} to ${GOAL_MAX}.` };
  }
  return { ok: true, goal };
}

/** The tap hint under the card. One line, so the rep knows the card is a control. */
export const SET_GOAL_HINT = "Tap to set today's goal";
