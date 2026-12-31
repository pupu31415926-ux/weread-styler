import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { createBindings } from '../../src/match/bindings.js';
import { createImportedThoughts } from '../../src/match/imported.js';
import { createVault } from '../../src/match/vault.js';
import { createLibrary } from '../../src/match/library.js';
import { chapters } from '../fixture/book.js';
import { createStore } from '../fixture/store.js';

const [first, second, third, fourth] = chapters[1].paragraphs;
const LONG = '这上面的夜的天空，奇怪而高，我生平没有见过这样的奇怪而高的天空。';

/** @param {boolean} [hot] 划线够不够热门；不够的只能逐处去问原文 */
const wildGrass = (hot = true) => ({
  id: '100',
  title: '野草（鲁迅经典）',
  author: '鲁迅',
  popularity: 5000,
  chapters: {
    7: {
      title: '秋夜',
      paragraphs: chapters[1].paragraphs,
      marks: [first, LONG, second.slice(-20), third.slice(0, 24), fourth.slice(0, 30)].map((text) => ({ text, hot })),
    },
    8: { title: '雪', paragraphs: chapters[2].paragraphs, marks: [{ text: chapters[2].paragraphs[1].slice(0, 15), hot }] },
  },
});

const layout = (/** @type {string[]} */ paragraphs) => {
  let offset = 0;
  return paragraphs.flatMap((p) => ((offset += 9), [...p].map((text) => ({ text, offset: offset++ }))));
};
const chapter = (over = {}) => ({
  bookId: 'CB_abc', chapterUid: 3, title: '野草.epub', author: '', objs: layout(['一 秋夜', ...chapters[1].paragraphs]), focus: 0, ...over,
});
const signal = () => new AbortController().signal;

/** @type {{ path: string, query: Record<string, string>, body: any }[]} */
let calls = [];
/** @type {(call: { path: string, query: Record<string, string>, body: any }) => any} */
let respond;
const nativeFetch = globalThis.fetch;

beforeEach(() => {
  calls = [];
  globalThis.fetch = /** @type {any} */ (async (/** @type {string} */ url, /** @type {any} */ init = {}) => {
    const { pathname, searchParams } = new URL(url, 'https://weread.qq.com');
    const call = { path: pathname, query: Object.fromEntries(searchParams), body: init.body && JSON.parse(init.body) };
    calls.push(call);
    await new Promise((resolve) => setTimeout(resolve, 1));
    init.signal?.throwIfAborted();
    const data = respond(call);
    return new Response(JSON.stringify(data), { status: data?.status ?? 200, headers: { 'content-type': 'application/json' } });
  });
});
afterEach(() => void (globalThis.fetch = nativeFetch));

/** @param {ReturnType<typeof createStore>} store @param {(call: any) => any} [override] */
const serve = (store, override) => (/** @type {any} */ call) => {
  const custom = override?.(call);
  if (custom !== undefined) return custom;
  const { path, query, body } = call;
  if (path === '/web/search/global') return store.search(query.keyword);
  if (path === '/web/book/search') return store.searchInBook(query.bookId, query.keyword);
  if (path === '/web/book/bestbookmarks') return store.hotMarks(query.bookId);
  if (path === '/web/book/chapterInfos') return store.toc(body.bookIds[0]);
  if (path === '/web/book/underlines') return store.underlines(query.bookId, query.chapterUid);
  if (path === '/web/book/readReviews') return store.readReviews(body);
  return { status: 404 };
};
const setup = () => {
  const data = new Map();
  const storage = /** @type {any} */ ({ getItem: (/** @type {string} */ k) => data.get(k) ?? null, setItem: (/** @type {string} */ k, /** @type {string} */ v) => data.set(k, v) });
  const bindings = createBindings(storage);
  return { bindings, imported: createImportedThoughts({ library: createLibrary(), bindings, vault: createVault(null) }) };
};
const count = (/** @type {string} */ path) => calls.filter((c) => c.path === path).length;

test('微信读书直接给出结果时不再查找', async () => {
  respond = serve(createStore([wildGrass()]), ({ path, query }) => (path === '/web/book/underlines' && query.bookId === 'CB_abc' ? { underlines: [{ range: '5-9' }] } : undefined));
  const { imported } = setup();
  const source = await imported.load(chapter(), signal(), () => {});
  assert.deepEqual(source, { kind: 'direct', ranges: [{ start: 5, end: 9, count: 0 }] });
  assert.equal(calls.length, 1);
});

