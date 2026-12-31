import { chapters } from '../fixture/book.js';
import { importedBook, library } from '../fixture/imported.js';
import { BOOK_IMPORTED, expect, reader as readerUrl, test } from './helpers.js';

const url = readerUrl(BOOK_IMPORTED);
const KEY = 'wr_style_thoughts_books_v1';
const origin = (reader) => reader.panel.locator('.origin');

/** 某处文字在本章里的位置 @param {string} text */
const rangeOf = (text, uid = 1) => {
  const start = (chapters[uid].title + chapters[uid].paragraphs.join('')).indexOf(text);
  return `${start}-${start + text.length}`;
};

test('导入的书：按正文找到书城里的同一本，划线落在对应的文字上', async ({ open }) => {
  const reader = await open({ ...importedBook, url });
  await reader.thoughts(4);
  const [first, , third] = chapters[1].paragraphs;

  await reader.clickThought(rangeOf(first));
  await expect(reader.page.getByText('示例书友甲')).toBeVisible();
  const shown = await reader.fixture((f) => {
    const { range, objs, hasMore, totalCount } = f.shown[0];
    return { range, hasMore, totalCount, text: objs.map((o) => o.text).join(''), uid: objs[0].chapterUid };
  });
  // 交给原生面板的是导入书里的位置，在这里写想法才会落在正确的地方
  expect(shown).toEqual({ range: rangeOf(first), hasMore: 0, totalCount: 2, text: first, uid: 1 });

  // 两个版本有一处文字不同，仍能对上
  await reader.clickThought(rangeOf(third.slice(0, 25)));
  await expect.poll(() => reader.fixture((f) => f.shown.at(-1).objs.map((o) => o.text).join(''))).toBe(third.slice(0, 25));
  expect((await reader.status()).errors).toEqual([]);
});

test('面板说明想法来自哪一本，结果记在本机', async ({ open }) => {
  const reader = await open({ ...importedBook, url });
  await reader.thoughts(4);
  await reader.openPanel();
  await expect(reader.panel.getByText('本章 4 处')).toBeVisible();
  await expect(origin(reader)).toContainText('《野草（鲁迅经典）》');
  await expect(origin(reader)).toContainText('按正文匹配');
  const saved = await reader.page.evaluate((key) => JSON.parse(localStorage.getItem(key)), KEY);
  expect(saved).toEqual([[importedBook.bookId, { id: '100', title: '野草（鲁迅经典）', author: '鲁迅', manual: false }]]);

  // 换章直接沿用，不再找书；翻回来不重复请求
  const before = reader.calls.search.length;
  await reader.page.evaluate(() => { /** @type {any} */ (window).__fixture.reader.goChapter(2); });
  await reader.thoughts(1);
  expect(reader.calls.search.slice(before)).not.toContain('野草');
  const { reviews, search } = { ...reader.calls, search: reader.calls.search.length };
  await reader.page.evaluate(() => { /** @type {any} */ (window).__fixture.reader.goChapter(1); });
  await reader.thoughts(4);
  expect([reader.calls.reviews, reader.calls.search.length]).toEqual([reviews, search]);
});

test('微信读书已经给出想法时直接使用', async ({ open }) => {
  const reader = await open({ ...importedBook, url, api: { underlines: () => ({ underlines: [{ range: '2-34' }, { range: '40-50' }] }) } });
  await reader.thoughts(2);
  expect(reader.calls.search).toEqual([]);
  await reader.clickThought('2-34');
  await expect.poll(() => reader.fixture((f) => f.shown[0]?.range)).toBe('2-34');
  await reader.openPanel();
  await expect(origin(reader)).toContainText('微信读书直接提供');
});

test('手动更换、关闭与恢复自动匹配', async ({ open }) => {
  const second = { ...library[1], id: '101', title: '鲁迅全集', popularity: 1, chapters: { 3: { ...library[1].chapters[7], marks: [{ text: '奇怪而高的天空' }, { text: chapters[1].paragraphs[0] }] } } };
  const reader = await open({ ...importedBook, url, store: [...library, second] });
  await reader.thoughts(4);
  await reader.openPanel();
  await origin(reader).getByRole('button', { name: '更换' }).click();
  const input = origin(reader).getByRole('searchbox');
  await expect(input).toHaveValue('野草');
  await expect(origin(reader).locator('.books button').first()).toBeVisible();
  await input.fill('鲁迅全集');
  await input.press('Enter');
  await origin(reader).getByRole('button', { name: /鲁迅全集/ }).click();
  await reader.thoughts(2);
  await expect(origin(reader)).toContainText('《鲁迅全集》');
  await expect(origin(reader).locator('.picker')).toBeHidden();

  await origin(reader).getByRole('button', { name: '更换' }).click();
  await origin(reader).getByRole('button', { name: '不显示这本书的想法' }).click();
  await reader.thoughts(0);
  await expect(origin(reader)).toContainText('已关闭这本书的想法');

  await origin(reader).getByRole('button', { name: '更换' }).click();
  await origin(reader).getByRole('button', { name: '自动匹配' }).click();
  await reader.thoughts(4);
  await expect(origin(reader)).toContainText('《野草（鲁迅经典）》');
});

test('书城里没有这本书：说明原因，可以手动搜索', async ({ open }) => {
  const reader = await open({ ...importedBook, url, store: [library[0]] });
  await reader.openPanel();
  await expect(origin(reader)).toContainText('书城里没有找到同一本书');
  await expect(reader.panel.getByText('本章还没有想法')).toHaveCount(0);
  await origin(reader).getByRole('button', { name: '更换' }).click();
  await origin(reader).getByRole('searchbox').fill('不存在的书');
  await origin(reader).getByRole('button', { name: '搜索', exact: true }).click();
  await expect(origin(reader)).toContainText('没有找到，换个书名试试');
});

