/**
 * Pulse — the CRM-change part of Gong's Business pulse feed. Pinned: the route and window asked for, the website's
 * words for each change, newest first, and a headline that never invents a count.
 *
 *   npm test
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { changeLine, newestFirst, pulseHeadline, pulsePath, pulseWindow, type PulseChange } from '@/lib/pulse';

const zero = { new: 0, newValue: 0, won: 0, wonValue: 0, lost: 0, lostValue: 0, moved: 0, slipped: 0 };

test('the window is the last seven days, asked of the caller’s tree', () => {
  const w = pulseWindow(new Date('2026-12-07T12:00:00Z'));
  assert.deepEqual(w, { from: '2026-11-30T12:00:00.000Z', to: '2026-12-07T12:00:00.000Z' });
  const p = pulsePath(w);
  assert.match(p, /^\/api\/coach\/remote\/prospects\/changes\?repId=team&from=/);
  assert.match(p, /from=2026-11-30T12%3A00%3A00.000Z&to=2026-12-07T12%3A00%3A00.000Z$/);
});

test('each change is worded as the website words it', () => {
  const at = '2026-12-06T10:00:00Z';
  const line = (c: PulseChange) => changeLine(c);
  assert.deepEqual(line({ kind: 'stage', prospectId: 'p', at, from: 'Discovery', to: 'Proposal', name: 'Acme' }), {
    deal: 'Acme', what: 'Moved', detail: 'Discovery → Proposal',
  });
  assert.deepEqual(line({ kind: 'won', prospectId: 'p', at, amount: 12500, name: 'Acme' }), { deal: 'Acme', what: 'Won', detail: '$12,500' });
  assert.deepEqual(line({ kind: 'amount', prospectId: 'p', at, from: null, to: 9000, name: 'Acme' }), {
    deal: 'Acme', what: 'Amount', detail: 'none → $9,000',
  });
  assert.equal(line({ kind: 'close_slipped', prospectId: 'p', at, from: '2026-12-12', to: '2027-01-09', name: 'Acme' }).what, 'Close date pushed out');
  assert.equal(line({ kind: 'new', prospectId: 'p', at, amount: null, name: null }).deal, 'A deal');
  assert.equal(line({ kind: 'new', prospectId: 'p', at, amount: null, name: '  ' }).detail, '');
});

test('newest first, without reordering the route’s own array', () => {
  const a = { kind: 'new' as const, prospectId: 'a', at: '2026-12-01T00:00:00Z', amount: null, name: 'A' };
  const b = { kind: 'new' as const, prospectId: 'b', at: '2026-12-05T00:00:00Z', amount: null, name: 'B' };
  const input = [a, b];
  assert.deepEqual(newestFirst(input).map((c) => c.prospectId), ['b', 'a']);
  assert.deepEqual(input.map((c) => c.prospectId), ['a', 'b']);
});

test('the headline names only what happened, and says so when nothing did', () => {
  assert.equal(pulseHeadline(zero), 'No deal changes in the last 7 days.');
  assert.equal(
    pulseHeadline({ ...zero, won: 2, wonValue: 30000, moved: 3, slipped: 1 }),
    '2 won ($30,000) · 3 moved stage · 1 close date pushed out in the last 7 days.',
  );
});

test('the screen reads the route through the app’s signed-in GET and is reachable from Home', () => {
  const screen = readFileSync(new URL('../src/app/(app)/pulse.tsx', import.meta.url), 'utf8');
  const home = readFileSync(new URL('../src/app/(app)/(tabs)/index.tsx', import.meta.url), 'utf8');
  assert.match(screen, /coachGet<PulseData>\(pulsePath\(/);
  // A reply without the list is a failure, never "no changes" (the website's rule too).
  assert.match(screen, /Array\.isArray\(d\?\.changes\)/);
  assert.match(home, /router\.push\('\/\(app\)\/pulse'\)/);
});
