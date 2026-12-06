/**
 * Listen later on the phone — the website's own "Listen later" library folder. Pinned: the add and remove requests the
 * library route takes, each call once (its newest add), only that folder, never a second add of a saved call, and a
 * reply without the list counted as a failure.
 *
 *   npm test
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  addBody,
  isLibraryReply,
  itemsForSession,
  listenLaterItems,
  removeBody,
  savedSessions,
  type LibraryItem,
} from '@/lib/listen-later';

const item = (id: string, sessionId: string, addedAt: string, folderName = 'Listen later', canRemove = true): LibraryItem => ({
  id, folderName, sessionId, callLabel: 'Acme call', callStartedAt: '2026-12-05T10:00:00Z', repName: 'Pat',
  note: null, clip: null, canOpenCall: true, canRemove, addedAt,
});

test('the requests are the website’s own: a whole call into “Listen later” of your own library; remove by item', () => {
  assert.deepEqual(addBody('s1'), { action: 'add', scope: 'mine', sessionId: 's1', folderName: 'Listen later' });
  assert.deepEqual(removeBody('i1'), { action: 'remove', itemId: 'i1' });
});

test('each call once (its newest add), newest first, and only the Listen later folder itself', () => {
  const items = [
    item('a', 's1', '2026-12-01T00:00:00Z'),
    item('b', 's2', '2026-12-03T00:00:00Z'),
    item('c', 's1', '2026-12-04T00:00:00Z'),
    item('d', 's3', '2026-12-05T00:00:00Z', 'Mine'),
    item('e', 's4', '2026-12-06T00:00:00Z', 'Listen later/Objections'),
    item('f', 's1', '2026-12-02T00:00:00Z', 'Mine'),
  ];
  assert.deepEqual(listenLaterItems(items).map((i) => i.id), ['c', 'b']);
  assert.deepEqual([...savedSessions(items)].sort(), ['s1', 's2']);
  // Removing a call takes out every copy in Listen later, so it doesn't come back, and never its copy in another folder.
  assert.deepEqual(itemsForSession(items, 's1').map((i) => i.id).sort(), ['a', 'c']);
});

test('a reply without its list is a failure; the library switched off is said as such', () => {
  assert.equal(isLibraryReply({ available: true, items: [] }), true);
  assert.equal(isLibraryReply({ available: false, reason: 'x' }), true);
  assert.equal(isLibraryReply({ available: true }), false);
  assert.equal(isLibraryReply({ error: 'x' }), false);
  assert.equal(isLibraryReply(null), false);
});

test('Pulse saves through the library, shows no button until it knows what is saved, and opens the call', () => {
  const pulse = readFileSync(new URL('../src/app/(app)/pulse.tsx', import.meta.url), 'utf8');
  assert.match(pulse, /coachPost\(LIBRARY_PATH, addBody\(sessionId\)\)/);
  assert.match(pulse, /saved === null \? null : saved\.has\(c\.sessionId\)/);
  assert.match(pulse, /pathname: '\/\(app\)\/\[id\]',\s*params: \{ id: c\.sessionId \}/);
});

test('the Listen later screen is registered, reachable from Home, and a failed read is never an empty list', () => {
  const screen = readFileSync(new URL('../src/app/(app)/listen-later.tsx', import.meta.url), 'utf8');
  const layout = readFileSync(new URL('../src/app/(app)/_layout.tsx', import.meta.url), 'utf8');
  const home = readFileSync(new URL('../src/app/(app)/(tabs)/index.tsx', import.meta.url), 'utf8');
  assert.match(screen, /if \(!isLibraryReply\(d\)\) throw/);
  assert.match(screen, /removeBody\(i\.id\)/);
  assert.match(layout, /name="listen-later"/);
  assert.match(home, /router\.push\('\/\(app\)\/listen-later'\)/);
});
