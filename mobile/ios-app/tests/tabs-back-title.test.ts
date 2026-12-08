import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// A pushed screen's back button is labelled with the previous screen's title. The tab group had none, so every
// screen opened from a tab showed a back button reading "(tabs)" — the folder name (simulator, 2026-12-08).
test('the tab group has a title, so back buttons never read "(tabs)"', () => {
  const layout = readFileSync(new URL('../src/app/(app)/_layout.tsx', import.meta.url), 'utf8');
  const line = layout.split('\n').find((l) => l.includes('<Stack.Screen name="(tabs)"'));
  assert.ok(line, 'the (tabs) screen is declared');
  assert.match(line!, /title: '[^']+'/);
});
