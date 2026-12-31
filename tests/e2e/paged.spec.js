import { chapters } from '../fixture/book.js';
import { importedBook, library } from '../fixture/imported.js';
import { BOOK_IMPORTED_TEXT, expect, reader as readerUrl, test } from './helpers.js';

const url = readerUrl(BOOK_IMPORTED_TEXT);
const book = { ...importedBook, url, horizontal: true };
const [first, , third] = chapters[1].paragraphs;
const origin = (reader) => reader.panel.locator('.origin');

/** 虚线应当紧贴在这段文字下方，左右对齐 @param {any} reader @param {string} text */
async function expectUnderlined(reader, text) {
  const at = await reader.locate(text);
  expect(at, `「${text}」应在当前这一屏`).not.toBeNull();
  await expect
    .poll(async () => (await reader.lines()).some((l) => Math.abs(l.x1 - at.x) < 2.5 && l.y > at.y && l.y - at.y < 11), { message: `「${text}」下方应有虚线` })
    .toBe(true);
}

const PAINTS = [
  { canvases: 1, unit: 'char', erase: 'clear', baseline: 'alphabetic' },
  { canvases: 2, unit: 'char', erase: 'resize', baseline: 'top' },
  { canvases: 1, unit: 'line', erase: 'fill', baseline: 'alphabetic' },
  { canvases: 2, unit: 'line', erase: 'replace', baseline: 'middle' },
  { canvases: 1, unit: 'char', erase: 'resize', baseline: 'alphabetic', blit: true },
  { canvases: 1, unit: 'char', erase: 'clear', baseline: 'alphabetic', prerender: 'hide' },
  { canvases: 1, unit: 'char', erase: 'clear', baseline: 'alphabetic', prerender: 'slide' },
  { canvases: 1, unit: 'char', erase: 'clear', baseline: 'alphabetic', prerender: 'stack' },
];

for (const paint of PAINTS) {
  test(`双栏：虚线落在对应的文字下，翻页后更新（${Object.values(paint).join('，')}）`, async ({ open }) => {
    // 仿真页面按字母基线计算位置，中线基线只验证文字能读出来
    const reader = await open({ ...book, paint });
    await reader.thoughts(3);
    if (paint.baseline !== 'middle') {
      await expectUnderlined(reader, first.slice(0, 10));
      await expectUnderlined(reader, '奇怪而高的天空');
      await expectUnderlined(reader, third.slice(0, 10));
    }
    await reader.turn('下一页');
    await reader.thoughts(2);
    await reader.turn('上一页');
    await reader.thoughts(3);
    expect((await reader.status()).errors).toEqual([]);
  });
}

test('双栏：点开想法，站点自己的点击不受影响', async ({ open }) => {
  const reader = await open(book);
  await reader.thoughts(3);
  const { x, y } = await reader.locate(first.slice(0, 8));
  await reader.page.mouse.move(x + 60, y - 5);
  await expect(reader.page.locator('.wrp-hit').first()).toBeAttached();
  await reader.page.mouse.click(x + 60, y - 5);
  await expect(reader.drawer).toContainText('示例书友甲');
  await expect(reader.drawer.locator('blockquote')).toContainText('在我的后园');
  expect(await reader.fixture((f) => f.layerClicks)).toBe(0);
  await reader.page.keyboard.press('Escape');
  await expect(reader.drawer).toBeHidden();
  await expect(reader.page.locator('.wrp-hit')).toHaveCount(0);

  // 没有想法的地方，点击照常交给站点
  const plain = await reader.locate('他仿佛要离开');
  await reader.page.mouse.click(plain.x + 30, plain.y - 5);
  expect(await reader.fixture((f) => f.layerClicks)).toBe(1);
  await expect(reader.drawer).toBeHidden();
});

test('双栏：盖在划线上的选字工具条仍可点击', async ({ open }) => {
  const reader = await open({ ...book, toolbarAt: { left: '100px', top: '110px' } });
  await reader.thoughts(3);
  const toolbar = reader.page.locator('.reader_toolbar_container');
  await toolbar.hover();
  await toolbar.click();
  expect(await reader.fixture((f) => f.toolbarClicks)).toBe(1);
  await expect(reader.drawer).toBeHidden();
});

test('双栏：同一屏左页是上一章结尾、右页是下一章开头，两边都有想法', async ({ open }) => {
  const reader = await open(book);
  await reader.thoughts(3);
  await reader.turn('下一页');
  await reader.thoughts(2);
  const uids = await reader.fixture((f) => [f.reader.at, f.reader.at + 1].map((i) => f.reader.pages[i].uid));
  expect(uids).toEqual([1, 2]);
  await expectUnderlined(reader, '枣树，他们简直');
  await expectUnderlined(reader, '雪野中有血红');
  // 翻回来直接沿用，不再请求
  const before = [reader.calls.reviews, reader.calls.search.length];
  await reader.turn('上一页');
  await reader.thoughts(3);
  await reader.page.waitForTimeout(500);
  expect([reader.calls.reviews, reader.calls.search.length]).toEqual(before);
});

