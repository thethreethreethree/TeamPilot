/**
 * Sweep 2026-12-26: "Read the prospect" on the coach screen calls /api/coach/extension/dissect, which saves nothing. A
 * press whose answer was lost, or that the route says is already running (409 building), is held until the route's
 * maxDuration plus the margin has passed since the press, and the hold outlives the screen.
 *
 *   npm test
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { CLAIM_STALE_MARGIN_MS, LOST_MARGIN_MS } from '@/lib/busy-run';
import {
  DISSECT_FREED_LINE,
  EXTENSION_DISSECT_MAX_S,
  dissectAnswerLost,
  dissectHeld,
  dissectHoldAfterFailure,
  holdDissectLost,
  STOPPED_LINE,
} from '@/lib/coach-dissect-hold';

const T0 = 1_800_000_000_000;
const WINDOW = EXTENSION_DISSECT_MAX_S * 1000 + LOST_MARGIN_MS;

test('the window is the route\'s maxDuration (read from the route) plus the margin: 75 s', () => {
  const route = readFileSync(join(process.cwd(), '../../src/app/api/coach/extension/dissect/route.ts'), 'utf8');
  assert.match(route, new RegExp(`export const maxDuration = ${EXTENSION_DISSECT_MAX_S};`));
  assert.equal(WINDOW, 75_000);
});

test('no answer at all is lost and held, until the window from the press has passed', () => {
  const h = dissectHoldAfterFailure('u:a', new TypeError('Network request failed'), T0);
  assert.ok(h);
  assert.equal(h.until, T0 + WINDOW);
  assert.match(h.line, /did not answer, so it may still be working/);
  assert.doesNotMatch(h.line, /failed|couldn't reach/i);
  assert.equal(dissectHeld('u:a', T0 + WINDOW - 1), h);
  assert.equal(dissectHeld('u:a', T0 + WINDOW), null);
  // Gone once passed, not only reported free.
  assert.equal(dissectHeld('u:a', T0), null);
});

test('the route\'s 409 busy answer holds, in its own sentence', () => {
  const h = dissectHoldAfterFailure('u:b', { status: 409, building: true, message: 'This is still being worked on. Check again in a minute.' }, T0);
  assert.ok(h);
  assert.match(h.line, /^This is still being worked on\. Check again in a minute\. The prospect read is not asked for again/);
  assert.equal(dissectHeld('u:b', T0 + 1), h);
});

// Review round 47: a 504 or 408 is the platform stopping the read before it let go of its claim; the hold lasts until
// that claim goes stale, past the plain window, and says the read stopped.
test('a 504 or 408 is held until the server claim goes stale, saying the read stopped', () => {
  for (const status of [504, 408]) {
    const key = `stop-${status}`;
    const h = dissectHoldAfterFailure(key, { status, message: `HTTP ${status}` }, T0);
    assert.equal(h?.line, STOPPED_LINE);
    const until = T0 + EXTENSION_DISSECT_MAX_S * 1000 + CLAIM_STALE_MARGIN_MS + LOST_MARGIN_MS;
    assert.equal(h?.until, until);
    assert.equal(dissectHeld(key, T0 + WINDOW + 1)?.line, STOPPED_LINE);
    assert.equal(dissectHeld(key, until), null);
  }
  // A plain 502 with no sentence keeps the plain window.
  assert.equal(dissectHoldAfterFailure('lost-502', { status: 502, message: 'HTTP 502' }, T0)?.until, T0 + WINDOW);
});

test('a 5xx or 408 with no sentence is lost; one with a sentence is the route refusing', () => {
  assert.equal(dissectAnswerLost({ status: 504, message: 'HTTP 504' }), true);
  assert.equal(dissectAnswerLost({ status: 502, message: '' }), true);
  assert.equal(dissectAnswerLost({ status: 500, message: '<!DOCTYPE html><html>' }), true);
  assert.equal(dissectAnswerLost({ status: 504, message: 'An error occurred with your deployment\n\nFUNCTION_INVOCATION_TIMEOUT' }), true);
  assert.equal(dissectAnswerLost({ status: 408, message: 'HTTP 408' }), true);
  assert.equal(dissectAnswerLost({ status: 502, message: "Dissect couldn't reach the AI. Try again in a moment." }), false);
  assert.equal(dissectAnswerLost({ status: 429, message: 'HTTP 429' }), false);
  assert.equal(dissectAnswerLost({ status: 402, message: 'Your plan does not include it.' }), false);
  assert.equal(dissectAnswerLost({ status: 401, message: 'Not signed in.' }), false);
  assert.equal(dissectHoldAfterFailure('u:c', { status: 502, message: "Dissect couldn't reach the AI. Try again in a moment." }, T0), null);
  assert.equal(dissectHeld('u:c', T0), null);
});

test('a 2xx cut off on the way is held as lost; another slot or person is not held', () => {
  const h = holdDissectLost('u:d', T0);
  assert.equal(h.until, T0 + WINDOW);
  assert.equal(dissectHeld('u:other', T0), null);
  assert.equal(dissectHeld('v:d', T0), null);
});

test('the freed line says it did not come back and can be asked for again', () => {
  assert.equal(DISSECT_FREED_LINE, 'The prospect read did not come back. You can ask for it again.');
});

/*
  The screen. React Native cannot be rendered under node:test, so this reads the source: the press checks the hold
  first, takes the press time before the call, holds on a lost or busy answer and on an unreadable 2xx, disables the
  button while held, starts from the module's hold (so coming back to the screen is still held), frees on a timer with
  the freed line, and never clears the rep's conversation on any of those paths.
*/
const SCREEN = readFileSync(join(process.cwd(), 'src/app/(app)/coach.tsx'), 'utf8');
const ASK = SCREEN.slice(SCREEN.indexOf('const askDissect = useCallback'), SCREEN.indexOf('// Persist once the answer settles.'));

