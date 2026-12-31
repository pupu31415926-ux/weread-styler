import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { createBindings } from '../../src/match/bindings.js';
import { createImportedThoughts } from '../../src/match/imported.js';
import { createLibrary } from '../../src/match/library.js';
import { locateAtEdges, locateQuotes } from '../../src/match/locate.js';
import { indexText, normalize } from '../../src/match/text.js';
import { createVault } from '../../src/match/vault.js';
import { createStore } from '../fixture/store.js';

/**
 * 成功率：同一本书以各种样子导入，逐章、逐屏打开，看有多少章能显示出想法，有没有标错。
 * 正文随机生成，每次相同。书城里另有同名的改写本、少有人读的另一版，以及没有阅读权限的章节。
 */

/** @param {number} seed */
function random(seed) {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 每两个字一组：简体、繁体 */
const PAIRS = '国國说說时時东東门門见見车車马馬书書风風鸟鳥语語长長红紅绿綠树樹园園听聽开開关關观觀灯燈楼樓桥橋';
const SAME = '的一是不了在人有我他这中大来上个到地出你下得生自后作里用道行所然家种事成方多去法学如都同现当没动面起看定天分还进好小部其些主样理心本前但因只从想实日军者意无力它与把机十民第公此已工使情明性知全三又点正业外将两高间由问最重并物手应战向头文体政美相';
const toTraditional = new Map(Array.from({ length: PAIRS.length / 2 }, (_, i) => [PAIRS[i * 2], PAIRS[i * 2 + 1]]));
const ALPHABET = [...toTraditional.keys(), ...SAME];

/** @param {number} seed @param {number} count */
function writeBook(seed, count) {
  const next = random(seed);
  const pick = (/** @type {number} */ n) => Math.floor(next() * n);
  const phrase = () => Array.from({ length: 4 + pick(12) }, () => ALPHABET[pick(ALPHABET.length)]).join('');
  return Array.from({ length: count }, (_, i) => ({
    title: `第${i + 1}章 ${phrase().slice(0, 4)}`,
    paragraphs: Array.from({ length: 14 }, () => Array.from({ length: 1 + pick(4) }, () => `${phrase()}，${phrase()}。`).join('')),
  }));
}

const CHAPTERS = 16;
const FIRST_UID = 30;
const text = writeBook(1, CHAPTERS);

/** @param {{ paragraphs: string[] }[]} chapters @param {number} every 每隔几句有一处划线 @returns {Record<number, any>} */
const publish = (chapters, every) =>
  Object.fromEntries(
    chapters.map((chapter, i) => {
      const sentences = chapter.paragraphs.flatMap((p) => p.match(/[^。]+。/g) ?? []);
      // 每三章有一章没有热门划线
      return [FIRST_UID + i, { ...chapter, marks: sentences.filter((_, n) => n % every === 0).map((s, n) => ({ text: s, hot: i % 3 !== 2 && n % 3 === 0 })) }];
    })
  );
const books = [
  { id: '1', title: '长夜行', author: '某甲', popularity: 9000, chapters: publish(text, 4) },
  { id: '2', title: '长夜行（青少版）', author: '某甲', popularity: 20000, chapters: publish(writeBook(2, 6), 4) },
  { id: '3', title: '长夜行（某某版）', author: '某甲', popularity: 5, chapters: publish(text, 40) },
];

/** @typedef {{ title: string, paragraphs: string[] }[]} Chapters */
/** @param {(char: string, next: () => number) => string} change @returns {(chapters: Chapters) => Chapters} */
const eachChar = (change) => (chapters) => {
  const next = random(7);
  return chapters.map((c) => ({ ...c, paragraphs: c.paragraphs.map((p) => [...p].map((char) => change(char, next)).join('')) }));
};
/** @type {Record<string, { make?: (chapters: Chapters) => Chapters, title?: string }>} */
const VARIANTS = {
  原样: {},
  标点与换行不同: { make: (chapters) => chapters.map((c) => ({ ...c, paragraphs: c.paragraphs.flatMap((p) => p.replaceAll('，', ',').replaceAll('。', '」').match(/.{1,30}/gs) ?? []) })) },
  '百分之二的错字': { make: eachChar((char, next) => (/[，。]/.test(char) || next() > 0.02 ? char : ALPHABET[Math.floor(next() * ALPHABET.length)])) },
  繁体: { make: eachChar((char) => toTraditional.get(char) ?? char) },
  带注释号: { make: eachChar((char, next) => (char === '。' && next() < 0.4 ? `[${Math.floor(next() * 60) + 1}]${char}` : char)) },
  三章合成一章: { make: (chapters) => Array.from({ length: Math.ceil(chapters.length / 3) }, (_, i) => ({ title: `第${i + 1}部分`, paragraphs: chapters.slice(i * 3, i * 3 + 3).flatMap((c) => [c.title, ...c.paragraphs]) })) },
  书名完全不同: { title: '下载001' },
  文件名很乱: { title: '[www.example.com]《长夜行》(精校版)作者：某甲_z-library.epub' },
};

const nativeFetch = globalThis.fetch;
/** @type {ReturnType<typeof createStore>} */
let store;
beforeEach(() => {
  globalThis.fetch = /** @type {any} */ (async (/** @type {string} */ url, /** @type {any} */ init = {}) => {
    const { pathname, searchParams } = new URL(url, 'https://weread.qq.com');
    const query = Object.fromEntries(searchParams);
    const body = init.body && JSON.parse(init.body);
    /** @type {Record<string, () => unknown>} */
    const routes = {
      '/web/search/global': () => store.search(query.keyword),
      '/web/book/search': () => store.searchInBook(query.bookId, query.keyword),
      '/web/book/bestbookmarks': () => store.hotMarks(query.bookId),
      '/web/book/chapterInfos': () => store.toc(body.bookIds[0]),
      '/web/book/underlines': () => store.underlines(query.bookId, query.chapterUid),
      '/web/book/readReviews': () => store.readReviews(body),
    };
    return new Response(JSON.stringify(routes[pathname]()), { headers: { 'content-type': 'application/json' } });
  });
});
afterEach(() => void (globalThis.fetch = nativeFetch));

/** @param {{ title: string, paragraphs: string[] }} chapter */
function layout({ title, paragraphs }) {
  let offset = 0;
  return [title, ...paragraphs].flatMap((p) => ((offset += 9), [...p].map((char) => ({ text: char, offset: offset++ }))));
}

/** 打开一章或其中一屏，返回应有、放对、放错的数量 @param {any} chapter @param {number} order @param {string} title @param {boolean} isPage */
async function openChapter(chapter, order, title, isPage) {
  const imported = createImportedThoughts({ library: createLibrary(), bindings: createBindings(null), vault: createVault(null) });
  const all = layout(chapter);
  const objs = isPage ? all.slice(Math.floor(all.length * 0.3), Math.floor(all.length * 0.3) + 420) : all;
  const request = { bookId: 'CB_x', chapterUid: order, title, author: '', chapterTitle: chapter.title, objs };
  const { signal } = new AbortController();
  const source = await (isPage ? imported.loadPage(request, signal, () => {}) : imported.load({ ...request, focus: 0 }, signal, () => {}));
  const index = indexText(objs);
  const expected = Object.values(books[0].chapters).flatMap((c) => c.marks).filter((m) => index.text.includes(normalize(m.text))).length;
  if (source.kind !== 'matched') return { expected, right: 0, wrong: 0 };
  const located = locateQuotes(index.text, source.quotes, source.anchors);
  if (isPage) located.push(...locateAtEdges(index.text, source.quotes.filter((q) => !located.some((l) => l.quote === q))));
  let wrong = 0;
  for (const { quote, from, to } of located) {
    const [local, key] = [index.text.slice(from, to), normalize(quote.text)];
    const same = [...local].filter((char) => key.includes(char)).length / local.length;
    if (same < 0.75) wrong++;
  }
  return { expected, right: located.length - wrong, wrong };
}

for (const [name, { make = (c) => c, title = '长夜行' }] of Object.entries(VARIANTS)) {
  test(`成功率：${name}`, async () => {
    const chapters = make(text);
    for (const isLocked of [false, true]) {
      store = createStore(books, { locked: isLocked ? Array.from({ length: CHAPTERS - 2 }, (_, i) => FIRST_UID + 2 + i) : [] });
      for (const isPage of [false, true]) {
        const label = `${isLocked ? '没有' : '有'}阅读权限，${isPage ? '双栏' : '滚动'}`;
        let shown = 0;
        let total = 0;
        for (const [i, chapter] of chapters.entries()) {
          const { expected, right, wrong } = await openChapter(chapter, i, title, isPage);
          assert.equal(wrong, 0, `${label}：第 ${i} 章标错 ${wrong} 处`);
          if (!expected) continue;
          total++;
          if (right >= expected * 0.6) shown++;
        }
        assert.ok(total >= chapters.length * 0.7, `${label}：样本太少`);
        assert.ok(shown >= total * 0.95, `${label}：${shown} / ${total} 章`);
      }
    }
  });
}

test('成功率：书城里没有这本书时，一处也不显示', async () => {
  store = createStore([books[1]]);
  for (const isPage of [false, true]) {
    for (const [i, chapter] of text.entries()) assert.deepEqual((await openChapter(chapter, i, '长夜行', isPage)).right, 0);
  }
});
