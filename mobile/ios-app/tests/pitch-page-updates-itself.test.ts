import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// 2026-12-10: the pitch page said the scores "appear here when it is done" and never looked again.
const page = readFileSync(new URL('../src/app/(app)/pitch/[pitchId].tsx', import.meta.url), 'utf8');

test('a pitch still being analyzed is re-read on a timer, quietly, with a cap', () => {
  assert.match(page, /analysisState\(detail\)\.kind === 'processing'/);
  const eff = page.slice(page.indexOf('const polls = useRef(0);'));
  const body = eff.slice(0, eff.indexOf('}, [processing, pitchId, detail]);'));
  assert.match(body, /if \(!processing \|\| !pitchId \|\| polls\.current >= MAX_POLLS\) return;/);
  assert.match(body, /setTimeout\(/);
  assert.match(body, /clearTimeout\(t\)/);
  assert.ok(!body.includes("setPhase('loading')"), 'no spinner on a background re-read');
  assert.match(page, /This page updates by itself/);
});
