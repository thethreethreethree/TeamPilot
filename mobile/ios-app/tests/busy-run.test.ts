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

import { BUSY_RUN_LINE, busyRunMessage } from '@/lib/busy-run';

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
  assert.match(card, /result\.reason === 'busy'[\s\S]{0,200}setPhase\('busy'\)/);
  const block = busyBlock(card);
  assert.match(block, /onPress=\{open\}/);
  assert.match(block, /Check again/);
  assert.doesNotMatch(block, /make/);
});

test('the read card holds a busy answer behind a Check again that only reads', () => {
  const card = read('src/components/session-read-card.tsx');
  assert.match(card, /busyRunMessage\(e\)[\s\S]{0,80}setPhase\('busy'\)/);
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
