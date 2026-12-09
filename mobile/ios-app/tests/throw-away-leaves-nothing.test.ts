import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// 2026-12-09: "Throw it away" only left the screen, so the in-flight marker written at Start survived; the next
// launch recovered the discarded recording and sent it to the server. Throwing away must leave nothing to recover.
const record = readFileSync(new URL('../src/app/(app)/record.tsx', import.meta.url), 'utf8');

test('"Throw it away" discards before it leaves', () => {
  const at = record.indexOf("text: 'Throw it away'");
  const option = record.slice(at, record.indexOf('},', record.indexOf('navigation.dispatch(data.action)', at)));
  assert.ok(option.indexOf('await discardRef.current()') > 0, 'discards');
  assert.ok(option.indexOf('await discardRef.current()') < option.indexOf('navigation.dispatch(data.action)'), 'before leaving');
});

test('discard clears the recovery marker first, then stops and deletes the file', () => {
  const body = record.slice(record.indexOf('const discard = useCallback(async () => {'));
  const end = body.indexOf('}, [recorder]);');
  const d = body.slice(0, end);
  const marker = d.indexOf('await clearRecordingStarted()');
  assert.ok(marker > 0 && marker < d.indexOf('await recorder.stop()'), 'marker cleared before anything that can fail');
  assert.match(d, /f\.delete\(\)/);
});
