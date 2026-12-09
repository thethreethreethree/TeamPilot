import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// 2026-12-09: a stopped pitch is queued only when the rep picks an outcome. The leave guard covered recording only,
// so Back on "How did it go?" — or a pitch's "Stop and save", which stopped and then left — dropped the pitch.
const record = readFileSync(new URL('../src/app/(app)/record.tsx', import.meta.url), 'utf8');

test('leaving is held while a pitch waits for its outcome', () => {
  assert.match(record, /usePreventRemove\(state\.isRecording \|\| pendingPitch !== null,/);
  const guard = record.slice(record.indexOf('usePreventRemove(state.isRecording ||'));
  const notRecording = guard.slice(guard.indexOf('if (!state.isRecording) {'), guard.indexOf("'Still recording'"));
  assert.ok(notRecording.includes('return;'), 'the outcome case asks and stays');
  assert.ok(!notRecording.includes('navigation.dispatch'), 'and never leaves');
});

test("a pitch's Stop and save stays for the outcome", () => {
  const at = record.indexOf("text: 'Stop and save'");
  const option = record.slice(at, record.indexOf("text: 'Keep recording'", at));
  assert.match(option, /if \(!isPitch\) navigation\.dispatch\(data\.action\);/);
});
