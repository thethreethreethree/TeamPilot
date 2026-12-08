/**
 * The goal a rep types on the home screen (0455, founder picker 2026-12-08 "Rep sets today only"). The phone refuses
 * what the server refuses — a whole number from 1 to 100 — and the card is the control that opens the editor.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { GOAL_MAX, GOAL_MIN, readGoalInput } from '@/lib/doors/goal-input';

test('a whole number from 1 to 100 is a goal', () => {
  assert.deepEqual(readGoalInput('3'), { ok: true, goal: 3 });
  assert.deepEqual(readGoalInput(' 1 '), { ok: true, goal: 1 });
  assert.deepEqual(readGoalInput('100'), { ok: true, goal: 100 });
});

test('the bounds are the server\'s bounds', () => {
  // The table's check (0455) and the route both take 1..100. A drift here is a goal the phone accepts and the server
  // refuses, which reads to the rep as a broken Save.
  assert.equal(GOAL_MIN, 1);
  assert.equal(GOAL_MAX, 100);
  const migration = readFileSync(
    join(process.cwd(), '../../supabase/migrations/0455_rep_day_goal_choices.sql'),
    'utf8',
  );
  assert.match(migration, /sales_goal between 1 and 100/);
});

test('nothing, zero, too many, decimals and words are refused with a reason', () => {
  for (const bad of ['', '   ', '0', '101', '2.5', '-1', 'three', '1e2']) {
    const r = readGoalInput(bad);
    assert.equal(r.ok, false, `accepted ${JSON.stringify(bad)}`);
    if (!r.ok) assert.ok(r.message.length > 0);
  }
});

test('the goal card opens the editor, saves through the API, and reloads the screen', () => {
  const code = readFileSync(join(process.cwd(), 'src/components/door-home-page.tsx'), 'utf8');
  assert.match(code, /onPress=\{startEditing\}/, 'the card is not tappable');
  assert.match(code, /setTodayGoal\(input\.goal, deviceTimeZone\(\)\)/, 'Save does not send the goal with the zone');
  assert.match(code, /onGoalSaved=\{load\}/, 'saving does not reload the day target');
  assert.match(code, /keyboardType="number-pad"/);
});
