/**
 * Review round 43: a 409 with building:true means a paid run for the call is already going. The app offers a read,
 * never the paid press again, and shows the route's own sentence.
 *
 *   npm test
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  AFTER_PITCH_MAX_S,
  BUSY_RUN_LINE,
  DISSECT_MAX_S,
  LOST_MARGIN_MS,
  SESSION_RUN_HOLDER_MAX_S,
  busyCheck,
  busyHoldUntil,
  busyRunMessage,
} from '@/lib/busy-run';

test('a 409 with building:true is busy, in the route\'s own sentence', () => {
  assert.equal(busyRunMessage({ status: 409, building: true, message: 'This is still being worked on. Check again in a minute.' }), 'This is still being worked on. Check again in a minute.');
});

test('a busy answer with no sentence of its own gets the plain line', () => {
  assert.equal(busyRunMessage({ status: 409, building: true, message: 'HTTP 409' }), BUSY_RUN_LINE);
  assert.equal(busyRunMessage({ status: 409, building: true }), BUSY_RUN_LINE);
});

test('anything else is not busy: another 409, a 503, no error at all', () => {
  assert.equal(busyRunMessage({ status: 409, building: false, message: 'canonical' }), null);
  assert.equal(busyRunMessage({ status: 409, message: 'x' }), null);
  assert.equal(busyRunMessage({ status: 503, building: true, message: 'x' }), null);
  assert.equal(busyRunMessage(null), null);
  assert.equal(busyRunMessage(new Error('network')), null);
});

/*
  The two cards that can start a paid run. React Native cannot be rendered under node:test, so this reads the source
  (as arena-reachable does): the busy branch must exist, and its Check again must read, never run the paid press.
*/
const read = (rel: string) => readFileSync(join(process.cwd(), rel), 'utf8');
const busyBlock = (src: string) => {
  const at = src.indexOf("if (phase === 'busy')");
  assert.ok(at >= 0, 'the card has no busy branch');
  return src.slice(at, src.indexOf("if (phase === 'error')", at));
};

test('the debrief card holds a busy answer behind a Check again that only reads', () => {
  const lib = read('src/lib/after-pitch.ts');
  assert.match(lib, /busyRunMessage\(e\)[\s\S]{0,80}reason: 'busy'/);
  const card = read('src/components/after-pitch-card.tsx');
  assert.match(card, /result\.reason === 'busy'[\s\S]{0,400}setPhase\('busy'\)/);
  const block = busyBlock(card);
  // open() with no argument: a busy read is a first read, not a second failure (sweep 2026-12-25).
  assert.match(block, /onPress=\{\(\) => void open\(\)\}/);
  assert.match(block, /Check again/);
  assert.doesNotMatch(block, /make/);
});

test('the read card holds a busy answer behind a Check again that only reads', () => {
  const card = read('src/components/session-read-card.tsx');
  assert.match(card, /busyRunMessage\(e\)[\s\S]{0,300}setPhase\('busy'\)/);
  const block = busyBlock(card);
  assert.match(block, /load\(\)/);
  assert.match(block, /Check again/);
  assert.doesNotMatch(block, /make/);
});

test('both coach-api throw sites carry the route\'s building flag onto the error', () => {
  const api = read('src/lib/coach-api.ts');
  assert.equal(api.match(/\(data as any\)\?\.building === true,/g)?.length, 2);
  assert.match(api, /this\.building = building;/);
});

/*
  Sweep 2026-12-25: the failure line on both cards was a dead end with no button. A failed paid build or read may have
  been saved, so the line offers Check again, which only READS; a second failure says " It still did not load.".
*/
const errorBlock = (src: string) => {
  const at = src.indexOf("if (phase === 'error')");
  assert.ok(at >= 0, 'the card has no error branch');
  const end = src.indexOf('\n  }\n', at);
  return src.slice(at, end);
};

test('the debrief card\'s failure line offers a Check again that only reads, and says a second failure', () => {
  const card = read('src/components/after-pitch-card.tsx');
  const block = errorBlock(card);
  assert.match(block, /onPress=\{\(\) => void open\(true\)\}/);
  assert.match(block, /Check again/);
  assert.match(block, /againFailed \? ' It still did not load\.' : ''/);
  assert.doesNotMatch(block, /make/);
  // The second-failure flag is set only by a failed read that was itself a Check again, and cleared by one that worked.
  assert.match(card, /setAgainFailed\(!result\.ok && again\)/);
  // No other press passes the event in as `again`.
  assert.doesNotMatch(card, /onPress=\{open\}/);
});

