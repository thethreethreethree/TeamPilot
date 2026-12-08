/**
 * The phone reads the coach's-help mark through chat_ai_marks (0454), never the column: the column sent every peer's
 * flag to this phone, and the mark is private to its author and the topic's leaders. Who may see it is decided and
 * tested in the database (the website's sql-harness claim 8); this pins that the phone asks for the verdict, never
 * selects the column, and reads the verdict's ids fail-closed.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { markedIds } from '@/lib/chat/ai-marks';

const code = readFileSync(join(process.cwd(), 'src/lib/chat/chat-api.ts'), 'utf8');

test('the phone never selects the ai_assisted column', () => {
  assert.ok(!code.includes('ai_assisted'), 'chat-api.ts still names the ai_assisted column');
});

test('the thread asks the database which marks this viewer may see', () => {
  assert.match(code, /supabase\.rpc\('chat_ai_marks', \{ p_topic_id: topicId \}\)/);
  assert.match(code, /aiAssisted: marked\.has\(m\.id as string\)/);
});

test('the verdict is read in either PostgREST shape, and a failure shows no mark', () => {
  assert.deepEqual([...markedIds(['a', 'b'], null)], ['a', 'b']);
  assert.deepEqual([...markedIds([{ chat_ai_marks: 'c' }], null)], ['c']);
  assert.equal(markedIds(['a'], { message: 'boom' }).size, 0);
  assert.equal(markedIds(null, null).size, 0);
  assert.equal(markedIds([42, {}, null], null).size, 0);
});
