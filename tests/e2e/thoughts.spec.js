import { BOOK_B, expect, test } from './helpers.js';

const line = '.wrp-thoughts path';
const pathOf = (reader) => reader.page.locator(line).getAttribute('d');

test('划线、角标与原生面板', async ({ open }) => {
  const reader = await open();
  await reader.thoughts(4);
  // 嵌套的两处合并成一条线；跨两行的一处占两段
  expect((await pathOf(reader)).match(/M/g)).toHaveLength(5);
  await reader.clickThought('36-68');
  await expect.poll(() => reader.fixture((f) => f.shown.length)).toBe(1);
  await expect(reader.page.getByText('示例书友甲')).toBeVisible();
  const shown = await reader.fixture((f) => ({ range: f.shown[0].range, uid: f.shown[0].objs[0].chapterUid, rect: f.shown[0].rects[0] }));
  expect(shown).toMatchObject({ range: '36-68', uid: 1, rect: { w: expect.any(Number), left: expect.any(Number) } });
});

test('划线层不挡住脚注和选词工具栏', async ({ open }) => {
  const reader = await open({ footnotes: [30] });
  await reader.thoughts(4);
  // 指针先停在同一处想法的普通文字上，热区已经出现，再移到脚注上
  const { x, y } = await reader.pointOf('18-24');
  await reader.page.mouse.move(x, y);
  await expect(reader.page.locator('.wrp-hit')).toHaveCount(1);
  const note = await reader.page.locator('.reader_footer_note').boundingBox();
  await reader.page.mouse.move(note.x + 10, note.y + 10);
  await expect(reader.page.locator('.wrp-hit')).toHaveCount(0);
  await reader.page.mouse.click(note.x + 10, note.y + 10);
  expect(await reader.fixture((f) => [f.footnoteClicks, f.shown.length])).toEqual([1, 0]);

  await reader.page.evaluate(() => { /** @type {any} */ (window).__fixture.reader.toolbar = true; });
  await reader.page.getByText('复制').click();
  expect(await reader.fixture((f) => [f.toolbarClicks, f.shown.length])).toEqual([1, 0]);
});

test('嵌套的想法都能点到', async ({ open }) => {
  const reader = await open();
  await reader.thoughts(4);
  await reader.clickThought('18-34');
  await expect.poll(() => reader.fixture((f) => f.shown.at(-1)?.range)).toBe('18-34');
  await reader.clickThought('2-10');
  await expect.poll(() => reader.fixture((f) => f.shown.at(-1)?.range)).toBe('2-34');
});

test('拖动选字不会误开面板', async ({ open }) => {
  const reader = await open();
  await reader.thoughts(4);
  const { x, y } = await reader.pointOf('2-34');
  await reader.page.mouse.move(x, y);
  await reader.page.mouse.down();
  await reader.page.mouse.move(x + 60, y, { steps: 5 });
  await reader.page.mouse.up();
  await reader.page.evaluate(() => { /** @type {any} */ (window).__fixture.selecting = true; });
  await reader.page.mouse.click(x, y);
  await reader.page.waitForTimeout(200);
  expect(await reader.fixture((f) => f.shown.length)).toBe(0);
});

test('触屏：没有悬停阶段也能一次点开', async ({ open }) => {
  const reader = await open();
  await reader.thoughts(4);
  const { x, y } = await reader.pointOf('36-68');
  const cdp = await reader.page.context().newCDPSession(reader.page);
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect.poll(() => reader.fixture((f) => f.shown.length)).toBe(1);
});

