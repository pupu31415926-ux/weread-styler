import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { chapters } from './book.js';
import * as client from './client.js';
import { createStore } from './store.js';

const { resolve } = createRequire(import.meta.url);
const vueSource = await readFile(resolve('vue/dist/vue.runtime.common.prod.js'), 'utf8');
const vuexSource = await readFile(resolve('vuex'), 'utf8');
const css = await readFile(new URL('site.css', import.meta.url), 'utf8');

export const BOOK_A = '/web/reader/aaa32b305a9bc1';
export const BOOK_B = '/web/reader/bbb32b305a9bc1';
/** 自己导入的书 */
export const BOOK_IMPORTED = '/web/reader/ccc32b305a9bc1g01a2b3c';
const IMPORTED_ID = 'CB_7ZE2uC2tpC4r6of6okE7DDuH';
/** 网址里带有真实编号的导入书，与 fixture/imported.js 是同一本 */
export const BOOK_IMPORTED_TEXT = `/web/reader/ccc42dd${(IMPORTED_ID.length * 2).toString(16)}${Buffer.from(IMPORTED_ID).toString('hex')}abc`;
export const reader = (book = BOOK_A, chapter = 1) => `${book}k${chapter}`;

/** 默认想法：每章在正文第一段上有几处，其中两处互相嵌套 */
const RANGES = {
  1: ['2-34', '18-34', '36-68', '120-152'],
  2: ['1-9', '20-60', '40-50', '70-80', '90-110'],
};

const REVIEWS = [
  { reviewId: 'r1', likesCount: 328, review: { author: { name: '示例书友甲' }, content: '不直接说「有两株枣树」，视线先落在一株上，再慢慢移到另一株。读到第二个「枣树」时，那种单调和孤寂就出来了。' } },
  { reviewId: 'r2', likesCount: 96, review: { author: { name: '示例书友乙' }, content: '小时候只觉得啰嗦，后来才明白这是在写一个人夜里站在后园，看了很久。' } },
];

const DEFAULTS = {
  bookId: 'aaa32b305a9bc1',
  title: '野草',
  /** 当前这本是自己导入的 */
  imported: false,
  chapterUid: 1,
  night: false,
  horizontal: false,
  repeat: 3,
  loadMs: 40,
  relayoutMs: 200,
  footnotes: [],
  /** 双栏模式：每页行数、顶栏是否在正文容器里、组件上是否没有书籍信息 */
  linesPerPage: 7,
  topBarInside: false,
  opaque: false,
  /** 双栏模式：选字工具条的位置 */
  toolbarAt: null,
  /** 切换日夜时改类名与重绘的先后，以及一次重绘怎样执行，见 client.js 的 painting */
  nightSwitch: 'class-first',
  drawing: 'direct',
  /** 双栏模式的画法：几块画布、逐字还是整行、怎么擦除上一页、文字基线 */
  paint: { canvases: 1, unit: 'char', erase: 'clear', baseline: 'alphabetic' },
};

function chunk({ hideModules, extraModules }) {
  const commonjs = (/** @type {string} */ source) =>
    `function (module, exports, require) { var process = { env: { NODE_ENV: 'production' } }, global = window; ${source} }`;
  const review = client.reviewModule.toString();
  const panel = client.reviewPanel.toString();
  const modules = {
    1: client.entry,
    101: commonjs(vueSource),
    102: commonjs(vuexSource),
    // hideModules 模拟站点改版：用来定位模块的特征全部失效
    9103: hideModules ? review.replaceAll('/web/book/', '/web/renamed/') : review,
    9105: hideModules ? panel.replaceAll('8ba546d8', '00000000').replaceAll('ReaderFloatReviewWithRange', 'Renamed') : panel,
    106: client.scrollReader,
    107: client.horizontalReader,
    9120: client.panelStyle.toString().replace('8ba546d8', hideModules ? '00000000' : '8ba546d8'),
  };
  // 真实站点有数千个模块，性能测量时用等量的填充模块代替
  for (let i = 0; i < extraModules; i++) modules[1000 + i] = `function (m) { m.exports = ${JSON.stringify('x'.repeat(3000 + (i % 40) * 200))}; }`;
  const body = Object.entries(modules).map(([id, source]) => `${id}: ${source}`).join(',\n');
  return `(window.webpackJsonp = window.webpackJsonp || []).push([['app'], {\n${body}\n}, [[1]]]);`;
}

