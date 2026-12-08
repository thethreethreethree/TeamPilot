/** The Record screen's line about recordings still on the phone says what is happening, never "tap to send". */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pendingLine } from '@/lib/audio/pending-line';

test('sending is described as automatic', () => {
  assert.equal(pendingLine(35, false), 'Sending 35 recordings on its own');
  assert.equal(pendingLine(1, false), 'Sending 1 recording on its own');
  assert.doesNotMatch(pendingLine(35, false), /waiting to be sent/);
});

test('a paused send says it is paused and that it resumes', () => {
  assert.match(pendingLine(2, true), /^2 recordings on this phone\. Sending is paused; it resumes on its own$/);
});