test('键盘：Alt+J / Alt+K 逐处跳转，Alt+Enter 打开', async ({ open }) => {
  const reader = await open();
  await reader.thoughts(4);
  const { keyboard } = reader.page;
  const active = () => reader.page.locator('.wrp-hit').first().evaluate((el) => el.offsetTop);
  await keyboard.press('Alt+j');
  await expect(reader.page.locator('.wrp-hit')).not.toHaveCount(0);
  const first = await active();
  await keyboard.press('Alt+j');
  expect(await active()).toBeGreaterThanOrEqual(first);
  await keyboard.press('Alt+k');
  expect(await active()).toBe(first);
  await keyboard.press('Alt+Enter');
  await expect.poll(() => reader.fixture((f) => f.shown.map((s) => s.range))).toEqual(['2-34']);
});

test('关闭后再打开，划线直接恢复，不重复请求', async ({ open }) => {
  const reader = await open();
  await reader.thoughts(4);
  await reader.openPanel();
  const toggle = reader.panel.getByRole('switch', { name: '书友想法' });
  await toggle.uncheck();
  await reader.thoughts(0);
  expect(await pathOf(reader)).toBe('');
  await toggle.check();
  await reader.thoughts(4);
  expect(reader.calls.underlines).toHaveLength(1);
});

test('换章：控制器、按钮与面板原样保留，来回翻章不重复请求', async ({ open }) => {
  const reader = await open();
  await reader.thoughts(4);
  await reader.openPanel();
  const before = await reader.page.evaluate(() => {
    const { reader: vm, draws } = /** @type {any} */ (window).__fixture;
    const w = /** @type {any} */ (window);
    w.__layer = document.querySelector('.wrp-thoughts');
    w.__attributes = 0;
    new MutationObserver((r) => (w.__attributes += r.length)).observe(document.documentElement, { attributes: true });
    return { watchers: vm._scope.effects.length, draws };
  });
  const go = (chapter) => reader.page.evaluate((c) => /** @type {any} */ (window).__fixture.reader.goChapter(c), chapter);
  await go(2);
  await reader.thoughts(5);
  await go(1);
  await reader.thoughts(4);
  const after = await reader.page.evaluate(() => {
    const w = /** @type {any} */ (window);
    return { watchers: w.__fixture.reader._scope.effects.length, layerKept: w.__layer.isConnected, attributes: w.__attributes, draws: w.__fixture.draws };
  });
  expect(after).toEqual({ watchers: before.watchers, layerKept: true, attributes: 0, draws: before.draws + 2 });
  await expect(reader.panel).toBeVisible();
  expect(reader.calls.underlines).toEqual(['aaa32b305a9bc1|1', 'aaa32b305a9bc1|2']);
});

test('换书：章节号相同也会加载新书的想法', async ({ open }) => {
  const reader = await open();
  await reader.thoughts(4);
  await reader.page.evaluate((id) => /** @type {any} */ (window).__fixture.reader.goChapter(1, id), BOOK_B.split('/').pop());
  await reader.thoughts(1);
  expect(reader.calls.underlines.at(-1)).toBe('bbb32b305a9bc1|1');
});

test('换章时丢弃上一章还没返回的想法', async ({ open }) => {
  const reader = await open({ api: { reviews: () => new Promise((r) => setTimeout(r, 700)) } });
  await reader.thoughts(4);
  await reader.clickThought('36-68');
  await reader.page.evaluate(() => /** @type {any} */ (window).__fixture.reader.goChapter(2));
  await reader.thoughts(5);
  await reader.page.waitForTimeout(900);
  expect(await reader.fixture((f) => [f.shown.length, f.toast])).toEqual([0, null]);
});

test('「我的想法」同步失败不影响划线', async ({ open }) => {
  const reader = await open({ api: { mine: () => ({ status: 500, body: {} }) } });
  await reader.thoughts(4);
});

test('我的想法排在前面，且不重复出现', async ({ open }) => {
  const mine = (id, range) => ({ reviewId: id, review: { reviewId: id, chapterUid: 1, range, author: { name: '我' }, content: '我的想法' } });
  const reader = await open({ api: { mine: () => ({ list: [mine('r1', '40-50'), mine('x', '300-310')] }) } });
  await reader.thoughts(4);
  await reader.clickThought('36-68');
  await expect.poll(() => reader.fixture((f) => f.shown[0]?.reviewList.map((e) => [e.reviewId, e.review.author.name]))).toEqual([['r1', '我'], ['r2', '示例书友乙']]);
});

