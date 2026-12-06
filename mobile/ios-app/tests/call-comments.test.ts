/**
 * Comments on a call, on the phone. Pinned: the route asked, the route's answer shown as it is (never re-decided),
 * a malformed reply treated as a failure, each comment once in recording order, and the call screen showing them.
 *
 *   npm test
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { atLabel, commentsPath, mergeComments, parseComments } from '@/lib/call-comments';

test('asks the website’s pitch-recordings route for one score', () => {
  assert.equal(commentsPath('p 1'), '/api/coach/sales-session/pitch-recordings?pitchId=p%201');
});

test('the route’s comments as they are; a reply without the list is a failure, not "no comments"', () => {
  assert.deepEqual(
    parseComments({ comments: [{ id: 'c1', timestampS: 42.6, body: ' Ask for the close here ', edited: true }] }),
    [{ id: 'c1', timestampS: 42.6, body: 'Ask for the close here', edited: true }],
  );
  assert.deepEqual(parseComments({ comments: [{ id: 'c2', timestampS: null, body: '  ' }, { body: 'no id' }] }), []);
  assert.equal(parseComments({ error: 'x' }), null);
  assert.equal(parseComments(null), null);
});

test('each comment once, in recording order, untimed ones last', () => {
  const a = { id: 'a', timestampS: 90, body: 'A', edited: false };
  const b = { id: 'b', timestampS: null, body: 'B', edited: false };
  const c = { id: 'c', timestampS: 5, body: 'C', edited: false };
  assert.deepEqual(
    mergeComments([
      [a, b],
      [c, a],
    ]).map((x) => x.id),
    ['c', 'a', 'b'],
  );
  assert.equal(atLabel(65.9), '1:05');
  assert.equal(atLabel(null), null);
});

test('the call screen shows the comments under the recording, and a failed read offers a retry', () => {
  const screen = readFileSync(new URL('../src/app/(app)/[id].tsx', import.meta.url), 'utf8');
  const card = readFileSync(new URL('../src/components/call-comments.tsx', import.meta.url), 'utf8');
  assert.match(screen, /built\.push\(\{ kind: 'comments', sessionId: session\.id \}\)/);
  assert.match(screen, /<CallComments sessionId=\{row\.sessionId\} \/>/);
  assert.match(card, /if \(parsed === null\) throw/);
  assert.match(card, /\.eq\('session_id', sessionId\)/);
  assert.match(card, /Try again/);
});
