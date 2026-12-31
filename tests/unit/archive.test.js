import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createArchive } from '../../src/match/archive.js';

/** 只有读写的本机存储 */
function memoryVault() {
  /** @type {Map<string, { at: number, value: any }>} */
  const data = new Map();
  return {
    data,
    get: async (/** @type {string} */ key) => structuredClone(data.get(key)),
    set: async (/** @type {string} */ key, /** @type {unknown} */ value) => void data.set(key, structuredClone({ at: Date.now(), value })),
    deletePrefix: async (/** @type {string} */ prefix) => { for (const key of [...data.keys()]) if (key.startsWith(prefix)) data.delete(key); },
  };
}
const mark = { bookId: 'b', chapterUid: 1, start: 0, end: 5, text: '热门的划线', count: 9 };
const { signal } = new AbortController();

/** @param {any} vault @param {Record<string, any>} [override] */
const open = (vault, override = {}) => {
  /** @type {string[]} */
  const calls = [];
  const library = /** @type {any} */ ({
    hotMarks: async () => (calls.push('marks'), [mark]),
    underlines: async () => (calls.push('underlines'), [{ start: 0, end: 5, count: 9 }, { start: 20, end: 30, count: 1 }]),
    ...override,
  });
  return { calls, archive: createArchive({ library, vault }) };
};
const down = async () => { throw new Error('HTTP 500'); };

test('再次打开时从本机读取，取过的原文也在', async () => {
  const vault = memoryVault();
  const first = open(vault);
  await first.archive.load('b', 1, signal);
  first.archive.store('b', [{ bookId: 'b', chapterUid: 1, start: 20, end: 30, text: '后来取到的原文' }], [{ chapterUid: 1, start: 20, end: 30, count: 1 }]);
  first.archive.save('b', [1]);
  const again = open(vault);
  const chapter = await again.archive.load('b', 1, signal);
  assert.deepEqual(again.calls, []);
  assert.deepEqual([...chapter.quotes.values()].map((q) => q?.text), ['热门的划线', '后来取到的原文']);
});

test('过期后重新取，取不到时仍用旧的', async () => {
  const vault = memoryVault();
  await open(vault).archive.load('b', 1, signal);
  for (const entry of vault.data.values()) entry.at -= 90 * 24 * 60 * 60 * 1000;
  const offline = await open(vault, { hotMarks: down, underlines: down }).archive.load('b', 1, signal);
  assert.equal(offline.underlines.length, 2);
  const online = open(vault);
  await online.archive.load('b', 1, signal);
  assert.deepEqual(online.calls, ['marks', 'underlines']);
});

test('划线接口临时失败时先用热门划线，但不存下来', async () => {
  const vault = memoryVault();
  const partial = await open(vault, { underlines: down }).archive.load('b', 1, signal);
  assert.equal(partial.underlines.length, 1);
  const recovered = await open(vault).archive.load('b', 1, signal);
  assert.equal(recovered.underlines.length, 2);
});

test('同一份内容同时只取一次；手动重新加载时全部清除', async () => {
  const vault = memoryVault();
  const { calls, archive } = open(vault);
  await Promise.all([archive.load('b', 1, signal), archive.load('b', 1, signal), archive.marks('b', signal)]);
  assert.deepEqual(calls, ['marks', 'underlines']);
  archive.forget('b');
  assert.equal(vault.data.size, 0);
  assert.equal(archive.get('b', 1), undefined);
});