test('偶发失败自动重试', async ({ open }) => {
  const reader = await open({ api: { underlines: (n) => (n === 1 ? { status: 500, body: {} } : undefined) } });
  await expect(reader.badge).toHaveText('4', { timeout: 8000 });
  expect(reader.calls.underlines).toHaveLength(2);
});

test('持续失败：面板说明状态，可手动重新加载', async ({ open }) => {
  test.setTimeout(40_000);
  let healthy = false;
  const reader = await open({ api: { underlines: () => (healthy ? undefined : { status: 500, body: {} }) } });
  await reader.openPanel();
  await expect(reader.panel.getByText('加载失败')).toBeVisible({ timeout: 15_000 });
  healthy = true;
  await reader.panel.getByRole('button', { name: '重新加载' }).click();
  await reader.thoughts(4);
  await expect(reader.panel.getByText('本章 4 处')).toBeVisible();
});

test('接口一直无响应：超时后重试并恢复', async ({ open }) => {
  test.setTimeout(40_000);
  const reader = await open({ api: { underlines: (n) => (n === 1 ? null : undefined) } });
  await expect(reader.badge).toHaveText('4', { timeout: 20_000 });
});

test('打开想法超时：给出提示并清除正文高亮', async ({ open }) => {
  test.setTimeout(40_000);
  const reader = await open({ api: { reviews: () => null } });
  await reader.thoughts(4);
  await reader.clickThought('36-68');
  await expect.poll(() => reader.fixture((f) => f.toast)).toBe('加载想法中...');
  await expect.poll(() => reader.fixture((f) => [f.toast, f.highlighted]), { timeout: 20_000 }).toEqual(['加载书友想法超时，请稍后重试', 0]);
});

test('打开想法失败：给出提示并清除正文高亮', async ({ open }) => {
  const reader = await open({ api: { reviews: () => ({ status: 500, body: {} }) } });
  await reader.thoughts(4);
  await reader.clickThought('36-68');
  await expect.poll(() => reader.fixture((f) => [f.toast, f.highlighted])).toEqual(['加载书友想法失败，请稍后重试', 0]);
});

test('站点改版、内部模块全部失效时，改走接口与自带浮层', async ({ open }) => {
  const reader = await open({ hideModules: true });
  await reader.thoughts(4);
  expect((await reader.status()).site).toMatchObject({ reviewModule: false, nativePanel: false });
  await reader.clickThought('36-68');
  await expect(reader.drawer.getByText('示例书友甲')).toBeVisible();
  await expect(reader.drawer.locator('blockquote')).toContainText('面的夜的天空');
  await reader.page.keyboard.press('Escape');
  await expect(reader.drawer).toBeHidden();
  expect(await reader.fixture((f) => f.highlighted)).toBe(0);
});

test('接口以 HTTP 200 返回错误码时按失败处理，而不是显示没有想法', async ({ open }) => {
  const reader = await open({ hideModules: true, api: { underlines: (n) => (n === 1 ? { errCode: -2012 } : undefined) } });
  await expect(reader.badge).toHaveText('4', { timeout: 8000 });
});

test('想法内容按纯文本显示', async ({ open }) => {
  const content = '<img src=x onerror="window.__pwned=1">';
  const reviews = () => ({ data: { reviews: [{ pageReviews: [{ reviewId: 'x', review: { author: { name: '<b>名</b>' }, content } }] }] } });
  const reader = await open({ hideModules: true, api: { reviews } });
  await reader.thoughts(4);
  await reader.clickThought('36-68');
  await expect(reader.drawer.getByText(content)).toBeVisible();
  expect(await reader.page.evaluate(() => 'x__pwned' in window || '__pwned' in window)).toBe(false);
});