test('按正文找到同一本书、同一章，取回划线原文', async () => {
  const spinOff = { id: '200', title: '野草赏析', author: '某人', popularity: 9, chapters: { 1: { title: '秋夜赏析', paragraphs: [`原文写道：“${first}”这一句历来为人称道。`] } } };
  respond = serve(createStore([spinOff, wildGrass(false)]));
  const { imported, bindings } = setup();
  const progress = [];
  const source = await imported.load(chapter(), signal(), (s) => progress.push(s));
  assert.equal(source.kind, 'matched');
  assert.equal(source.book.id, '100');
  assert.equal(source.quotes.length, 5);
  assert.deepEqual(new Set(source.quotes.map((q) => q.chapterUid)), new Set([7]));
  assert.ok(source.anchors.length >= 2);
  assert.ok(progress.length >= 2 && progress[0].kind === 'matched' && progress[0].done === 0);
  assert.deepEqual(bindings.get('CB_abc'), { id: '100', title: '野草（鲁迅经典）', author: '鲁迅', manual: false });

  // 再次打开同一章不再请求；换一章时不必重新找书
  calls = [];
  await imported.load(chapter(), signal(), () => {});
  assert.equal(calls.length, 0);
  const next = await imported.load(chapter({ chapterUid: 4, objs: layout(['二 雪', ...chapters[2].paragraphs]) }), signal(), () => {});
  assert.equal(next.kind === 'matched' && next.quotes.length, 1);
  assert.equal(count('/web/search/global'), 0);
});

test('取过的划线与原文，滚动与双栏两种模式共用，重复的章节也不再问', async () => {
  respond = serve(createStore([wildGrass(false)]));
  const { imported } = setup();
  await imported.load(chapter(), signal(), () => {});
  calls = [];
  // 切到双栏模式：只需查这一屏在哪里
  const page = { bookId: 'CB_abc', chapterUid: 3, title: '野草.epub', author: '', objs: layout(chapters[1].paragraphs.slice(0, 3)) };
  const shown = await imported.loadPage(page, signal(), () => {});
  assert.equal(shown.kind === 'matched' && shown.quotes.length, 5);
  assert.equal(count('/web/book/readReviews'), 0);
  assert.equal(calls.filter((c) => c.path === '/web/book/underlines' && c.query.bookId === '100').length, 0);

  // 导入的另一章对应着书城版的同一章
  calls = [];
  const again = await imported.load(chapter({ chapterUid: 5 }), signal(), () => {});
  assert.equal(again.kind === 'matched' && again.quotes.length, 5);
  assert.deepEqual(again.kind === 'matched' && [again.done, again.total], [5, 5]);
  assert.equal(count('/web/book/readReviews'), 0);

  // 手动重新加载时全部重新取
  calls = [];
  imported.forget('CB_abc');
  await imported.load(chapter(), signal(), () => {});
  assert.ok(count('/web/book/readReviews') > 0);
});

test('书名被改过也能找到', async () => {
  respond = serve(createStore([wildGrass()]));
  const { imported } = setup();
  const source = await imported.load(chapter({ title: '下载001' }), signal(), () => {});
  assert.equal(source.kind, 'matched');
});

test('只有书名相同、正文对不上时不采用', async () => {
  const other = { id: '300', title: '野草', author: '别人', popularity: 1e6, chapters: { 1: { title: '一', paragraphs: ['完全不同的另一本书，只是名字恰好相同。'] } } };
  respond = serve(createStore([other]));
  const { imported, bindings } = setup();
  const searches = [];
  for (let i = 0; i < 16; i++) {
    calls = [];
    assert.deepEqual(await imported.load(chapter({ chapterUid: i }), signal(), () => {}), { kind: 'none', reason: 'notfound' });
    searches.push(count('/web/search/global') > 0);
  }
  assert.equal(bindings.get('CB_abc'), null);
  // 越往后越少打扰接口，但不会彻底放弃
  assert.deepEqual(searches.flatMap((yes, i) => (yes ? [i] : [])), [0, 1, 2, 4, 8]);
  imported.forget('CB_abc');
  await imported.load(chapter({ chapterUid: 9 }), signal(), () => {});
  assert.ok(count('/web/search/global') > 0);
});

