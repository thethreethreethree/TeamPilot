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
  assert.match(record, /usePreventRemove\(holding \|\| pendingPitch !== null,/);
  assert.match(record, /const holding = state\.isRecording \|\| unsaved;/);
  assert.doesNotMatch(record, /addListener\('beforeRemove'/);
});

test('a pitch recorder is titled as a pitch, not a call', () => {
  assert.match(record, /if \(isPitch\) navigation\.setOptions\(\{ title: 'Record this pitch' \}\)/);
  assert.match(record, /isPitch \? 'Start recording this pitch' : 'Start recording this call'/);
});

// Preparing the microphone took 15 s in the simulator (2026-12-09) while the screen said "Ready to record".
test('starting is shown and runs once', () => {
  const start = record.slice(record.indexOf('const start = useCallback(async () => {'));
  const body = start.slice(0, start.indexOf('}, [startInner]);'));
  assert.ok(body.indexOf('if (startingRef.current) return;') < body.indexOf('await startInner()'), 'a second start is ignored');
  assert.match(body, /finally \{\s*startingRef\.current = false;\s*setStarting\(false\);/);
  assert.match(record, /starting \? 'Starting the microphone…' : 'Ready to record'/);
  assert.match(record, /disabled=\{saving \|\| starting\}/);
});
