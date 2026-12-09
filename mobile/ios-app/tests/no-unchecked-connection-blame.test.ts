import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// reach-failure.ts exists because screens told reps on full Wi-Fi to "check your connection". These screens were
// found still doing it (or printing the raw native exception) on 2026-12-08 and now use the shared rule.
const SCREENS = [
  'src/components/door-metrics-page.tsx',
  'src/components/door-home-page.tsx',
  'src/components/call-comments.tsx',
  'src/app/(app)/[id].tsx',
];

for (const f of SCREENS) {
  test(`${f} never blames the connection without checking it`, () => {
    const src = readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
    assert.doesNotMatch(src, /'[^']*[Cc]heck your (connection|signal)[^']*'/);
    assert.match(src, /reachError|reachFallback/);
  });
}