test('the screen holds the press: checked first, the press time taken before the call', () => {
  assert.match(ASK, /if \(dissectHeld\(holdKey\)\) \{\s*setHoldTick\(\(n\) => n \+ 1\);\s*return;/);
  assert.ok(ASK.indexOf('const pressedAt = Date.now();') < ASK.indexOf("coachPost<unknown>('/api/coach/extension/dissect'"));
});

test('a lost or busy answer, and an unreadable 2xx, hold rather than show an error', () => {
  // The hold is taken before the left-the-screen check, so a rep who walked away and came back still finds it held.
  assert.match(ASK, /const held = dissectHoldAfterFailure\(holdKey, e, pressedAt\);\s*if \(!alive\.current\) return;\s*if \(held\) \{\s*setHoldTick\(\(n\) => n \+ 1\);\s*setPhase\('idle'\);\s*return;/);
  assert.match(ASK, /if \(view\.kind !== 'read' && view\.kind !== 'no-signal'\) \{\s*holdDissectLost\(holdKey, pressedAt\);\s*if \(!alive\.current\) return;\s*setHoldTick\(\(n\) => n \+ 1\);\s*setPhase\('idle'\);\s*return;/);
  assert.doesNotMatch(ASK, /setConversation/);
});

test('the button is disabled while held, the hold outlives the screen, and a timer frees it with the line', () => {
  assert.match(SCREEN, /const dissectHold: DissectHold \| null = dissectHeld\(holdKey\);/);
  assert.match(SCREEN, /onPress=\{askDissect\}\s*disabled=\{!canAsk \|\| !!dissectHold\}/);
  assert.match(SCREEN, /setTimeout\(\(\) => \{\s*setHoldTick\(\(n\) => n \+ 1\);\s*setHoldFreed\(true\);\s*\}, Math\.max\(0, dissectHold\.until - Date\.now\(\)\)\)/);
  assert.match(SCREEN, /\{dissectHold \? dissectHold\.line : DISSECT_FREED_LINE\}/);
});