test('双栏：句子跨页时，露出来的部分也标出来', async ({ open }) => {
  const long = chapters[1].paragraphs[1];
  const store = [library[0], { ...library[1], chapters: { 7: { ...library[1].chapters[7], marks: [{ text: long }] } } }];
  const reader = await open({ ...book, store, linesPerPage: 3 });
  await reader.thoughts(1);
  await reader.turn('下一页');
  await reader.thoughts(1);
});

test('双栏：连续快速翻页时只为停下的那一屏请求', async ({ open }) => {
  const reader = await open({ ...book, linesPerPage: 2 });
  await reader.page.waitForTimeout(100);
  const search = reader.calls.search.length;
  for (let i = 0; i < 4; i++) await reader.turn('下一页');
  await expect.poll(async () => (await reader.status()).thoughts.phase).toBe('ready');
  expect(reader.calls.search.length - search).toBeLessThan(16);
  expect((await reader.status()).errors).toEqual([]);
});

test('双栏：组件上没有书籍信息时，从网址识别', async ({ open }) => {
  const reader = await open({ ...book, opaque: true });
  await reader.thoughts(3);
  expect((await reader.status()).thoughts.imported.direct).toBe('unknown');
});

test('双栏：微信读书已经给出想法时直接使用', async ({ open }) => {
  const self = { id: importedBook.bookId, title: '野草', author: '', chapters: { 1: { title: '秋夜', paragraphs: chapters[1].paragraphs, marks: [{ text: first }, { text: third.slice(0, 20) }] } } };
  const reader = await open({ ...book, store: [self] });
  await reader.thoughts(2);
  await reader.openPanel();
  await expect(origin(reader)).toContainText('微信读书直接提供');
});

test('双栏：面板里可以开关、更换书目、上下跳转', async ({ open }) => {
  const other = { ...library[1], id: '101', title: '鲁迅全集', popularity: 1, chapters: { 3: { ...library[1].chapters[7], marks: [{ text: '奇怪而高的天空' }] } } };
  const reader = await open({ ...book, store: [...library, other] });
  await reader.thoughts(3);
  await reader.openPanel();
  await expect(reader.panel.getByText('本页 3 处')).toBeVisible();
  await expect(origin(reader)).toContainText('《野草（鲁迅经典）》');

  const toggle = reader.panel.getByRole('switch', { name: '书友想法' });
  await toggle.click();
  await reader.thoughts(0);
  expect(await reader.lines()).toEqual([]);
  await toggle.click();
  await reader.thoughts(3);

  await reader.panel.getByRole('button', { name: '下一处' }).click();
  await expect(reader.page.locator('.wrp-hit').first()).toBeAttached();

  await origin(reader).getByRole('button', { name: '更换' }).click();
  await origin(reader).getByRole('searchbox').fill('鲁迅全集');
  await origin(reader).getByRole('button', { name: '搜索', exact: true }).click();
  await origin(reader).getByRole('button', { name: /鲁迅全集/ }).click();
  await reader.thoughts(1);
  await expect(origin(reader)).toContainText('《鲁迅全集》');

  await origin(reader).getByRole('button', { name: '更换' }).click();
  await origin(reader).getByRole('button', { name: '不显示这本书的想法' }).click();
  await reader.thoughts(0);
  await expect(origin(reader)).toContainText('已关闭这本书的想法');
});

test('双栏：关闭期间翻过页，重新打开后以当前这一屏为准', async ({ open }) => {
  const reader = await open(book);
  await reader.thoughts(3);
  await reader.openPanel();
  const toggle = reader.panel.getByRole('switch', { name: '书友想法' });
  await toggle.click();
  await reader.thoughts(0);
  await reader.page.evaluate(() => /** @type {any} */ (window).__fixture.reader.turn(2));
  await toggle.click();
  await reader.thoughts(2);
});

test('双栏：打开时开关是关着的，打开后加载', async ({ open }) => {
  const reader = await open({ ...book, settings: { scrollThoughtsEnabled: false } });
  await reader.page.waitForTimeout(600);
  expect(reader.calls.search).toEqual([]);
  await reader.openPanel();
  await reader.panel.getByRole('switch', { name: '书友想法' }).click();
  await reader.thoughts(3);
});

test('双栏：切换配色与日夜重绘后，虚线仍在', async ({ open }) => {
  const reader = await open(book);
  await reader.thoughts(3);
  const calls = reader.calls.reviews;
  await reader.openPanel();
  await reader.pickPaper('豆沙青绿');
  await reader.page.waitForTimeout(500);
  await reader.thoughts(3);
  await reader.page.evaluate(() => /** @type {any} */ (window).__fixture.reader.toggleNight());
  await reader.page.waitForTimeout(500);
  await reader.thoughts(3);
  await expectUnderlined(reader, first.slice(0, 10));
  expect(reader.calls.reviews).toBe(calls);
});