function html(options, injected) {
  const state = {
    ...DEFAULTS, ...options, chapters,
    shown: [], toasts: [], toast: null, restored: [], draws: 0, rangeLookups: 0,
    footnoteClicks: 0, toolbarClicks: 0, layerClicks: 0, highlighted: 0, selecting: false,
  };
  return `<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>${state.title} - ${chapters[state.chapterUid].title} - 鲁迅 - 微信读书</title>${injected}<style>${css}</style></head>
<body class="${state.night ? '' : 'wr_whiteTheme'}"><div id="app"></div>
<script>window.__fixture = ${JSON.stringify(state)};</script>
<script src="/fixture/runtime.js"></script><script src="/fixture/app.js"></script></body></html>`;
}

/**
 * 仿真站点。测试通过路由拦截使用它，`npm run demo` 则把它放到本地服务器上。
 * store 是书城里的书，读自己导入的书时用来匹配
 * @param {Partial<typeof DEFAULTS> & { store?: import('./store.js').StoreBook[], batchLimit?: number, locked?: number[], withoutHotMarks?: boolean, hideModules?: boolean, extraModules?: number, api?: Record<string, (call: number, query: any) => any>, injected?: string }} [options]
 */
export function createSite(options = {}) {
  const { api = {}, store: books = [], batchLimit, locked, withoutHotMarks, hideModules = false, extraModules = 0, injected = '', ...state } = options;
  const store = createStore(books, { batchLimit, locked, withoutHotMarks });
  const isInStore = (/** @type {string} */ id) => books.some((b) => b.id === id);
  const calls = { underlines: [], reviews: 0, mine: 0, search: [], marks: 0 };
  const json = (data, status = 200) => ({ status, type: 'application/json', body: JSON.stringify(data) });
  const script = (body) => ({ status: 200, type: 'text/javascript', body });

  /** @param {URL} url @param {string | null} [body] POST 的内容 @returns {Promise<{ status: number, type: string, body: string } | null>} null 表示一直不响应 */
  async function handle(url, body = null) {
    const query = Object.fromEntries(url.searchParams);
    switch (url.pathname) {
      case '/fixture/runtime.js':
        return script(`(${client.painting})();(${client.runtime})();`);
      case '/fixture/app.js':
        return script(chunk({ hideModules, extraModules }));
      case '/web/book/underlines': {
        calls.underlines.push(`${query.bookId}|${query.chapterUid}`);
        const custom = await api.underlines?.(calls.underlines.length, query);
        if (custom !== undefined) return custom && json(custom.body ?? custom, custom.status);
        if (isInStore(query.bookId)) return json(store.underlines(query.bookId, query.chapterUid));
        if (query.bookId.startsWith('CB_')) return json({ underlines: [] });
        const ranges = query.bookId.startsWith('bbb') ? ['1-10'] : RANGES[query.chapterUid];
        return json({ data: { underlines: ranges.map((range) => ({ range })) } });
      }
      case '/web/review/mine': {
        const custom = await api.mine?.(++calls.mine, query);
        if (custom !== undefined) return custom && json(custom.body ?? custom, custom.status);
        return json({ list: [] });
      }
      case '/web/book/readReviews': {
        const asked = body ? JSON.parse(body) : {};
        const custom = await api.reviews?.(++calls.reviews, asked);
        if (custom !== undefined) return custom && json(custom.body ?? custom, custom.status);
        if (isInStore(asked.bookId)) return json(store.readReviews(asked));
        return json({ data: { reviews: [{ pageReviews: REVIEWS, totalCount: REVIEWS.length }] } });
      }
      case '/web/book/bestbookmarks': {
        const custom = await api.marks?.(++calls.marks, query);
        if (custom !== undefined) return custom && json(custom.body ?? custom, custom.status);
        return json(store.hotMarks(query.bookId));
      }
      case '/web/book/chapterInfos':
        return json(store.toc(body ? JSON.parse(body).bookIds?.[0] : ''));
      case '/web/search/global':
      case '/web/book/search': {
        calls.search.push(query.keyword);
        const custom = await api.search?.(calls.search.length, query);
        if (custom !== undefined) return custom && json(custom.body ?? custom, custom.status);
        return json(query.bookId ? store.searchInBook(query.bookId, query.keyword) : store.search(query.keyword));
      }
      default:
        if (url.pathname.startsWith('/web/')) return { status: 200, type: 'text/html', body: html(state, injected) };
        return { status: 404, type: 'text/plain', body: '' };
    }
  }
  return { handle, calls };
}