for (const horizontal of [false, true]) {
  test(`没有阅读权限的章节也能显示：${horizontal ? '双栏' : '滚动'}`, async ({ open }) => {
    const reader = await open({ ...importedBook, url, horizontal, locked: [7, 8] });
    await reader.thoughts(horizontal ? 3 : 4);
    expect((await reader.status()).errors).toEqual([]);
  });
}

test('再次打开时直接显示，接口全部不可用也一样', async ({ open }) => {
  let isDown = false;
  const fail = () => (isDown ? { status: 500, body: {} } : undefined);
  const reader = await open({ ...importedBook, url, api: { underlines: fail, reviews: fail, search: fail, marks: fail } });
  await reader.thoughts(4);
  await reader.page.waitForTimeout(300);
  isDown = true;
  await reader.page.reload();
  await reader.thoughts(4);
  await reader.openPanel();
  await expect(origin(reader)).toContainText('《野草（鲁迅经典）》');
});

test('先画出热门划线，其余的随后补上', async ({ open }) => {
  /** @type {() => void} */
  let release = () => {};
  const gate = new Promise((resolve) => (release = () => resolve(undefined)));
  const [other, book] = library;
  const mixed = { ...book, chapters: { ...book.chapters, 7: { ...book.chapters[7], marks: book.chapters[7].marks.map((mark, i) => ({ ...mark, hot: i !== 1 && i !== 3 })) } } };
  const reader = await open({ ...importedBook, url, store: [other, mixed], api: { search: async (_, query) => void (query.bookId && (await gate)) } });
  await reader.thoughts(2);
  release();
  await reader.thoughts(4);
});

test('边取边画：没取完时已能看到前面的划线，关闭再打开后接着取', async ({ open }) => {
  /** @type {() => void} */
  let release = () => {};
  const gate = new Promise((resolve) => (release = () => resolve(undefined)));
  let batches = 0;
  const reader = await open({
    ...importedBook, url, batchLimit: 1, withoutHotMarks: true,
    api: { reviews: async () => (++batches > 2 ? void (await gate) : undefined) },
  });
  await reader.thoughts(2);
  await reader.openPanel();
  await expect(origin(reader)).toContainText('正在核对划线 2 / 4');
  const toggle = reader.panel.getByRole('switch', { name: '书友想法' });
  await toggle.click();
  await reader.thoughts(0);
  await expect(origin(reader)).toBeHidden();
  release();
  await toggle.click();
  await reader.thoughts(4);
  await expect(origin(reader)).toContainText('按正文匹配');
});

test('改变宽度重新排版后，划线仍在原来的文字上', async ({ open }) => {
  const reader = await open({ ...importedBook, url });
  await reader.thoughts(4);
  const line = reader.page.locator('.wrp-thoughts path');
  const before = await line.getAttribute('d');
  const calls = reader.calls.reviews;
  await reader.openPanel();
  await reader.panel.locator('label', { hasText: '800' }).click();
  await expect.poll(() => line.getAttribute('d')).not.toBe(before);
  await reader.thoughts(4);
  expect(reader.calls.reviews).toBe(calls);
  await reader.page.keyboard.press('Escape');
  await reader.clickThought(rangeOf('奇怪而高的天空'));
  await expect.poll(() => reader.fixture((f) => f.shown.at(-1)?.objs.map((o) => o.text).join(''))).toBe('奇怪而高的天空');
});

test('接口偶发失败自动重试；一直失败时可以手动重新加载', async ({ open }) => {
  let broken = true;
  const reader = await open({ ...importedBook, url, api: { search: () => (broken ? { status: 500, body: {} } : undefined) } });
  await reader.openPanel();
  await expect(reader.panel.getByText('加载失败')).toBeVisible({ timeout: 15000 });
  broken = false;
  await reader.panel.getByRole('button', { name: '重新加载' }).click();
  await reader.thoughts(4);
});

test('原生面板不可用时，用自带浮层显示', async ({ open }) => {
  const reader = await open({ ...importedBook, url, hideModules: true });
  await reader.thoughts(4);
  await reader.clickThought(rangeOf(chapters[1].paragraphs[0]));
  await expect(reader.drawer).toContainText('示例书友甲');
  await expect(reader.drawer.locator('blockquote')).toContainText('在我的后园');
});

test('诊断信息不含书名与正文', async ({ open }) => {
  const imported = await open({ ...importedBook, url });
  await imported.thoughts(4);
  const { thoughts } = await imported.status();
  expect(thoughts).toMatchObject({ phase: 'ready', count: 4, imported: { kind: 'matched', direct: 0, quotes: 4, chapters: 1 } });
  expect(JSON.stringify(thoughts)).not.toMatch(/[\u4e00-\u9fff]/);
});

test('普通书不出现「对应书目」，也不发起搜索', async ({ open }) => {
  const reader = await open({ store: library });
  await reader.thoughts(4);
  await reader.openPanel();
  await expect(origin(reader)).toBeHidden();
  expect(reader.calls.search).toEqual([]);
  expect((await reader.status()).thoughts).toEqual({ phase: 'ready', count: 4 });
});

test('网址含字母 g 的书换章时不会整体重建', async ({ open }) => {
  const reader = await open({ ...importedBook, url });
  await reader.thoughts(4);
  await reader.openPanel();
  await reader.page.evaluate((next) => history.replaceState({}, '', next), readerUrl(BOOK_IMPORTED, 2));
  await reader.page.evaluate(() => { /** @type {any} */ (window).__fixture.reader.currentChapter = { chapterUid: 2 }; });
  await expect(reader.panel).toBeVisible();
});
