import assert from 'node:assert/strict';
import { test } from 'node:test';
import { locateAtEdges } from '../../src/match/locate.js';
import { createArchive } from '../../src/match/archive.js';
import { createMatcher, createTrail } from '../../src/match/matcher.js';
import { createVault } from '../../src/match/vault.js';
import { indexText, normalize } from '../../src/match/text.js';
import { bookIdFromPath } from '../../src/reader/book-id.js';
import { arrange, rectsOfObjs } from '../../src/reader/page-text.js';

test('从网址读出书籍编号：数字、分段数字与文字编号', () => {
  // 前三个取自真实网址
  assert.equal(bookIdFromPath('/web/reader/ce032b305a9bc1ce0b0dd2akf4b32ef025ef4b9ec30acd6'), '695233');
  assert.equal(bookIdFromPath('/web/reader/51f32ab0813ab9f13g017703'), '3300144837');
  assert.equal(bookIdFromPath('/web/reader/c2f320f071935f63c2f1313'), '26435427');
  const hex = Buffer.from('CB_7ZE2uC2tpC4r6of6okE7DDuH').toString('hex');
  assert.equal(bookIdFromPath(`/web/reader/abc42de${hex.length.toString(16)}${hex}123k456`), 'CB_7ZE2uC2tpC4r6of6okE7DDuH');
  for (const path of ['/web/shelf', '/web/reader/', '/web/reader/abc', '/web/reader/zzzzzzzzzzzz', '/web/reader/abc42de38ff', '/web/reader/abc92de0212']) {
    assert.equal(bookIdFromPath(path), '', path);
  }
});

/** 把几行文字排成字形 @param {string[]} lines @param {number} left @param {number} [top] */
const column = (lines, left, top = 100) =>
  lines.flatMap((line, row) => [...line].map((text, i) => ({ text, x: left + i * 20, y: top + row * 36, w: 20, h: 18 })));
const read = (/** @type {any[]} */ objs) => objs.map((o) => o.text).join('');

test('还原阅读顺序：先左页后右页，与绘制先后无关', () => {
  const left = column(['左页第一行文字', '左页第二行文字'], 100);
  const right = column(['右页第一行文字', '右页第二行文字'], 700);
  for (const glyphs of [[...left, ...right], [...right, ...left]]) {
    assert.equal(read(arrange(glyphs, 640)).replaceAll('\n', ''), '左页第一行文字左页第二行文字右页第一行文字右页第二行文字');
  }
});

test('还原阅读顺序：标题与正文分开画，窗口窄时只有一栏', () => {
  const title = column(['标题'], 100, 40);
  const body = column(['正文写得比较长一直跨过中线的一行文字而且还要更长一些才行', '第二行'], 100);
  assert.equal(read(arrange([...body, ...title], 400)).replaceAll('\n', ''), '标题正文写得比较长一直跨过中线的一行文字而且还要更长一些才行第二行');
});

test('没有写满的行视为段落结束，右对齐的落款另起一行', () => {
  const lines = column(['写满了的一行文字', '没写满', '下一段开头的文字'], 100);
  const signature = column(['落款'], 220, 100 + 3 * 36);
  const objs = arrange([...lines, ...signature], 640);
  assert.equal(read(objs), '写满了的一行文字没写满\n下一段开头的文字落款');
  assert.equal(new Set(objs.filter((o) => o.line !== undefined).map((o) => o.line)).size, 4);
});

test('西文按空隙补回空格，汉字之间的空隙不算', () => {
  const glyphs = [...'To be'].filter((c) => c !== ' ').map((text, i) => ({ text, x: 100 + i * 10 + (i > 1 ? 6 : 0), y: 100, w: 10, h: 18 }));
  assert.equal(read(arrange(glyphs, 640)), 'To be');
  const han = [...'两端对齐'].map((text, i) => ({ text, x: 100 + i * 25, y: 100, w: 20, h: 18 }));
  assert.equal(read(arrange(han, 640)), '两端对齐');
});

test('上标与正文同一行', () => {
  const objs = arrange(
    [
      { text: '甲', x: 100, y: 100, w: 20, h: 18 },
      { text: '1', x: 120, y: 98, w: 6, h: 8 },
      { text: '乙', x: 128, y: 100, w: 20, h: 18 },
    ],
    640
  );
  assert.deepEqual(objs.map((o) => o.line), [0, 0, 0]);
});

test('矩形：每行一个，坐标相对容器，下沿低于文字', () => {
  const objs = arrange(column(['第一行文字', '第二行文字'], 100), 640);
  const rects = rectsOfObjs(objs.slice(3, 7), { left: 50, top: 60 });
  assert.deepEqual(rects.map((r) => [r.x, r.y, r.w]), [[110, 40, 40], [50, 76, 40]]);
  assert.ok(rects.every((r) => r.h > 18 && r.h < 26));
  assert.deepEqual(rectsOfObjs([{ text: '\n' }], { left: 0, top: 0 }), []);
});

const quote = (/** @type {string} */ text, start = 0) => ({ bookId: 'b', chapterUid: 1, start, end: start + text.length, text });

test('跨页的句子：露在首尾的部分也能找到，太短的不算', () => {
  const page = normalize('结束于这一页开头的句子。中间的内容。从这一页末尾开始的句子');
  const at = (/** @type {string} */ text) => locateAtEdges(page, [quote(text)]).map(({ from, to }) => page.slice(from, to));
  assert.deepEqual(at('这句话从上一页开始，结束于这一页开头的句子。'), ['结束于这一页开头的句子']);
  assert.deepEqual(at('从这一页末尾开始的句子，到下一页才结束。'), ['从这一页末尾开始的句子']);
  assert.deepEqual(at('完全无关的一句话，结尾也有句子'), []);
  assert.deepEqual(at(`前面还有很多。${page}后面也还有很多。`), [page]);
});