test('手动选择、关闭与恢复自动', async () => {
  const copy = { ...wildGrass(), id: '101', title: '野草 朝花夕拾', popularity: 1 };
  respond = serve(createStore([wildGrass(), copy]));
  const { imported } = setup();
  imported.choose('CB_abc', { id: '101', title: '野草 朝花夕拾', author: '鲁迅' });
  const manual = await imported.load(chapter(), signal(), () => {});
  assert.equal(manual.kind === 'matched' && manual.book.id, '101');
  assert.equal(calls.filter((c) => c.query.bookId === 'CB_abc').length, 0, '手动指定后不再直接取');
  imported.choose('CB_abc', 'off');
  assert.deepEqual(await imported.load(chapter(), signal(), () => {}), { kind: 'none', reason: 'off' });
  imported.choose('CB_abc', 'auto');
  const auto = await imported.load(chapter(), signal(), () => {});
  assert.equal(auto.kind === 'matched' && auto.book.id, '100');
});

test('接口一次只答复一部分时自动减小批次，结果不缺', async () => {
  for (const batchLimit of [1, 2, 3]) {
    calls = [];
    respond = serve(createStore([wildGrass(false)], { batchLimit }));
    const source = await setup().imported.load(chapter(), signal(), () => {});
    assert.equal(source.kind === 'matched' && source.quotes.length, 5, `每次 ${batchLimit} 处`);
    assert.ok(count('/web/book/readReviews') <= 6);
  }
});

test('文字太少、没有对应章节、读不到正文', async () => {
  respond = serve(createStore([wildGrass()]));
  const { imported } = setup();
  assert.deepEqual(await imported.load(chapter({ objs: layout(['版权信息']) }), signal(), () => {}), { kind: 'none', reason: 'short' });
  assert.deepEqual(await imported.load(chapter({ objs: Array.from({ length: 80 }, () => ({})) }), signal(), () => {}), { kind: 'none', reason: 'unreadable' });
  imported.choose('CB_abc', { id: '100', title: '野草', author: '' });
  const foreword = layout(['译者为这个版本专门撰写的一篇序言，别的版本里都没有收录它的任何文字。', '写到这里才发现窗外已经下起了一场不大不小的雨来。']);
  assert.deepEqual(await imported.load(chapter({ objs: foreword }), signal(), () => {}), { kind: 'none', reason: 'chapter', book: { id: '100', title: '野草', author: '' } });
});

test('导入的一章只对应书城版一章的一部分时，不核对外面的划线', async () => {
  const filler = (/** @type {number} */ n) => Array.from({ length: 40 }, (_, i) => `第${n}部分第${i}段是书城版里额外的内容，导入的这一章并不包含它们。`);
  const big = wildGrass();
  const [a, b] = [filler(1), filler(2)];
  big.chapters = { 7: { title: '合并的一章', paragraphs: [...a, ...chapters[1].paragraphs, ...b], marks: [{ text: a[0] }, { text: b[39] }, ...big.chapters[7].marks] } };
  respond = serve(createStore([big]));
  const source = await setup().imported.load(chapter(), signal(), () => {});
  assert.equal(source.kind === 'matched' && source.total, 5);
});

test('中途离开后回来接着取', async () => {
  const store = createStore([wildGrass(false)], { batchLimit: 1 });
  respond = serve(store);
  const { imported } = setup();
  const controller = new AbortController();
  await assert.rejects(imported.load(chapter(), controller.signal, (s) => s.kind === 'matched' && s.done >= 2 && controller.abort()), { name: 'AbortError' });
  calls = [];
  const source = await imported.load(chapter(), signal(), () => {});
  assert.equal(source.kind === 'matched' && source.quotes.length, 5);
  assert.equal(new Set(source.quotes.map((q) => q.start)).size, 5, '没有重复');
  assert.ok(count('/web/book/readReviews') <= 4);
});

test('网络不通时抛出，交给控制器重试；取到一部分时先用这部分', async () => {
  respond = () => ({ status: 500 });
  await assert.rejects(setup().imported.load(chapter(), signal(), () => {}), /HTTP 500/);
  let answered = 0;
  respond = serve(createStore([wildGrass(false)], { batchLimit: 2 }), ({ path }) => (path === '/web/book/readReviews' && ++answered > 1 ? { status: 500 } : undefined));
  const source = await setup().imported.load(chapter(), signal(), () => {});
  assert.equal(source.kind === 'matched' && source.quotes.length, 2);
  assert.equal(source.kind === 'matched' && source.done === source.total, true);
});

