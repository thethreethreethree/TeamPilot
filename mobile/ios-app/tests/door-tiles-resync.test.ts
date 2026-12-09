import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// 2026-12-10: the Door Log tile adds the doors still on the phone to the server's total. The two were read at
// different moments, so a door sent in the background (or undone on the server) was counted twice, and a pitch
// recorded from this screen did not move the tiles until a later tap.
const doors = readFileSync(new URL('../src/app/(app)/doors.tsx', import.meta.url), 'utf8');
const sender = readFileSync(new URL('../src/lib/doors/use-knock-sender.ts', import.meta.url), 'utf8');

test('the local list and the server total are read and set together', () => {
  const body = doors.slice(doors.indexOf('const resync = useCallback(async () => {'));
  const r = body.slice(0, body.indexOf('}, [userId, today]);'));
  assert.match(r, /Promise\.all\(\[listKnocks\(userId\)/);
  assert.match(r, /fetchDayTotals\(today\)/);
  assert.ok(r.indexOf('setQueue(q)') > 0 && r.indexOf('setTotals(t)') > 0);
});

test('resync runs on focus, after a background send, and after an undo', () => {
  assert.match(doors, /useFocusEffect\(\s*useCallback\(\(\) => \{\s*void resync\(\);/);
  assert.match(doors, /useKnockSender\(userId, onSent\)/);
  const undo = doors.slice(doors.indexOf('const undoLast = useCallback('));
  assert.match(undo.slice(0, undo.indexOf('}, [undoable')), /void resync\(\);/);
  assert.match(sender, /if \(!r\.skipped\) settledRef\.current\?\.\(\);/);
});
