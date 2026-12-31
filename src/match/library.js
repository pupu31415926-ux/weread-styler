import { API } from '../site.js';
import { assertSafeId, payload } from '../thoughts/api.js';
import { parseRange } from '../thoughts/geometry.js';
import { withTimeout } from '../util/async.js';
import { normalize } from './text.js';

/**
 * 书城一侧的只读接口：找书、在书内定位一句话、读取划线与想法。
 * 请求全部发往微信读书自己的域名，使用读者已有的登录状态。
 *
 * @typedef {import('./locate.js').Quote} Quote
 * @typedef {{ id: string, title: string, author: string }} Book
 * @typedef {Book & { popularity: number, excerpt: string, chapterUid: number | null }} BookResult
 *   excerpt 与 chapterUid 是命中的正文与所在章节，按书名命中时为空
 * @typedef {{ start: number, end: number, count: number }} Underline
 * @typedef {Quote & { count: number }} HotMark 热门划线
 * @typedef {{ uid: number, title: string, words: number }} TocItem
 */

const TIMEOUT_MS = 12000;
const SEARCH_COUNT = 20;
/** 一本书的热门划线最多约一千条，一次取完 */
const MARKS_COUNT = 2000;
const MARKS_TIMEOUT_MS = 20000;
/** 网络抖动时稍等再试一次 */
const RETRY_AFTER_MS = 500;
/** 每处划线取几条想法来确定原文；书友选中的起止可能与这处划线略有出入 */
const SAMPLES = 3;
/** 打开一处想法时最多取这么多条。原生面板的「加载更多」只认当前这本书，因此一次取够 */
const MAX_REVIEWS = 60;
const PAGE_SIZE = 30;
const PAGING_BUDGET_MS = 1500;

/** @param {any} entry @returns {BookResult | null} */
function toBook(entry) {
  const info = entry?.bookInfo;
  const content = entry?.bookContentInfo;
  if (!info?.bookId || !info.title || /^CB_/i.test(info.bookId)) return null;
  return {
    id: String(info.bookId),
    title: String(info.title),
    author: String(info.author ?? ''),
    popularity: Number(info.newRatingCount) || 0,
    excerpt: String(content?.abstract ?? ''),
    chapterUid: Number.isFinite(content?.chapterUid) ? content.chapterUid : null,
  };
}

