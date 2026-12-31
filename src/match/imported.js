import { ChapterCache } from '../thoughts/cache.js';
import { withTimeout } from '../util/async.js';
import { report } from '../util/log.js';
import { createArchive } from './archive.js';
import { createIdentifier } from './identify.js';
import { createMatcher, createTrail } from './matcher.js';
import { indexText } from './text.js';

/**
 * 自己导入的书，想法从哪里来。
 *
 * 1. 先用这本书自己的编号去取。微信读书如果已经替它匹配好，直接用结果。
 * 2. 取不到时，在书城里找到同一本书（identify.js），再找到眼前这段正文在书里的位置，
 *    取回那里的划线（matcher.js），按原文放回导入的正文里（locate.js，每次重新排版都会重做）。
 *
 * 找书只在第一次打开时进行，结果记在本机；读者也可以自己指定，或关闭某一本。
 * 导入的一本可能对应书城里分开卖的几卷，所以允许同时对应几本。
 *
 * @typedef {import('./library.js').Library} Library
 * @typedef {import('./library.js').Book} Book
 * @typedef {import('./library.js').BookResult} BookResult
 * @typedef {import('./locate.js').Quote} Quote
 * @typedef {import('./locate.js').Anchor} Anchor
 * @typedef {import('./text.js').TextIndex} TextIndex
 * @typedef {import('./matcher.js').Trail} Trail
 * @typedef {import('./matcher.js').Place} Place
 * @typedef {import('../thoughts/geometry.js').Range} Range
 *
 * @typedef {'off' | 'unreadable' | 'short' | 'notfound' | 'chapter'} Unmatched
 *   off 读者已关闭；unreadable 读不到正文；short 本章文字太少；notfound 书城里没有；chapter 那本书里没有这一章
 * @typedef {(
 *   | { kind: 'direct', ranges: Range[] }
 *   | { kind: 'matched', book: Book, quotes: Quote[], anchors: Anchor[], done: number, total: number }
 *   | { kind: 'none', reason: Unmatched, book?: Book }
 * )} Source
 *
 * @typedef {{
 *   bookId: string, chapterUid: string | number, title: string, author: string, chapterTitle?: string,
 *   objs: import('./text.js').ContentObj[],
 *   focus: number,
 * }} Chapter focus 是当前读到的位置，0～1，从这附近开始取
 *
 * @typedef {import('./text.js').ContentObj} ContentObj
 * @typedef {{ bookId: string, chapterUid: string | number | null, title: string, author: string, chapterTitle?: string, objs: ContentObj[] }} PageRequest
 *   双栏模式的一屏。chapterUid 取不到时为 null
 * @typedef {(
 *   | { kind: 'direct' | 'matched', book: Book } & import('./matcher.js').PageQuotes
 *   | { kind: 'none', reason: Unmatched, book?: Book }
 * )} PageSource
 */

/** 一套书最多记这么多卷 */
const MAX_VOLUMES = 12;
/** 用这本书自己的编号去取，最多等这么久 */
const DIRECT_PATIENCE_MS = 2500;

/**
 * 找不到时，第几章（双栏模式为第几屏）再完整地找一次：第 0、1、2、4、8、16……次。
 * 开头的版权页、推荐序、目录在书城版里往往没有，不能因为它们就放弃整本书；
 * 书城里确实没有的，也不能每翻一页都去搜。中间的几次只在本地比对，不发请求。
 * @param {number} misses 已经失败的次数
 */
const isDue = (misses) => misses < 3 || Number.isInteger(Math.log2(misses));

/**
 * @param {{
 *   library: Library,
 *   bindings: ReturnType<typeof import('./bindings.js').createBindings>,
 *   vault: import('./vault.js').Vault,
 * }} deps
 */
