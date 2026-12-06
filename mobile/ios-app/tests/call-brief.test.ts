/**
 * The call brief on the phone. Pinned: the route asked, the server's answer decides whether there is a card, a remote
 * call with no brief says so, a malformed reply is a failure, and the phone never generates a brief.
 *
 *   npm test
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { briefPath, briefState } from '@/lib/call-brief';

test('asks the website’s brief route for the call', () => {
  assert.equal(briefPath('s 1'), '/api/coach/remote/s%201/brief');
});

test('the server decides: not a remote call or no table means no card; no brief is said; a brief is shown', () => {
  assert.deepEqual(briefState({ available: true, remote: false, brief: null }), { kind: 'none' });
  assert.deepEqual(briefState({ available: false, reason: 'x' }), { kind: 'none' });
  assert.deepEqual(briefState({ available: true, remote: true, brief: null }), { kind: 'missing' });
  assert.deepEqual(
    briefState({
      available: true,
      remote: true,
      brief: {
        keyPoints: [{ text: ' Budget approved ', seq: 3 }, { text: ' ' }],
        nextSteps: [{ text: 'Send quote' }],
        nextMeeting: { agenda: [{ text: 'Pricing' }], bringUp: [] },
      },
    }),
    {
      kind: 'ready',
      brief: {
        keyPoints: [{ text: 'Budget approved' }],
        nextSteps: [{ text: 'Send quote' }],
        agenda: [{ text: 'Pricing' }],
        bringUp: [],
      },
    },
  );
});

test('a reply that isn’t the promised shape is a failure, never "no brief"', () => {
  assert.equal(briefState({ error: 'x' }), null);
  assert.equal(briefState(null), null);
  assert.equal(briefState({ available: true, remote: true, brief: 'x' }), null);
});

test('the call screen shows it, only reads it, and lets the server decide which calls have one', () => {
  const screen = readFileSync(new URL('../src/app/(app)/[id].tsx', import.meta.url), 'utf8');
  const card = readFileSync(new URL('../src/components/call-brief-card.tsx', import.meta.url), 'utf8');
  assert.match(screen, /built\.push\(\{ kind: 'brief', sessionId: session\.id \}\)/);
  assert.doesNotMatch(card, /coachPost/);
  assert.match(card, /if \(s === null\) throw/);
});