test('打开一处想法：自动翻页，到上限为止；后面的页失败时保留已有的', async () => {
  const many = Array.from({ length: 200 }, (_, i) => ({ reviewId: `r${i}`, content: `想法 ${i}` }));
  const book = wildGrass();
  book.chapters[7].marks = [{ text: first, reviews: many }];
  const store = createStore([book]);
  respond = serve(store);
  const library = createLibrary();
  const [mark] = await library.underlines('100', 7, signal());
  const quote = { bookId: '100', chapterUid: 7, text: first, ...mark };
  const { pageReviews, totalCount } = await library.reviews(quote, signal());
  assert.deepEqual([pageReviews.length, totalCount, new Set(pageReviews.map((r) => r.reviewId)).size], [60, 200, 60]);
  let page = 0;
  respond = serve(store, () => (++page > 1 ? { status: 500 } : undefined));
  assert.equal((await library.reviews(quote, signal())).pageReviews.length, 30);
});

test('没有阅读权限的章节：书内搜索不给位置，仍能显示', async () => {
  for (const hot of [true, false]) {
    respond = serve(createStore([wildGrass(hot)], { locked: [7, 8] }));
    const source = await setup().imported.load(chapter({ chapterTitle: '秋夜' }), signal(), () => {});
    assert.equal(source.kind === 'matched' && source.quotes.length, 5, hot ? '有热门划线' : '没有热门划线');
  }
});

test('热门划线、划线接口有一个不可用时，用另一个', async () => {
  respond = serve(createStore([wildGrass()], { withoutHotMarks: true }));
  const slow = await setup().imported.load(chapter(), signal(), () => {});
  assert.equal(slow.kind === 'matched' && slow.quotes.length, 5);
  respond = serve(createStore([wildGrass()]), ({ path }) => (path === '/web/book/underlines' ? { errCode: -2010 } : undefined));
  const hot = await setup().imported.load(chapter(), signal(), () => {});
  assert.equal(hot.kind === 'matched' && hot.quotes.length, 5);
});

test('有几个版本时，选读的人多的那一本', async () => {
  const rare = { ...wildGrass(), id: '600', title: '野草', popularity: 261 };
  const popular = { ...wildGrass(), id: '601', title: '野草（某某经典）', popularity: 2832 };
  respond = serve(createStore([rare, popular]));
  const source = await setup().imported.load(chapter(), signal(), () => {});
  assert.equal(source.kind === 'matched' && source.book.id, '601');
});

test('开头的版权页、推荐序不会让整本书放弃', async () => {
  respond = serve(createStore([wildGrass()]));
  const { imported } = setup();
  for (let i = 0; i < 6; i++) {
    const front = layout([`前言之${i}`, `这是制作者为第${i}个版本写下的说明文字，书城版里不会出现这样的句子。`, `感谢第${i}位读者一直以来对我们工作的支持与信任，祝大家阅读愉快。`]);
    assert.equal((await imported.load(chapter({ chapterUid: i, objs: front }), signal(), () => {})).kind, 'none');
  }
  const source = await imported.load(chapter({ chapterUid: 7 }), signal(), () => {});
  assert.equal(source.kind === 'matched' && source.quotes.length, 5);
});

test('导入的合集对应书城里分开卖的几卷', async () => {
  const { chapters: all, ...book } = wildGrass();
  const volumes = [
    { ...book, id: '501', title: '野草 上', chapters: { 7: all[7] } },
    { ...book, id: '502', title: '野草 下', chapters: { 8: all[8] } },
  ];
  respond = serve(createStore(volumes));
  const { imported, bindings } = setup();
  const one = await imported.load(chapter(), signal(), () => {});
  const two = await imported.load(chapter({ chapterUid: 4, objs: layout(['二 雪', ...chapters[2].paragraphs]) }), signal(), () => {});
  assert.deepEqual([one, two].map((s) => s.kind === 'matched' && s.book.id), ['501', '502']);
  assert.deepEqual(bindings.get('CB_abc').volumes.map((v) => v.id), ['502']);
  const back = await imported.load(chapter(), signal(), () => {});
  assert.equal(back.kind === 'matched' && back.book.id, '501');
});

test('诊断信息只有数量，没有书名与正文', async () => {
  respond = serve(createStore([wildGrass()]));
  const { imported } = setup();
  await imported.load(chapter(), signal(), () => {});
  const text = JSON.stringify(imported.diagnostics());
  assert.doesNotMatch(text, /[\u4e00-\u9fff]|100"/);
  assert.match(text, /"quotes":5/);
});
