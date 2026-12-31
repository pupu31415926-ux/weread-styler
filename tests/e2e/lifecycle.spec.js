import { BOOK_A, expect, reader as readerUrl, script, test } from './helpers.js';

const leave = (page) => page.evaluate(() => {
  history.pushState({}, '', '/web/shelf');
  /** @type {any} */ (window).__fixture.app.reading = false;
});
const enter = (page, url) => page.evaluate((u) => {
  history.pushState({}, '', u);
  /** @type {any} */ (window).__fixture.app.reading = true;
}, url);
const traces = (page) => page.evaluate(() => ({
  attributes: document.documentElement.getAttributeNames().filter((n) => n.startsWith('data-wrp')),
  variables: document.documentElement.style.length,
  nodes: document.querySelectorAll('.wrp-button, .wrp-thoughts, #wrp-ui').length,
}));

test('离开阅读页不留痕迹，再次进入完整恢复', async ({ open }) => {
  const reader = await open();
  await reader.thoughts(4);
  await reader.openPanel();
  await leave(reader.page);
  await expect.poll(() => traces(reader.page)).toEqual({ attributes: [], variables: 0, nodes: 0 });
  await reader.page.keyboard.press('Alt+w');
  await expect(reader.panel).toBeHidden();
  await enter(reader.page, readerUrl());
  await reader.thoughts(4);
  expect(await reader.cssVar('bg')).toBe('#F5EFE0');
  await reader.openPanel();
  await reader.pickPaper('豆沙青绿');
  await expect.poll(() => reader.cssVar('bg')).toBe('#DCEAD6');
});

test('接管模块队列失败时记录原因，并改从页面反查，功能不受影响', async ({ open }) => {
  const reader = await open({ url: '/web/shelf', inject: 'none' });
  await reader.page.addInitScript(() => {
    // 站点仍可替换 push，但脚本无法把它改成访问器
    const queue = /** @type {any[]} */ ([]);
    Object.defineProperty(queue, 'push', { value: Array.prototype.push, writable: true, configurable: false });
    Object.assign(window, { webpackJsonp: queue });
  });
  await reader.page.addInitScript({ content: script });
  await reader.page.goto(`https://weread.qq.com${readerUrl()}`);
  await reader.thoughts(4);
  expect(await reader.cssVar('bg')).toBe('#F5EFE0');
  expect((await reader.status()).errors).toEqual([expect.objectContaining({ stage: 'lifecycle' })]);
});

test('从书架进入阅读页即时生效', async ({ open }) => {
  const reader = await open({ url: '/web/shelf' });
  expect(await traces(reader.page)).toEqual({ attributes: [], variables: 0, nodes: 0 });
  await enter(reader.page, readerUrl());
  await reader.thoughts(4);
});

test('脚本注入晚于页面启动时仍能挂载', async ({ open }) => {
  const reader = await open({ inject: 'late' });
  await reader.thoughts(4);
  await expect.poll(() => reader.colors()).toContain('#2c241b');
  await reader.clickThought('36-68');
  await expect.poll(() => reader.fixture((f) => f.shown.length)).toBe(1);
});

test('连续翻 40 章：监听、节点数量不增长', async ({ open }) => {
  const reader = await open({ loadMs: 1 });
  await reader.thoughts(4);
  const measure = () => reader.page.evaluate(() => ({
    watchers: /** @type {any} */ (window).__fixture.reader._scope.effects.length,
    nodes: document.querySelectorAll('*').length,
  }));
  const before = await measure();
  for (let i = 0; i < 20; i++) {
    await reader.page.evaluate(() => /** @type {any} */ (window).__fixture.reader.goChapter(2));
    await reader.thoughts(5);
    await reader.page.evaluate(() => /** @type {any} */ (window).__fixture.reader.goChapter(1));
    await reader.thoughts(4);
  }
  expect(await measure()).toEqual(before);
  expect(reader.calls.underlines).toHaveLength(2);
});

test('反复进出阅读页 15 次：不残留控制器', async ({ open }) => {
  const reader = await open({ loadMs: 1 });
  await reader.thoughts(4);
  for (let i = 0; i < 15; i++) {
    await leave(reader.page);
    await enter(reader.page, readerUrl());
    await reader.thoughts(4);
  }
  expect((await reader.status()).site.readers).toBe(1);
  await expect(reader.page.locator('.wrp-button')).toHaveCount(1);
  await expect(reader.page.locator('.wrp-thoughts')).toHaveCount(1);
});

test('按钮栏或样式节点被站点移除后自动恢复', async ({ open }) => {
  const reader = await open();
  await reader.thoughts(4);
  await reader.page.evaluate(() => {
    document.getElementById('wrp-style')?.remove();
    document.querySelector('.wrp-button')?.remove();
    document.body.append(document.createElement('i'));
  });
  await expect(reader.entry).toBeVisible();
  await expect(reader.page.locator('#wrp-style')).toBeAttached();
});

test('同时装了两份脚本时只运行一份', async ({ open }) => {
  const reader = await open({ inject: 'early' });
  await reader.thoughts(4);
  const again = await open({ inject: 'late' });
  await again.thoughts(4);
  await expect(reader.page.locator('.wrp-button')).toHaveCount(1);
});

test('另一个标签页改动设置后实时同步', async ({ open }) => {
  const first = await open({ settings: { themeId: 'parchment' } });
  await first.thoughts(4);
  const second = await open({ url: `${BOOK_A}k1` });
  await second.thoughts(4);
  await second.openPanel();
  await second.pickPaper('豆沙青绿');
  await second.panel.getByText('800', { exact: true }).click();
  await expect.poll(() => first.cssVar('bg')).toBe('#DCEAD6');
  await expect.poll(() => first.cssVar('scroll-width')).toBe('800px');
});

test('诊断信息完整，且不含书籍与账号', async ({ open }) => {
  const reader = await open();
  await reader.thoughts(4);
  await expect.poll(async () => (await reader.status()).site.nativePanel).toBe(true);
  const status = await reader.status();
  expect(status).toMatchObject({
    route: 'reader', mode: 'scroll', nativeMode: 'day',
    site: { canvas: 'ok', webpackRuntime: true, vue: true, readers: 1, controlsBar: true, reviewModule: true, nativePanel: true },
    thoughts: { phase: 'ready', count: 4 }, errors: [],
  });
  expect(JSON.stringify(status)).not.toContain('aaa32b305a9bc1');
});
