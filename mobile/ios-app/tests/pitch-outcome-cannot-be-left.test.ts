import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// 2026-12-09: a stopped pitch is queued only when the rep picks an outcome. The leave guard covered recording only,
// so Back on "How did it go?" — or a pitch's "Stop and save", which stopped and then left — dropped the pitch.
const record = readFileSync(new URL('../src/app/(app)/record.tsx', import.meta.url), 'utf8');

test('leaving is held while a pitch waits for its outcome', () => {
  assert.match(record, /usePreventRemove\(holding \|\| pendingPitch !== null,/);
  const guard = record.slice(record.indexOf('usePreventRemove(holding ||'));
  const notRecording = guard.slice(guard.indexOf('if (!holding) {'), guard.indexOf("'Still recording'"));
  assert.ok(notRecording.includes('return;'), 'the outcome case asks and stays');
  assert.ok(!notRecording.includes('navigation.dispatch'), 'and never leaves');
});

test("a pitch's Stop and save stays for the outcome", () => {
  const at = record.indexOf("text: 'Stop and save'");
  const option = record.slice(at, record.indexOf("text: 'Keep recording'", at));
  assert.match(option, /if \(!isPitch\) navigation\.dispatch\(data\.action\);/);
});

// Founder picker 2026-12-10 "Recover it as a call": the in-flight marker outlives the outcome screen, so a pitch
// killed there is recovered at the next launch; it is cleared only after the pitch is persisted.
test('a stopped pitch keeps its recovery marker until it is saved', () => {
  const stopPitch = record.slice(record.indexOf('setPendingPitch({ uri, durationMs });'));
  assert.ok(!stopPitch.slice(0, stopPitch.indexOf('return;')).includes('clearRecordingStarted'), 'not cleared at stop');
  const save = record.slice(record.indexOf('const savePitch = useCallback('));
  const persisted = save.indexOf('await persistRecording(');
  const cleared = save.indexOf('await clearRecordingStarted()');
  assert.ok(persisted > 0 && cleared > persisted, 'cleared after the persist');
  assert.ok(cleared < save.indexOf('setPendingPitch(null)'), 'and before the screen lets go of it');
});

test('a pitch marks its recovery marker, and recovery tells the rep it was a pitch', () => {
  const layout = readFileSync(new URL('../src/app/(app)/_layout.tsx', import.meta.url), 'utf8');
  const inflight = readFileSync(new URL('../src/lib/audio/in-flight.ts', import.meta.url), 'utf8');
  assert.match(record, /label: null,\s*pitch: isPitch,/);
  assert.match(inflight, /pitch: marker\.pitch === true/);
  assert.match(layout, /result\.kind === 'recovered' && result\.pitch/);
  assert.match(layout, /does not count as a door/);
});
