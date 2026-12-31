import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isNeutralBackground } from '../../src/reader/decorations.js';
import { readerBookKey } from '../../src/reader/route.js';
import { withTimeout } from '../../src/util/async.js';

test('路由：换章得到相同标识，换书得到不同标识', () => {
  const book = '/web/reader/ce032b305a9bc1ce0b0dd2a';
  assert.equal(readerBookKey(book), book);
  assert.equal(readerBookKey(`${book}k2a3327002582a38a4a932bf`), book);
  assert.equal(readerBookKey(`${book}k764323602597647966b7a1c/`), book);
  assert.notEqual(readerBookKey('/web/reader/a57325c05c8ed3a57224187'), book);
  assert.equal(readerBookKey('/web/mp/reader/abc123kdef'), '/web/mp/reader/abc123');
  // 真实编号里会出现字母 g
  const long = '/web/reader/c3c323c0813ab7d85g013e27';
  assert.equal(readerBookKey(`${long}kc81322c012c81e728d9d180`), long);
});

test('路由：不把其他页面当成阅读页', () => {
  for (const path of ['/', '/web/shelf', '/web/readers', '/web/bookDetail/reader', '/web/category/100000']) {
    assert.equal(readerBookKey(path), '', path);
  }
});

test('只把近白、近黑的底色块当作中性', () => {
  for (const css of ['rgb(255, 255, 255)', 'rgb(250, 250, 248)', 'rgb(28, 28, 29)']) assert.ok(isNeutralBackground(css), css);
  for (const css of ['rgb(95, 0, 34)', 'rgb(200, 200, 200)', 'rgba(0, 0, 0, 0)', 'rgb(255, 240, 220)', '']) assert.ok(!isNeutralBackground(css), css);
});

test('withTimeout：超时抛出 TimeoutError 并中止请求', async () => {
  const controller = new AbortController();
  await assert.rejects(withTimeout(new Promise(() => {}), 10, controller), { name: 'TimeoutError' });
  assert.ok(controller.signal.aborted);
  assert.equal(await withTimeout(Promise.resolve(1), 10), 1);
  await assert.rejects(withTimeout(Promise.reject(new Error('原错误')), 10), /原错误/);
});