export function createLibrary() {
  /** @param {string} path @param {{ query?: Record<string, string>, body?: object, timeout?: number }} options @param {AbortSignal} signal */
  async function request(path, options, signal) {
    try {
      return await send(path, options, signal);
    } catch (error) {
      // 接口明确拒绝时（errCode、429 以外的 4xx）再试也一样
      if (signal.aborted || /errCode|HTTP 4(?!29)/.test(String(error))) throw error;
      await new Promise((resolve) => setTimeout(resolve, RETRY_AFTER_MS));
      return send(path, options, signal);
    }
  }

  /** @param {string} path @param {{ query?: Record<string, string>, body?: object, timeout?: number }} options @param {AbortSignal} signal */
  async function send(path, { query, body, timeout = TIMEOUT_MS }, signal) {
    signal.throwIfAborted();
    const controller = new AbortController();
    const abort = () => controller.abort(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    try {
      const response = fetch(query ? `${path}?${new URLSearchParams(query)}` : path, {
        credentials: 'same-origin',
        signal: controller.signal,
        ...(body && {
          method: 'POST',
          headers: { 'Content-Type': 'application/json;charset=UTF-8' },
          body: JSON.stringify(body),
        }),
      });
      return await withTimeout(response.then(payload), timeout, controller);
    } finally {
      signal.removeEventListener('abort', abort);
    }
  }

  /** @param {string} bookId @param {number} chapterUid @param {object[]} reviews @param {AbortSignal} signal @returns {Promise<any[]>} */
  async function readReviews(bookId, chapterUid, reviews, signal) {
    const body = { bookId: assertSafeId(bookId, 'bookId'), chapterUid, reviews };
    const result = (await request(API.reviews, { body }, signal)).reviews;
    return Array.isArray(result) ? result : [];
  }

  return {
    /**
     * 按书名或正文里的一句话搜索书城
     * @param {string} keyword @param {AbortSignal} signal @returns {Promise<BookResult[]>}
     */
    async searchStore(keyword, signal) {
      const query = { keyword, maxIdx: '0', fragmentSize: '120', count: String(SEARCH_COUNT) };
      const { books } = await request(API.searchStore, { query }, signal);
      if (!Array.isArray(books)) return [];
      return /** @type {BookResult[]} */ (books.map(toBook).filter(Boolean));
    },

    /**
     * 某句话出现在书里的哪些位置。位置与划线的 range 使用同一套坐标。
     * 没有阅读权限的章节里也有时，total 会大于 places 的数量：知道书里有这句话，但不知道在哪里。
     * @param {string} bookId @param {string} text @param {AbortSignal} signal
     * @returns {Promise<{ places: { chapterUid: number, offset: number }[], total: number }>}
     */
    async findInBook(bookId, text, signal) {
      const query = { bookId: assertSafeId(bookId, 'bookId'), keyword: text, maxIdx: '0', count: '5', fragmentSize: '60', onlyCount: '0' };
      const { result, totalCount } = await request(API.searchInBook, { query }, signal);
      const key = normalize(text);
      const hits = Array.isArray(result) ? result : [];
      const places = hits
        .filter((hit) => normalize([hit?.keyword].flat().join('')).includes(key) || normalize(String(hit?.abstract ?? '')).includes(key))
        .map((hit) => ({ chapterUid: Number(hit.chapterUid), offset: Number(hit.keywordStart ?? hit.absStart) }))
        .filter((hit) => Number.isFinite(hit.chapterUid) && Number.isFinite(hit.offset));
      // 给了结果却都不是这句话，说明是分词后的近似命中
      return { places, total: hits.length && !places.length ? 0 : Math.max(places.length, Number(totalCount) || 0) };
    },

    /**
     * 整本书的热门划线
     * @param {string} bookId @param {AbortSignal} signal @returns {Promise<HotMark[]>}
     */
    async hotMarks(bookId, signal) {
      const query = { bookId: assertSafeId(bookId, 'bookId'), count: String(MARKS_COUNT) };
      const result = await request(API.hotMarks, { query, timeout: MARKS_TIMEOUT_MS }, signal);
      const items = (result.bestBookMarks ?? result).items;
      /** @type {HotMark[]} */
      const marks = [];
      for (const item of Array.isArray(items) ? items : []) {
        const range = parseRange(item?.range);
        const chapterUid = Number(item?.chapterUid);
        const text = String(item?.markText ?? '').trim();
        if (range && text && Number.isFinite(chapterUid)) marks.push({ bookId, chapterUid, ...range, text, count: Number(item.totalCount) || 0 });
      }
      return marks;
    },

    /** 目录，按阅读顺序 @param {string} bookId @param {AbortSignal} signal @returns {Promise<TocItem[]>} */
    async toc(bookId, signal) {
      const response = await request(API.toc, { body: { bookIds: [assertSafeId(bookId, 'bookId')] } }, signal);
      const [entry] = Array.isArray(response) ? response : (response.data ?? []);
      const list = entry?.updated ?? entry?.chapterInfos ?? [];
      return (Array.isArray(list) ? list : [])
        .map((/** @type {any} */ item) => ({ uid: Number(item?.chapterUid), title: String(item?.title ?? ''), words: Number(item?.wordCount) || 0, order: Number(item?.chapterIdx) || 0 }))
        .filter((/** @type {{ uid: number }} */ item) => Number.isFinite(item.uid))
        .sort((/** @type {{ order: number }} */ a, /** @type {{ order: number }} */ b) => a.order - b.order)
        .map(({ uid, title, words }) => ({ uid, title, words }));
    },

    /**
     * 一章里所有带想法的位置
     * @param {string} bookId @param {string | number} chapterUid @param {AbortSignal} signal @returns {Promise<Underline[]>}
     */
    async underlines(bookId, chapterUid, signal) {
      const query = { bookId: assertSafeId(bookId, 'bookId'), chapterUid: assertSafeId(chapterUid, 'chapterUid') };
      const { underlines } = await request(API.underlines, { query }, signal);
      /** @type {Map<string, Underline>} */
      const unique = new Map();
      for (const item of Array.isArray(underlines) ? underlines : []) {
        const range = parseRange(item?.range);
        if (range) unique.set(`${range.start}-${range.end}`, { ...range, count: Number(item.count) || 0 });
      }
      return [...unique.values()];
    },

    /**
     * 划线接口只给位置，不给文字；原文附在这些位置的想法里，可以一次问多处。
     * @param {string} bookId @param {number} chapterUid @param {Underline[]} underlines @param {AbortSignal} signal
     * @returns {Promise<{ quotes: Quote[], missing: Underline[] }>} missing 为接口没有答复的位置
     */
    async quotes(bookId, chapterUid, underlines, signal) {
      const asked = underlines.map(({ start, end }) => ({ range: `${start}-${end}`, maxIdx: 0, count: SAMPLES, synckey: 0 }));
      const answers = await readReviews(bookId, chapterUid, asked, signal);
      const byRange = new Map(answers.map((answer) => [String(answer?.range ?? ''), answer]));
      /** @type {Quote[]} */
      const quotes = [];
      /** @type {Underline[]} */
      const missing = [];
      underlines.forEach((underline, i) => {
        const { range } = asked[i];
        const answer = byRange.get(range) ?? (answers.length === asked.length && !answers[i]?.range ? answers[i] : null);
        if (!answer) {
          missing.push(underline);
          return;
        }
        const samples = (Array.isArray(answer.pageReviews) ? answer.pageReviews : [])
          .map((/** @type {any} */ entry) => entry?.review ?? entry)
          .filter((/** @type {any} */ review) => typeof review?.abstract === 'string' && review.abstract.trim());
        const best = samples.find((/** @type {any} */ review) => review.range === range) ?? samples[0];
        if (best) quotes.push({ bookId, chapterUid, start: underline.start, end: underline.end, text: best.abstract });
      });
      return { quotes, missing };
    },

    /**
     * 一处划线下的想法
     * @param {Quote} quote @param {AbortSignal} signal
     * @returns {Promise<{ pageReviews: any[], totalCount: number }>}
     */
    async reviews({ bookId, chapterUid, start, end }, signal) {
      const range = `${start}-${end}`;
      const startedAt = performance.now();
      /** @type {any[]} */
      const pageReviews = [];
      let totalCount = 0;
      let maxIdx = 0;
      let synckey = 0;
      for (;;) {
        /** @type {any} */
        let page;
        try {
          [page] = await readReviews(bookId, chapterUid, [{ range, maxIdx, count: PAGE_SIZE, synckey }], signal);
        } catch (error) {
          if (!pageReviews.length) throw error;
          break; // 后面几页取不到时，先显示已有的
        }
        const items = Array.isArray(page?.pageReviews) ? page.pageReviews : [];
        pageReviews.push(...items);
        totalCount = Math.max(totalCount, Number(page?.totalCount) || 0);
        const next = Number(page?.maxIdx) || pageReviews.length;
        const enough = pageReviews.length >= MAX_REVIEWS || performance.now() - startedAt > PAGING_BUDGET_MS;
        if (!page?.hasMore || !items.length || next <= maxIdx || enough) break;
        maxIdx = next;
        synckey = Number(page.synckey) || 0;
      }
      return { pageReviews, totalCount: Math.max(totalCount, pageReviews.length) };
    },
  };
}

/** @typedef {ReturnType<typeof createLibrary>} Library */