/** @param {string[]} paragraphs */
const pageOf = (paragraphs) => indexText([...paragraphs.join('\n')].map((text) => ({ text })));

/** 两章各 200 句，每句都是一处划线 @param {{ hot?: number, locked?: boolean, noSearch?: boolean }} [options] hot 每隔几句有一处热门划线 */
function twoChapters({ hot = 0, locked = false, noSearch = false } = {}) {
  /** @type {string[]} */
  const calls = [];
  const word = (/** @type {number} */ n) => `第${[...String(n)].map((d) => '零一二三四五六七八九'[+d]).join('')}句`;
  const sentences = (/** @type {number} */ uid) => Array.from({ length: 200 }, (_, i) => `这是${uid === 1 ? '甲' : '乙'}章${word(i)}各不相同的一段文字内容。`);
  /** @type {Record<number, string>} */
  const html = { 1: sentences(1).join('<p>'), 2: sentences(2).join('<p>') };
  const at = (/** @type {number} */ uid, /** @type {string} */ text) => ({ start: html[uid].indexOf(text), end: html[uid].indexOf(text) + text.length });
  const places = (/** @type {string} */ text) => [1, 2].flatMap((uid) => (html[uid].includes(text) ? [{ chapterUid: uid, offset: html[uid].indexOf(text) }] : []));
  const library = /** @type {any} */ ({
    hotMarks: async (/** @type {string} */ bookId) => {
      calls.push('marks');
      return hot ? [1, 2].flatMap((uid) => sentences(uid).filter((_, i) => i % hot === 0).map((text) => ({ bookId, chapterUid: uid, ...at(uid, text), text, count: 1 }))) : [];
    },
    toc: async () => [{ uid: 1, title: '第一章 甲部', words: 4000 }, { uid: 2, title: '第二章 乙部', words: 4000 }],
    searchStore: async () => [],
    findInBook: async (/** @type {string} */ _, /** @type {string} */ text) => {
      calls.push('find');
      if (noSearch) throw new Error('errCode -1');
      return { places: locked ? [] : places(text), total: places(text).length };
    },
    underlines: async (/** @type {string} */ _, /** @type {number} */ uid) => {
      calls.push('underlines');
      return sentences(uid).map((text) => ({ ...at(uid, text), count: 1 }));
    },
    quotes: async (/** @type {string} */ bookId, /** @type {number} */ chapterUid, /** @type {any[]} */ items) => {
      calls.push('quotes');
      return { quotes: items.map((u) => ({ bookId, chapterUid, ...u, text: html[chapterUid].slice(u.start, u.end) })), missing: [] };
    },
  });
  const vault = createVault(null);
  const matcher = createMatcher({ library, vault, archive: createArchive({ library, vault }) });
  const { signal } = new AbortController();
  const trail = createTrail();
  const placeOf = (/** @type {string} */ heading) => ({ heading, order: null, focus: 0, isPage: true, trail });
  const load = async (/** @type {any} */ page, heading = '') => {
    const spot = await matcher.findSpot('b', page, placeOf(heading), signal);
    return { ...(await matcher.collect('b', page, spot, placeOf(heading), signal, () => {})), isInBook: spot.isInBook };
  };
  const peek = (/** @type {any} */ page) => matcher.peek('b', page, placeOf(''));
  return { calls, sentences, load, peek };
}

test('按屏匹配：只取附近的划线，跨章同屏，翻回来不再请求', async () => {
  const { calls, sentences, load, peek } = twoChapters({ hot: 7 });
  const spread = pageOf([...sentences(1).slice(-8), ...sentences(2).slice(0, 8)]);
  const first = await load(spread);
  assert.deepEqual(new Set(first.anchors.map((a) => a.chapterUid)), new Set([1, 2]));
  const texts = new Set(first.quotes.map((q) => q.text));
  for (const text of [...sentences(1).slice(-8), ...sentences(2).slice(0, 8)]) assert.ok(texts.has(text), text);
  assert.ok(first.quotes.length < 200, `只取附近的，实际 ${first.quotes.length}`);

  // 下一屏：已有的先用上，只补缺的
  calls.length = 0;
  const next = pageOf(sentences(2).slice(8, 24));
  assert.ok(peek(next).quotes.length > 0);
  await load(next);
  assert.ok(!calls.includes('underlines') && !calls.includes('marks'));

  calls.length = 0;
  const again = await load(spread);
  assert.deepEqual(calls, []);
  assert.ok(again.quotes.length >= first.quotes.length);
});

test('按屏匹配：没有热门划线、也没有阅读权限时，靠章节标题与上一屏的位置', async () => {
  const { sentences, load } = twoChapters({ locked: true });
  const lines = sentences(1).slice(3, 16);
  const byTitle = await load(pageOf(lines), '甲部');
  assert.ok(lines.every((text) => byTitle.quotes.some((q) => q.text === text)));
  const following = sentences(1).slice(16, 30);
  const byTrail = await load(pageOf(following));
  assert.ok(following.every((text) => byTrail.quotes.some((q) => q.text === text)));
});

test('按屏匹配：接口不通时抛出，书里没有时说明没有', async () => {
  await assert.rejects(twoChapters({ noSearch: true }).load(pageOf(['这一屏里有一段足够长的文字可以用来查找它的位置。'])), /errCode/);
  const absent = await twoChapters().load(pageOf(['这一屏里有一段足够长的文字，可是那本书里并没有收录。']));
  assert.deepEqual([absent.isInBook, absent.quotes.length], [false, 0]);
});