test('双栏：切换日夜时，站点忽略了重绘请求，文字颜色与虚线也都正确', async ({ open }) => {
  const reader = await open({ ...book, nightSwitch: 'draw-first', drawing: 'throttled' });
  await reader.thoughts(3);
  await reader.page.waitForTimeout(400);
  const calls = reader.calls.reviews;
  for (const ink of ['#c8d5ce', '#2c241b']) {
    await reader.fixture((f) => f.reader.toggleNight());
    await expect.poll(() => reader.ink()).toEqual([ink]);
    await reader.page.waitForTimeout(500);
    await reader.thoughts(3);
    await expectUnderlined(reader, first.slice(0, 10));
  }
  expect(reader.calls.reviews).toBe(calls);
});

test('双栏：脚本注入较晚也能读到已经画好的页面', async ({ open }) => {
  const reader = await open({ ...book, inject: 'late' });
  await reader.thoughts(3);
});

test('双栏：接口失败自动重试，仍失败时可以手动重新加载', async ({ open }) => {
  let broken = true;
  const reader = await open({ ...book, api: { search: () => (broken ? { status: 500, body: {} } : undefined) } });
  await reader.openPanel();
  await expect(reader.panel.getByText('加载失败')).toBeVisible({ timeout: 15000 });
  broken = false;
  await reader.panel.getByRole('button', { name: '重新加载' }).click();
  await reader.thoughts(3);
});

test('双栏：没有文字的页面给出说明', async ({ open }) => {
  const reader = await open({ ...book, linesPerPage: 0 });
  await reader.openPanel();
  await expect(origin(reader)).toContainText('这一页文字太少', { timeout: 6000 });
  const { page } = (await reader.status()).thoughts.imported;
  expect(page).toMatchObject({ reader: true, used: 0, glyphs: 0 });
});

test('双栏：普通书完全交给微信读书，不记录画布也不请求', async ({ open }) => {
  const reader = await open({ horizontal: true, store: library });
  await reader.openPanel();
  await expect(reader.panel.getByText('双栏模式由微信读书提供')).toBeVisible();
  await expect(reader.panel.getByRole('switch', { name: '书友想法' })).toBeHidden();
  await expect(origin(reader)).toBeHidden();
  expect(await reader.page.locator('.wrp-thoughts').count()).toBe(0);
  expect(reader.calls.search).toEqual([]);
  expect(reader.calls.underlines).toEqual([]);
});

for (const topBarInside of [false, true]) {
  test(`双栏：顶栏与按钮所在的底色一致，正文仍是单独的纸面（顶栏在容器${topBarInside ? '内' : '外'}）`, async ({ open }) => {
    for (const themeId of ['parchment', 'pine_dark']) {
      const reader = await open({ ...book, topBarInside, settings: { themeId, followDayNight: false } });
      await reader.thoughts(3);
      const color = (/** @type {string} */ s) => reader.page.locator(s).first().evaluate((el) => getComputedStyle(el).backgroundColor);
      const desk = await color('body');
      expect(await color('.readerTopBar')).toBe(desk);
      expect(await color('.readerChapterContent')).not.toBe(desk);
      const border = await reader.page.locator('.readerTopBar').evaluate((el) => getComputedStyle(el).borderBottomColor);
      expect(border).toBe('rgba(0, 0, 0, 0)');
      // 顶栏整条，以及它与正文之间，都是同一种颜色
      const shot = await reader.page.screenshot({ clip: { x: 0, y: 0, width: 1440, height: 72 } });
      const same = await reader.page.evaluate(async ([data, want]) => {
        const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
        const context = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height }).getContext('2d');
        context.drawImage(image, 0, 0);
        const at = (/** @type {number} */ x, /** @type {number} */ y) => `rgb(${[...context.getImageData(x, y, 1, 1).data].slice(0, 3).join(', ')})`;
        return [[4, 4], [100, 60], [720, 20], [720, 71], [1350, 68], [1436, 40]].filter(([x, y]) => at(x, y) !== want);
      }, [shot.toString('base64'), desk]);
      expect(same).toEqual([]);
      await reader.page.close();
    }
  });
}

test('滚动模式的顶栏仍与正文一致', async ({ open }) => {
  const reader = await open();
  await reader.thoughts(4);
  const color = (/** @type {string} */ s) => reader.page.locator(s).evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(await color('.readerTopBar')).toBe('rgba(245, 239, 224, 0.96)');
  expect(await color('.app_content')).toBe('rgb(245, 239, 224)');
});

test.describe('高分屏与较窄的窗口', () => {
  test.use({ deviceScaleFactor: 2, viewport: { width: 1300, height: 860 } });
  test('双栏：虚线位置仍然准确', async ({ open }) => {
    const reader = await open({ ...book, paint: PAINTS[1] });
    await reader.thoughts(3);
    await expectUnderlined(reader, first.slice(0, 10));
    await expectUnderlined(reader, '奇怪而高的天空');
  });
});
