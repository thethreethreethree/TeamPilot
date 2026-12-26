/**
 * Sweep 2026-12-26: a skill's guide (Training) and a practice rebuilt from a recorded pitch are paid runs that save
 * nothing. A busy answer or an answer that never came read as an ordinary failure, and reopening the guide or coming
 * back to the practice paid for the whole run again. The run is now held until the route's maxDuration plus the web's
 * margin has passed since the press, and the screen shows the route's sentence.
 *
 *   npm test
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { BUSY_RUN_LINE, CLAIM_STALE_MARGIN_MS, LOST_MARGIN_MS } from '@/lib/busy-run';
import { COACHING_MATERIAL_MAX_S, FROM_PITCH_MAX_S, answerLost, answerTimedOut, holdAfterFailure, runHeld } from '@/lib/paid-run-hold';
import { pitchFailure } from '@/lib/roleplay-seed';

const T0 = 1_000_000;
const WINDOW = 60_000 + LOST_MARGIN_MS;

test('the windows are the routes\' maxDuration', () => {
  assert.equal(COACHING_MATERIAL_MAX_S, 60);
  assert.equal(FROM_PITCH_MAX_S, 60);
});

test('a busy answer holds the run in the route\'s own sentence until maxDuration plus the margin, then frees it', () => {
  const hold = holdAfterFailure('k-busy', { status: 409, building: true, message: 'This is still being worked on. Check again in a minute.' }, T0, 60, 'The guide');
  assert.ok(hold);
  assert.ok(hold.line.startsWith('This is still being worked on. Check again in a minute. The guide is not asked for again'));
  assert.equal(hold.until, T0 + WINDOW);
  assert.equal(runHeld('k-busy', T0 + WINDOW - 1)?.line, hold.line);
  assert.equal(runHeld('k-busy', T0 + WINDOW), null);
  assert.equal(runHeld('k-busy', T0), null, 'a freed hold is cleared');
});

test('a busy answer with no sentence of its own uses the plain line', () => {
  const hold = holdAfterFailure('k-busy2', { status: 409, building: true, message: 'HTTP 409' }, T0, 60, 'The guide');
  assert.ok(hold?.line.startsWith(BUSY_RUN_LINE));
});

test('an answer that never came, or a gateway error with no sentence, holds it as lost', () => {
  for (const e of [new TypeError('Network request failed'), { status: 502, message: 'HTTP 502' }, { status: 503 }]) {
    const hold = holdAfterFailure('k-lost', e, T0, 60, 'The guide');
    assert.ok(hold, String(JSON.stringify(e)));
    assert.match(hold.line, /^The guide did not come back and may still be being written/);
  }
});

// Review round 47: a 504 or 408 is the platform stopping the run before it let go of its claim, which the server keeps
// until it goes stale; freed at once, the next press would only be told the run is busy.
test('a 504 or 408 holds the run until the server claim goes stale, saying it stopped', () => {
  for (const status of [504, 408]) {
    const key = `k-stop-${status}`;
    const hold = holdAfterFailure(key, { status, message: `HTTP ${status}` }, T0, 60, 'The guide');
    assert.ok(hold, String(status));
    assert.match(hold.line, /^The guide stopped before it finished, so it is not asked for again until the server has let go of that run/);
    const until = T0 + 60_000 + CLAIM_STALE_MARGIN_MS + LOST_MARGIN_MS;
    assert.equal(hold.until, until);
    assert.equal(runHeld(key, T0 + WINDOW + 1)?.line, hold.line, 'still held past the plain window');
    assert.equal(runHeld(key, until), null);
  }
  assert.equal(answerTimedOut({ status: 504 }), true);
  assert.equal(answerTimedOut({ status: 502 }), false);
  assert.equal(answerTimedOut(new TypeError('x')), false);
});

test('the claim margin is the web\'s', () => {
  const web = readFileSync(join(process.cwd(), '../../src/lib/http/lostAnswer.ts'), 'utf8');
  assert.equal(CLAIM_STALE_MARGIN_MS, Number(web.match(/export const CLAIM_STALE_MARGIN_MS = ([\d_]+);/)?.[1].replace(/_/g, '')));
});

test('a refusal with a sentence and an ordinary 4xx are not held, and a 504 or 408 is not "lost"', () => {
  assert.equal(answerLost({ status: 500, message: "Couldn't read the deal's calls." }), false);
  assert.equal(answerLost({ status: 504, message: 'HTTP 504' }), false);
  assert.equal(answerLost({ status: 408, message: 'HTTP 408' }), false);
  assert.equal(answerLost({ status: 404, message: 'HTTP 404' }), false);
  assert.equal(answerLost({ status: 409, message: 'canonical' }), false);
  assert.equal(holdAfterFailure('k-none', { status: 403, message: 'No company context.' }, T0, 60, 'The guide'), null);
  assert.equal(runHeld('k-none', T0), null);
});

test('a rebuild\'s failure is kept apart from the route\'s answer', () => {
  const err = new TypeError('x');
  assert.deepEqual(pitchFailure({ failed: err }), { failed: err });
  assert.equal(pitchFailure(null), null);
  assert.equal(pitchFailure({ scenario: null }), null);
});

/* React Native cannot be rendered under node:test, so the two screens are read as source. */
const read = (rel: string) => readFileSync(join(process.cwd(), rel), 'utf8');

test('Training: a held guide asks for nothing on reopening, and a failed press is held before it is called a failure', () => {
  const src = read('src/app/(app)/training.tsx');
  const held = src.indexOf('runHeld(key)');
  const post = src.indexOf("coachPost<unknown>('/api/coach/sales-session/coaching-material'");
  assert.ok(held > 0 && post > held, 'the hold is checked before the paid press');
  assert.match(src.slice(held, post), /if \(held\) \{\s*setHeldLine\(held\.line\);\s*return;\s*\}/);
  assert.match(src, /\} catch \(e\) \{\s*const hold = holdAfterFailure\(key, e, pressedAt, COACHING_MATERIAL_MAX_S, 'The guide'\);\s*if \(hold\) \{\s*setHeldLine\(hold\.line\);/);
  assert.match(src, /heldLine \? \(\s*<Text\s*accessibilityLiveRegion="polite"/);
});

test('Role play: a held rebuild asks for nothing on coming back, and a failed rebuild is held (even after leaving)', () => {
  const src = read('src/app/(app)/(tabs)/roleplay.tsx');
  const held = src.indexOf('const held = runHeld(key);');
  const post = src.indexOf('scenarioFromPitch(pitchId)');
  assert.ok(held > 0 && post > held, 'the hold is checked before the paid press');
  assert.match(src.slice(held, post), /if \(held\) \{[\s\S]{0,120}setSeed\(\{ kind: "plain", reason: `\$\{held\.line\} A general practice works now\.` \}\);[\s\S]{0,80}return \(\) => \{/);
  const after = src.slice(post, src.indexOf('}, [pitchId, seed, started]);'));
  const hold = after.indexOf('holdAfterFailure(key, failed.failed, pressedAt, FROM_PITCH_MAX_S');
  assert.ok(hold > 0 && hold < after.indexOf('if (!live) return;'), 'the hold is kept before the unmount check');
  const lib = read('src/lib/roleplay.ts');
  assert.match(lib, /\} catch \(e\) \{[\s\S]{0,160}return \{ failed: e \};/);
});
