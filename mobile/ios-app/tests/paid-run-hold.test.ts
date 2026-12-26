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
import { COACHING_MATERIAL_MAX_S, FROM_PITCH_MAX_S, answerLost, answerTimedOut, holdAfterFailure, lostRunHold, runHeld } from '@/lib/paid-run-hold';
import { pitchFailure } from '@/lib/roleplay-seed';

const T0 = 1_000_000;
const WINDOW = 60_000 + LOST_MARGIN_MS;

// Review round 48: read from the route files, so a raised route limit cannot silently shorten the phone's hold.
const routeMax = (rel: string) => {
  const m = /export const maxDuration = (\d+);/.exec(readFileSync(join(process.cwd(), '../../src/app/api', rel), 'utf8'));
  assert.ok(m, rel);
  return Number(m[1]);
};
test('the windows are the routes\' maxDuration', () => {
  assert.equal(COACHING_MATERIAL_MAX_S, routeMax('coach/sales-session/coaching-material/route.ts'));
  assert.equal(FROM_PITCH_MAX_S, routeMax('coach/sales-session/practice-scenario/from-pitch/route.ts'));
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
  assert.match(src, /\} catch \(e\) \{\s*const hold = holdAfterFailure\(key, e, pressedAt, COACHING_MATERIAL_MAX_S, 'The guide', online\);\s*if \(hold\) \{\s*setHeldLine\(hold\.line\);/);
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

// Review round 48: coach-api puts a non-JSON body into the message, so a gateway's plain-text or HTML 5xx arrived as
// "the route's refusal": the screen showed the page text and the next press paid for the run again while it ran.
test('a gateway\'s plain-text or HTML 5xx is lost, not a refusal, and the run is held', () => {
  const pages = [
    { status: 502, message: 'An error occurred with your deployment\n\nFUNCTION_INVOCATION_FAILED' },
    { status: 503, message: '<!DOCTYPE html><html><body><h1>503 Service Unavailable</h1></body></html>' },
    { status: 500, message: 'Internal Server Error' },
  ];
  for (const [i, e] of pages.entries()) {
    assert.equal(answerLost(e), true, e.message);
    const hold = holdAfterFailure(`gw${i}`, e, 1_000, COACHING_MATERIAL_MAX_S, 'The guide');
    assert.ok(hold, e.message);
    assert.match(hold.line, /may still be being written/);
    assert.equal(hold.until, 1_000 + (COACHING_MATERIAL_MAX_S * 1000) + LOST_MARGIN_MS);
  }
  // A real sentence from the route is still its refusal.
  assert.equal(answerLost({ status: 500, message: 'The guide could not be saved.' }), false);
});

// Review round 48: the session read card's "Read this call" stores its read and the server's own post-call run holds the
// same claim, so a 504 is held until that longer claim goes stale; any other lost answer for the route's own time.
test('lostRunHold: a 504 or 408 waits out the holder claim, a lost answer the route time, a refusal or busy is not held', () => {
  const T = 1_000_000;
  for (const status of [504, 408]) {
    const h = lostRunHold({ status, message: 'HTTP ' + status }, T, 60, 300, 'Your read');
    assert.ok(h);
    assert.equal(h.until, T + (300 + 60 + 15) * 1000);
    assert.match(h.line, /^Your read stopped before it finished/);
  }
  const lost = lostRunHold(new TypeError('Network request failed'), T, 60, 300, 'Your read');
  assert.ok(lost);
  assert.equal(lost.until, T + (60 + 15) * 1000);
  assert.match(lost.line, /^Your read did not come back and may still be being written/);
  assert.ok(lostRunHold({ status: 502, message: '<html>Bad gateway</html>' }, T, 60, 300, 'Your read'));
  assert.equal(lostRunHold({ status: 500, message: 'The coach could not read this call.' }, T, 60, 300, 'Your read'), null);
  assert.equal(lostRunHold({ status: 401, message: 'Not authenticated.' }, T, 60, 300, 'Your read'), null);
  assert.equal(lostRunHold({ status: 409, message: 'This is still being worked on. Check again in a minute.', building: true }, T, 60, 300, 'Your read'), null);
});

test('the session read card holds a lost or stopped press behind its read-only Check again', () => {
  const card = readFileSync(join(process.cwd(), 'src/components/session-read-card.tsx'), 'utf8');
  const at = card.indexOf('lostRunHold(e, pressedAt, DISSECT_MAX_S, SESSION_RUN_HOLDER_MAX_S');
  assert.ok(at > 0);
  assert.ok(at < card.lastIndexOf("Nothing about this call has changed.`,\n      );\n      setPhase('error');"));
});

test('the after-pitch build holds a lost or stopped press for its own 300 s route, behind the card read-only Check again', () => {
  const lib = readFileSync(join(process.cwd(), 'src/lib/after-pitch.ts'), 'utf8');
  const gen = lib.slice(lib.indexOf('export async function generateAfterPitch'));
  assert.ok(gen.indexOf('lostRunHold(e, pressedAt, AFTER_PITCH_MAX_S, AFTER_PITCH_MAX_S') > 0);
  assert.ok(gen.indexOf('lostRunHold(') < gen.indexOf('return classify(e);'));
  const card = readFileSync(join(process.cwd(), 'src/components/after-pitch-card.tsx'), 'utf8');
  assert.match(card, /generateAfterPitch\(sessionId, pressedAt, online\)/);
  assert.match(card, /result\.reason === 'lost'\) \{\s+\/\/[^\n]*\n[^\n]*\n\s+holdUntilRef\.current = result\.until;/);
  const T = 1_000_000;
  assert.equal(lostRunHold({ status: 504, message: 'HTTP 504' }, T, 300, 300, 'Your debrief')?.until, T + (300 + 60 + 15) * 1000);
  assert.equal(lostRunHold(new TypeError('Network request failed'), T, 300, 300, 'Your debrief')?.until, T + (300 + 15) * 1000);
});

test('an offline press that failed with no answer was never sent: not held, so the screen says it is offline (cross-exam round 49)', () => {
  const T = 1_000_000;
  const none = new TypeError('Network request failed');
  assert.equal(lostRunHold(none, T, 60, 300, 'Your read', false), null);
  assert.equal(holdAfterFailure('k-offline', none, T, 60, 'The guide', false), null);
  assert.equal(runHeld('k-offline', T), null);
  // Online, or not yet known, it may have been sent: held as before.
  assert.ok(lostRunHold(none, T, 60, 300, 'Your read', true));
  assert.ok(lostRunHold(none, T, 60, 300, 'Your read', null));
  assert.ok(holdAfterFailure('k-online', none, T, 60, 'The guide', true));
  // A status means a server answered, so it was sent, whatever the phone says now.
  assert.ok(lostRunHold({ status: 504, message: 'HTTP 504' }, T, 60, 300, 'Your read', false));
  assert.ok(holdAfterFailure('k-504-off', { status: 504, message: 'HTTP 504' }, T, 60, 'The guide', false));
});

test('every caller passes the phone\'s online reading to its hold (cross-exam round 49)', () => {
  const read = (f: string) => readFileSync(join(process.cwd(), f), 'utf8');
  assert.ok(read('src/components/session-read-card.tsx').includes("lostRunHold(e, pressedAt, DISSECT_MAX_S, SESSION_RUN_HOLDER_MAX_S, 'Your read', online)"));
  assert.ok(read('src/lib/after-pitch.ts').includes("lostRunHold(e, pressedAt, AFTER_PITCH_MAX_S, AFTER_PITCH_MAX_S, 'Your debrief', online)"));
  assert.ok(read('src/components/after-pitch-card.tsx').includes('await generateAfterPitch(sessionId, pressedAt, online)'));
  assert.ok(read('src/app/(app)/(tabs)/roleplay.tsx').includes('"The practice rebuilt from this pitch", onlineRef.current)'));
});
