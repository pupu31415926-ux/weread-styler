import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { bookIdOf, chapterUidOf, isImportedBook, isPdfBook, readBookMeta } from '../../src/reader/book-meta.js';

const scope = /** @type {any} */ (globalThis);
const saved = { location: scope.location, document: scope.document };
beforeEach(() => {
  scope.location = { pathname: '/web/reader/unknown' };
  scope.document = { title: '微信读书', querySelector: () => null };
});
afterEach(() => void Object.assign(scope, saved));

test('书籍信息在父组件上', () => {
  const root = { bookInfo: { bookId: 'CB_1', title: '野草', author: '鲁迅' } };
  const page = { currentChapter: { chapterUid: 0 }, $parent: root };
  const vm = { $parent: { $parent: page } };
  assert.equal(bookIdOf(vm), 'CB_1');
  assert.equal(chapterUidOf(vm), 0);
  assert.ok(isImportedBook(vm));
  assert.deepEqual(readBookMeta(vm), { title: '野草', author: '鲁迅', chapterTitle: '' });
  document.title = '野草 - 秋夜 - 鲁迅 - 微信读书';
  assert.equal(readBookMeta(vm).chapterTitle, '秋夜');
});

test('书籍信息只在 Vuex 里', () => {
  const reader = { bookId: '100', isPrivateUploadBook: true, currentChapterUid: 7, bookInfo: { format: 'pdf', title: '野草' } };
  const vm = { $store: { state: { reader } } };
  assert.equal(bookIdOf(vm), '100');
  assert.equal(chapterUidOf(vm), 7);
  assert.ok(isImportedBook(vm));
  assert.ok(isPdfBook(vm));
  assert.equal(readBookMeta(vm).title, '野草');
});

test('外层还留着上一本书时，以网址为准', () => {
  scope.location.pathname = '/web/reader/ce032b305a9bc1ce0b0dd2a';
  const previous = { bookId: 'CB_old', isPrivateUploadBook: true, isPDFBookType: true, currentChapter: { chapterUid: 9 }, bookInfo: { bookId: 'CB_old', title: '上一本' } };
  const vm = { $parent: previous };
  assert.equal(bookIdOf(vm), '695233');
  assert.ok(!isImportedBook(vm));
  assert.ok(!isPdfBook(vm));
  assert.equal(chapterUidOf(vm), null);
  assert.equal(readBookMeta(vm).title, '');
});

test('组件自身的信息优先；取不到任何信息时返回空值', () => {
  scope.location.pathname = '/web/reader/ce032b305a9bc1ce0b0dd2a';
  assert.equal(bookIdOf({ bookId: 200, $parent: { bookId: '100' } }), '200');
  scope.location.pathname = '/web/reader/unknown';
  assert.equal(bookIdOf(undefined), '');
  assert.equal(chapterUidOf(null), null);
  assert.ok(!isImportedBook(undefined));
  assert.deepEqual(readBookMeta(null), { title: '', author: '', chapterTitle: '' });
});
