import assert from 'node:assert/strict';
import { test } from 'node:test';
import { statDeltas } from '../src/stats.js';

const file = (userId: string, content = '') => ({ userId, type: 'file', content });
const folder = (userId: string) => ({ userId, type: 'folder' });

test('creating a file counts one file and its bytes', () => {
  assert.deepEqual(statDeltas(undefined, file('a', 'héllo')), [{ uid: 'a', files: 1, folders: 0, bytes: 6 }]);
});

test('creating a folder counts one folder and no bytes', () => {
  assert.deepEqual(statDeltas(undefined, folder('a')), [{ uid: 'a', files: 0, folders: 1, bytes: 0 }]);
});

test('deleting a file takes it back out', () => {
  assert.deepEqual(statDeltas(file('a', 'abc'), undefined), [{ uid: 'a', files: -1, folders: 0, bytes: -3 }]);
});

test('editing a file changes only the bytes', () => {
  assert.deepEqual(statDeltas(file('a', 'abc'), file('a', 'abcdef')), [{ uid: 'a', files: 0, folders: 0, bytes: 3 }]);
});

test('an edit that changes nothing yields no deltas', () => {
  assert.deepEqual(statDeltas(file('a', 'abc'), file('a', 'abc')), []);
});

test('the shared disk document has no owner and counts for nobody', () => {
  assert.deepEqual(statDeltas(undefined, { type: 'disk' }), []);
});

test('an item moved to another owner moves its counts with it', () => {
  const out = statDeltas(file('a', 'xy'), file('b', 'xy')).sort((p, q) => p.uid.localeCompare(q.uid));
  assert.deepEqual(out, [
    { uid: 'a', files: -1, folders: 0, bytes: -2 },
    { uid: 'b', files: 1, folders: 0, bytes: 2 },
  ]);
});

test('content that is not a string counts as zero bytes', () => {
  assert.deepEqual(statDeltas(undefined, { userId: 'a', type: 'file', content: 42 }), [
    { uid: 'a', files: 1, folders: 0, bytes: 0 },
  ]);
});
