import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Team feedback 2026-12-09: reps tapped "Record this pitch", believed they were recording, and never saw the second
// "Start recording" button — so pitches went unrecorded. One tap must start the recording.
const doors = readFileSync(new URL('../src/app/(app)/doors.tsx', import.meta.url), 'utf8');
const record = readFileSync(new URL('../src/app/(app)/record.tsx', import.meta.url), 'utf8');

test('"Record this pitch" asks the recorder to start on arrival', () => {
  assert.match(doors, /params: \{ pitch: '1', start: '1' \}/);
});

test('the recorder starts once, through the same start() as its own button', () => {
  const effect = record.slice(record.indexOf("if (startParam !== '1' || autoStarted.current) return;"));
  assert.ok(effect.length > 0, 'the one-tap effect exists');
  const body = effect.slice(0, effect.indexOf('}, [startParam'));
  // never while already recording, waiting for an outcome, or saving
  assert.match(body, /state\.isRecording \|\| pendingPitch \|\| saving/);
  // fires once: the guard is set and the parameter cleared before starting
  assert.ok(body.indexOf('autoStarted.current = true') < body.indexOf('void start()'));
  assert.ok(body.indexOf('router.setParams({ start: undefined })') < body.indexOf('void start()'));
});

// Leaving mid-recording must be asked through usePreventRemove: a 'beforeRemove' listener could not hold the native
// stack, so iOS removed the screen first and "Keep recording" left the rep on a screen that was gone (2026-12-09).
test('leaving while recording is guarded with usePreventRemove, not a beforeRemove listener', () => {
  assert.match(record, /usePreventRemove\(state\.isRecording,/);
  assert.doesNotMatch(record, /addListener\('beforeRemove'/);
});