export function createImportedThoughts({ library, bindings, vault }) {
  /** @type {ChapterCache<Range[]>} */
  const direct = new ChapterCache(24, 10 * 60 * 1000);
  /** @type {Map<string, number>} */
  const misses = new Map();
  /** 供诊断信息使用，只有数量，不含书名与正文 @type {Record<string, unknown>} */
  let trace = {};
  const archive = createArchive({ library, vault });
  const identifier = createIdentifier({ library, archive });
  const matcher = createMatcher({ library, archive, vault });
  /** 每本导入的书读过哪些地方 @type {Map<string, Trail>} */
  const trails = new Map();
  /** 双栏模式下，每本书的划线目前取自哪一本 @type {Map<string, { kind: 'direct' | 'matched', book: Book }>} */
  const pageOrigins = new Map();

  /** @param {Pick<Chapter, 'bookId' | 'chapterUid'>} chapter @param {AbortSignal} signal */
  async function loadDirect({ bookId, chapterUid }, signal) {
    const key = `${bookId}|${chapterUid}`;
    const known = direct.get(key);
    if (known) return known;
    const request = library.underlines(bookId, chapterUid, signal).then((ranges) => {
      trace.direct = ranges.length;
      direct.set(key, ranges);
      return ranges;
    });
    try {
      return await withTimeout(request, DIRECT_PATIENCE_MS);
    } catch (error) {
      signal.throwIfAborted();
      // 导入的书可能根本不支持这个接口，继续按原文匹配
      trace.direct = 'error';
      report('imported.direct', error);
      return [];
    }
  }

  /** @param {string} book @param {import('./matcher.js').PageQuotes} page */
  const traceOf = (book, { anchors, quotes, total }) => ({ hotMarks: archive.knownMarks(book).length, anchors: anchors.length, underlines: total, quotes: quotes.length });

  /** @param {string} bookId */
  function trailOf(bookId) {
    let trail = trails.get(bookId);
    if (!trail) trails.set(bookId, (trail = createTrail()));
    return trail;
  }

  /** @param {{ bookId: string, chapterUid: string | number | null, chapterTitle?: string }} request @param {TextIndex} index @param {number} focus @param {boolean} isPage @returns {Place} */
  function placeOf({ bookId, chapterUid, chapterTitle }, index, focus, isPage) {
    const second = index.breaks.indexOf(3, 1);
    const end = index.owner[second > 0 ? Math.min(second, 40) : Math.min(40, index.owner.length)] ?? 0;
    // 阅读器没有给出章节标题时，取正文的第一行
    const heading = chapterTitle || index.objs.slice(index.owner[0], end).map((o) => o?.text ?? '').join('');
    const order = chapterUid === null || !Number.isFinite(Number(chapterUid)) ? null : Number(chapterUid);
    return { heading, order, focus, isPage, trail: trailOf(bookId) };
  }

  /**
   * 找到对应的书，以及这段正文在书里的位置：先看记下来的几本，都没有再去书城找，找到就记住
   * @param {{ bookId: string, title: string, author: string }} request @param {TextIndex} index @param {Place} place
   * @param {AbortSignal} signal @param {(book: Book, page: import('./matcher.js').PageQuotes) => void} onEarly 先确定的一部分
   * @returns {Promise<{ book: Book, spot: import('./matcher.js').Spot } | { reason: Unmatched, book?: Book }>}
   */
  async function resolve(request, index, place, signal, onEarly) {
    const { bookId } = request;
    const binding = bindings.get(bookId);
    const books = binding && !binding.off ? [{ id: binding.id, title: binding.title, author: binding.author }, ...(binding.volumes ?? [])] : [];
    let isSettled = false;
    const find = async (/** @type {Book} */ book) => {
      const spot = await matcher.findSpot(book.id, index, place, signal, (early) => {
        matcher.preview(book.id, index, early, place, signal).then(
          (page) => void (!isSettled && !signal.aborted && page.quotes.length && onEarly(book, page)),
          (error) => void (!signal.aborted && report('imported.preview', error))
        );
      });
      isSettled = true;
      return spot;
    };
    for (const book of books) {
      const spot = await find(book);
      if (spot.isInBook) return { book, spot };
    }
    const [current] = books;
    const missed = { reason: /** @type {Unmatched} */ (current ? 'chapter' : 'notfound'), book: current };
    if (binding && !binding.off && binding.manual) return missed;

    const count = misses.get(bookId) ?? 0;
    const found = await identifier.identify(request, index, new Set(books.map((b) => b.id)), isDue(count), signal);
    if (typeof found === 'string') {
      // 文字太少的章节说明不了什么，不计入次数
      if (found === 'notfound') misses.set(bookId, count + 1);
      trace.misses = count + 1;
      return current ? missed : { reason: found };
    }
    isSettled = false;
    const spot = await find(found);
    misses.delete(bookId);
    if (!current) bindings.set(bookId, found);
    else if (books.length < MAX_VOLUMES && spot.anchors.length) bindings.set(bookId, { ...current, volumes: [...books.slice(1), found] });
    return { book: found, spot };
  }

  return {
    /**
     * @param {Chapter} chapter @param {AbortSignal} signal
     * @param {(source: Source) => void} onUpdate 边取边显示，每取回一批调用一次
     * @returns {Promise<Source>}
     */
    async load(chapter, signal, onUpdate) {
      const { bookId } = chapter;
      trace = {};
      const binding = bindings.get(bookId);
      if (binding?.off) return { kind: 'none', reason: 'off' };
      if (!binding?.manual) {
        const ranges = await loadDirect(chapter, signal);
        if (ranges.length) return { kind: 'direct', ranges };
      }

      const index = indexText(chapter.objs);
      trace.textLength = index.text.length;
      if (!index.text) {
        // 封面、插图页本来就没有文字；对象很多却读不到文字，说明阅读器的数据结构变了
        const hasText = chapter.objs.length < 50 || chapter.objs.some((o) => typeof o?.text === 'string');
        return { kind: 'none', reason: hasText ? 'short' : 'unreadable' };
      }

      const place = placeOf(chapter, index, chapter.focus, false);
      const found = await resolve(chapter, index, place, signal, (book, page) => onUpdate({ kind: 'matched', book, ...page }));
      if ('reason' in found) return { kind: 'none', ...found };
      const { book, spot } = found;
      const page = await matcher.collect(book.id, index, spot, place, signal, (partial) => onUpdate({ kind: 'matched', book, ...partial }));
      Object.assign(trace, { ...traceOf(book.id, page), chapters: new Set(page.anchors.map((a) => a.chapterUid)).size });
      return { kind: 'matched', book, ...page };
    },

    /**
     * 双栏模式：只处理当前这一屏
     * @param {PageRequest} request @param {AbortSignal} signal
     * @param {(source: PageSource) => void} onUpdate @returns {Promise<PageSource>}
     */
    async loadPage(request, signal, onUpdate) {
      const { bookId, chapterUid, objs } = request;
      trace = {};
      const binding = bindings.get(bookId);
      if (binding?.off) return { kind: 'none', reason: 'off' };
      const index = indexText(objs);
      trace.textLength = index.text.length;
      if (!index.text) return { kind: 'none', reason: 'short' };
      const place = placeOf(request, index, 0, true);

      /** @param {'direct' | 'matched'} kind @param {Book} book @param {import('./matcher.js').Spot} spot */
      const run = async (kind, book, spot) => {
        pageOrigins.set(bookId, { kind, book });
        const page = await matcher.collect(book.id, index, spot, place, signal, (partial) => onUpdate({ kind, book, ...partial }));
        Object.assign(trace, traceOf(book.id, page));
        return { kind, book, ...page };
      };

      if (!binding?.manual) {
        if (chapterUid === null) trace.direct = 'unknown';
        else if ((await loadDirect({ bookId, chapterUid }, signal)).length) {
          // 编号就是它自己，核对整章即可
          const anchors = [{ chapterUid: Number(chapterUid), offset: 0, at: 0 }];
          return run('direct', { id: bookId, title: '', author: '' }, { anchors, isInBook: true, isWhole: true });
        }
      }
      const found = await resolve(request, index, place, signal, (book, page) => onUpdate({ kind: 'matched', book, ...page }));
      if ('reason' in found) return { kind: 'none', ...found };
      return run('matched', found.book, found.spot);
    },

    /** 不发请求，用已经取到的原文先画出这一屏 @param {string} bookId @param {ContentObj[]} objs @returns {PageSource | null} */
    peekPage(bookId, objs) {
      const origin = pageOrigins.get(bookId);
      if (!origin || bindings.get(bookId)?.off) return null;
      const index = indexText(objs);
      return { ...origin, ...matcher.peek(origin.book.id, index, placeOf({ bookId, chapterUid: null }, index, 0, true)) };
    },

    /** 手动重新加载时，忘掉这本书之前的结果 @param {string} bookId */
    forget(bookId) {
      const binding = bindings.get(bookId);
      const books = binding && !binding.off ? [binding, ...(binding.volumes ?? [])] : [];
      for (const id of [pageOrigins.get(bookId)?.book.id, ...books.map((b) => b.id)]) {
        if (!id) continue;
        matcher.forget(id);
        archive.forget(id);
      }
      identifier.forget(bookId);
      pageOrigins.delete(bookId);
      trails.delete(bookId);
      misses.delete(bookId);
      direct.deleteWhere((key) => key.startsWith(`${bookId}|`));
    },

    /** @param {string} bookId @param {Book | 'auto' | 'off'} choice */
    choose(bookId, choice) {
      if (choice === 'off') bindings.set(bookId, { off: true });
      else if (choice === 'auto') bindings.set(bookId, null);
      else bindings.set(bookId, { ...choice, manual: true });
    },

    /** @param {string} keyword @param {AbortSignal} signal */
    search: (keyword, signal) => library.searchStore(keyword, signal),
    reviews: library.reviews,
    diagnostics: () => ({ ...trace }),
  };
}

/** @typedef {ReturnType<typeof createImportedThoughts>} ImportedThoughts */
