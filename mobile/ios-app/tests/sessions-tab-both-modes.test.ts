/**
 * Sessions is a tab in BOTH modes (founder picker 2026-12-08, "Fourth tab"). In Macro Mode it was hidden
 * (`href: macro ? null : undefined`) and no home pane linked to the list, so a door tester could not find
 * their sessions at all. This pins the tab as shown in both bars, and each bar at four tabs at most — five
 * is where labels were photographed clipping.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const code = readFileSync(join(process.cwd(), 'src/app/(app)/(tabs)/_layout.tsx'), 'utf8');

function screen(name: string): string {
  const block = code.split('<Tabs.Screen').find((b) => b.includes(`name="${name}"`));
  assert.ok(block, `no tab named ${name}`);
  return block.split('/>')[0];
}

/** Which tabs a bar shows: hidden by `href: null` always, or by the mode-dependent ternary. */
function shown(macro: boolean): string[] {
  const out: string[] = [];
  for (const block of code.split('<Tabs.Screen').slice(1)) {
    const head = block.split('/>')[0];
    const name = /name="([^"]+)"/.exec(head)?.[1];
    if (!name) continue;
    if (/href: null/.test(head)) continue;
    if (/href: macro \? null : undefined/.test(head) && macro) continue;
    if (/href: macro \? undefined : null/.test(head) && !macro) continue;
    out.push(name);
  }
  return out;
}

test('Sessions has no href rule, so it is drawn in both bars', () => {
  assert.doesNotMatch(screen('sessions'), /href:/);
});

test('the macro bar is Home, Metrics, Role Play, Sessions', () => {
  assert.deepEqual(shown(true), ['index', 'metrics', 'roleplay', 'sessions']);
});

test('the standard bar is unchanged: Home, Analytics, Sessions, Team Chat', () => {
  assert.deepEqual(shown(false), ['index', 'analytics', 'sessions', 'chat']);
});
