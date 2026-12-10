import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// 2026-12-10 demo-readiness sweep of the call, sessions and home screens.
const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
const call = read('../src/app/(app)/[id].tsx');
const sessions = read('../src/app/(app)/(tabs)/sessions.tsx');
const home = read('../src/app/(app)/(tabs)/index.tsx');

test('closing the call never turns a changed outcome back into Sold', () => {
  assert.match(call, /if \(!stillUnsaved \|\| last !== 'sold'\) return;/);
  // "unsaved" is judged against what this screen handed off, not the server's last value alone
  assert.match(call, /const unsaved = parsed !== handedOff;/);
  assert.match(call, /await onSet\('sold', parsed\);\s*setHandedOff\(parsed\);/);
  // a numeric that arrives as text is compared as a number
  assert.match(call, /Number\(session\.deal_value\)/);
});

test('the amount field follows the outcome the rep picked, online or not', () => {
  assert.match(call, /const outcome = localOutcome \?\? session\.outcome \?\? null;/);
  assert.match(call, /\{outcome === 'sold' \? \(\s*<View className="mt-4">/);
  assert.match(call, /await onSet\(next\);\s*setLocalOutcome\(next\);/);
});

test('a change made on a call is re-read by the sessions list at once', () => {
  assert.match(call, /markSessionsStale\(\);\s*await resumeSendingAfterManualWrite\(\);/);
  assert.match(sessions, /if \(takeSessionsStale\(\) \|\| Date\.now\(\) - lastLoad\.current >= REFETCH_AFTER_MS\) void load\(\);/);
});

test('the transcript note does not promise "a few minutes" once the screen has stopped waiting', () => {
  assert.match(call, /pendingTranscript: Boolean\(session\.audio_asset_url\)/);
  assert.match(call, /row\.pendingTranscript && transcriptOverdue/);
  assert.match(call, /transcriptOverdue=\{pollingGaveUp\}/);
  assert.match(call, /extraData=\{pollingGaveUp\}/);
});

test('"Try now" says why when it could not send', () => {
  assert.match(call, /r\.skipped && r\.reason === 'stopped'/);
  assert.match(call, /r\.skipped && r\.reason === 'already-running'/);
});

test('the home warning counts every unsent door, not only today\'s', () => {
  assert.match(home, /total: knocks\.filter\(\(k\) => !k\.undone\)\.length,/);
});

test('the sessions list re-reads when a recording finishes sending while it is open', () => {
  assert.match(sessions, /onRecordingsSent\(\(\) => \{\s*void countWaiting\(\);\s*lastLoad\.current = 0;\s*void load\(\);/);
});

test('call rows keep their identity when the cached copy is replaced (no position keys for header rows)', () => {
  assert.match(call, /keyExtractor=\{rowKey\}/);
  assert.doesNotMatch(call, /`\$\{row\.kind\}-\$\{i\}`/);
  assert.match(call, /if \(row\.kind === 'heading'\) return `h-\$\{row\.text\}`;/);
  assert.match(call, /return row\.kind;\n\}/);
});

test('the pitches list re-reads quietly while a pitch is still being analyzed, capped', () => {
  const pitches = read('../src/app/(app)/(tabs)/pitches.tsx');
  assert.match(pitches, /const POLL_MS = 15_000;\nconst MAX_POLLS = 40;/);
  assert.match(pitches, /pitches\.some\(\(p\) => pitchStillProcessing\(p\.status, Boolean\(p\.summary\)\)\)/);
  assert.match(pitches, /if \(!anyProcessing \|\| polls >= MAX_POLLS\) return;/);
  assert.match(pitches, /setPolls\(\(n\) => n \+ 1\);/);
  assert.match(pitches, /return \(\) => clearTimeout\(t\);\n    \}, \[anyProcessing, polls\]\),/);
});
