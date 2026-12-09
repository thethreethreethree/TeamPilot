import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// 2026-12-10: after a phone call took the microphone (or Stop failed part-way) the recorder was stopped with audio
// unsaved, and the screen offered "Start recording" — which began a new recording, overwrote the recovery marker and
// orphaned the captured audio — while the leave guard let go. Until it is saved, Stop and save is the only action.
const record = readFileSync(new URL('../src/app/(app)/record.tsx', import.meta.url), 'utf8');

test('an interruption marks the recording unsaved', () => {
  const at = record.indexOf('if (startedAt.current !== null && !recorder.isRecording) {');
  assert.ok(at > 0);
  assert.match(record.slice(at, at + 120), /setUnsaved\(true\)/);
});

test('while unsaved the screen offers Stop and save, and leaving is held', () => {
  assert.match(record, /const holding = state\.isRecording \|\| unsaved;/);
  assert.match(record, /\{holding \? \(\s*<Pressable\s*onPress=\{stop\}/);
  assert.match(record, /usePreventRemove\(holding \|\| pendingPitch !== null,/);
});

test('stop works on an already-stopped recorder and clears unsaved only once the audio is kept', () => {
  const body = record.slice(record.indexOf('const stop = useCallback(async () => {'));
  const s = body.slice(0, body.indexOf('useEffect(() => {\n    stopRef.current = stop;'));
  assert.match(s, /!state\.isRecording && !state\.canRecord && !unsaved\) return;/);
  assert.match(s, /catch \(e\) \{\s*if \(!unsaved\) throw e;/);
  // cleared after setPendingPitch (pitch) and after persistRecording (call), never before
  assert.ok(s.indexOf('setUnsaved(false)') > s.indexOf('setPendingPitch({ uri, durationMs })'));
  assert.ok(s.lastIndexOf('setUnsaved(false)') > s.indexOf('await persistRecording({ userId, sourceUri: uri, durationMs })'));
  // a failed save leaves the screen holding the audio
  assert.match(s, /if \(startedAt\.current !== null\) setUnsaved\(true\);/);
});