test('the read card\'s failure line offers a Check again that only reads, and says a second failure', () => {
  const card = read('src/components/session-read-card.tsx');
  const block = errorBlock(card);
  assert.match(block, /void load\(true\)/);
  assert.match(block, /Check again/);
  assert.match(block, /againFailed \? ' It still did not load\.' : ''/);
  assert.doesNotMatch(block, /make/);
  assert.match(card, /setAgainFailed\(false\);\s*if \(busyCheck\(/);
  assert.match(card, /holdUntilRef\.current = null;\s*setPhase\('ready'\)/);
  assert.match(card, /\} catch \(e\) \{\s*setAgainFailed\(again\);/);
  assert.doesNotMatch(card, /onPress=\{load\}/);
});

/*
  Review round 45: Check again on the busy line read straight away and, finding nothing yet, put the paid button back
  while the run already going was still on its way; the press got 409 again, in a loop. The card now holds the busy line
  until the pressed route's maxDuration plus the web's margin has passed since the press, as the web does.
*/
test('a busy hold ends at the route\'s maxDuration plus the margin, counted from the press', () => {
  assert.equal(LOST_MARGIN_MS, 15_000);
  assert.equal(busyHoldUntil(1_000, 60), 1_000 + 60_000 + 15_000);
  assert.equal(busyHoldUntil(0, 300), 315_000);
});

test('a read during the hold: the result is shown, nothing yet stays held, and after the hold the card is free', () => {
  const until = busyHoldUntil(0, 60);
  assert.equal(busyCheck(true, until, 1), 'landed');
  assert.equal(busyCheck(true, null, 1), 'landed');
  assert.equal(busyCheck(false, until, 1), 'held');
  assert.equal(busyCheck(false, until, until - 1), 'held');
  assert.equal(busyCheck(false, until, until), 'free');
  assert.equal(busyCheck(false, until, until + 60_000), 'free');
  // No busy answer holding anything: a read showing nothing is the card as usual.
  assert.equal(busyCheck(false, null, 1), 'free');
});

test('the windows are the routes\' own maxDuration and the web\'s margin', () => {
  const root = join(process.cwd(), '..', '..');
  const maxOf = (rel: string) => Number(readFileSync(join(root, rel), 'utf8').match(/export const maxDuration = (\d+);/)?.[1]);
  assert.equal(DISSECT_MAX_S, maxOf('src/app/api/coach/sales-session/dissect/route.ts'));
  assert.equal(AFTER_PITCH_MAX_S, maxOf('src/app/api/coach/sales-session/[id]/after-pitch/route.ts'));
  const web = readFileSync(join(root, 'src/lib/http/lostAnswer.ts'), 'utf8');
  const holder = readFileSync(join(root, 'src/lib/coach/v5/sessionRunWindow.ts'), 'utf8');
  assert.equal(SESSION_RUN_HOLDER_MAX_S, Number(holder.match(/export const SESSION_RUN_HOLDER_MAX_S = (\d+);/)?.[1]));
  assert.equal(LOST_MARGIN_MS, Number(web.match(/export const LOST_MARGIN_MS = ([\d_]+);/)?.[1].replace(/_/g, '')));
});

const holdShape = (card: string, maxName: string) => {
  // The press time is taken before the paid request, and the busy branch (taken on any busy answer) starts the hold
  // from it with the pressed route's window.
  assert.match(card, /const make = useCallback\(async \(\) => \{\s*const pressedAt = Date\.now\(\);/);
  assert.match(card, new RegExp(`holdUntilRef\\.current = busyHoldUntil\\(pressedAt, ${maxName}\\);`));
  // A read that worked and shows nothing yet, inside the hold, goes back to the busy line, never to the paid button.
  assert.match(card, /=== 'held'\) \{\s*setMessage\(busyLineRef\.current\);\s*setNothingYet\(true\);\s*setPhase\('busy'\);\s*return;/);
  assert.match(card, /\{nothingYet \? ' Nothing new yet\.' : ''\}/);
};

test('the read card holds its paid button for the server run holder\'s window after a busy answer', () => {
  const card = read('src/components/session-read-card.tsx');
  // A busy answer may come from the server's own post-call run, which can go on for 300 s, not the press's 60 s.
  holdShape(card, 'SESSION_RUN_HOLDER_MAX_S');
  assert.doesNotMatch(card, /busyHoldUntil\(pressedAt, DISSECT_MAX_S\)/);
  assert.match(card, /busyCheck\(!!got\?\.hasSignal, holdUntilRef\.current\)/);
  // Every busy answer takes the busy branch: nothing gates it but the answer itself.
  assert.match(card, /const busy = busyRunMessage\(e\);\s*if \(busy\) \{\s*holdUntilRef\.current = busyHoldUntil/);
});

test('the debrief card holds its rebuild button for the after-pitch route\'s window after a busy answer', () => {
  const card = read('src/components/after-pitch-card.tsx');
  holdShape(card, 'AFTER_PITCH_MAX_S');
  assert.match(card, /busyCheck\(hasContent\(result\.summary\), holdUntilRef\.current\)/);
  assert.match(card, /if \(result\.reason === 'busy'\) \{[\s\S]{0,200}holdUntilRef\.current = busyHoldUntil/);
});
