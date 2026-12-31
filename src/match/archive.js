import { ChapterCache } from '../thoughts/cache.js';
import { report } from '../util/log.js';

/**
 * 已经从书城取到的东西：热门划线、目录、各章的划线与原文。滚动与双栏两种模式共用，并存进本机。
 *
 * 划线原文不会变，取过一次就不必再取：翻回来、切换阅读模式、下次再打开，
 * 或者导入的两章对应着书城版的同一章时，都直接使用。
 *
 * @typedef {import('./library.js').Library} Library
 * @typedef {import('./library.js').Underline} Underline
 * @typedef {import('./library.js').HotMark} HotMark
 * @typedef {import('./library.js').TocItem} TocItem
 * @typedef {import('./locate.js').Quote} Quote
 * @typedef {{ underlines: Underline[], quotes: Map<string, Quote | null>, isPartial?: boolean }} StoredChapter
 *   quotes 以位置为键，值为 null 表示问过但取不到原文；isPartial 划线接口没有取到，暂时只有热门划线
 */

const DAY_MS = 24 * 60 * 60 * 1000;
/** 书友会不断划新的线，隔一段时间重新取一次 */
const FRESH_MS = { marks: 7 * DAY_MS, toc: 30 * DAY_MS, chapter: DAY_MS };

/** @param {{ start: number, end: number }} range */
export const rangeKey = ({ start, end }) => `${start}-${end}`;

/** @param {{ library: Library, vault: import('./vault.js').Vault }} deps */
export function createArchive({ library, vault }) {
  const memory = {
    /** @type {ChapterCache<HotMark[]>} */ marks: new ChapterCache(12, FRESH_MS.marks),
    /** @type {ChapterCache<TocItem[]>} */ toc: new ChapterCache(12, FRESH_MS.toc),
    /** @type {ChapterCache<StoredChapter>} */ chapter: new ChapterCache(64, FRESH_MS.chapter),
  };
  /** 同一份内容同时只取一次 @type {Map<string, Promise<any>>} */
  const running = new Map();

  /**
   * 内存 → 本机 → 接口。接口取不到时，过期的也拿来用。
   * @template T
   * @param {'marks' | 'toc' | 'chapter'} kind @param {string} id @param {() => Promise<T>} fetchIt
   * @param {{ pack?: (value: T) => unknown, unpack?: (raw: any) => T }} [codec] @returns {Promise<T>}
   */
  async function obtain(kind, id, fetchIt, { pack = (v) => v, unpack = (raw) => raw } = {}) {
    const cache = /** @type {ChapterCache<any>} */ (memory[kind]);
    const known = cache.get(id);
    if (known) return known;
    const key = `${kind}|${id}`;
    const pending = running.get(key);
    if (pending) return pending;
    const task = (async () => {
      const saved = await vault.get(key);
      /** @type {T} */
      let value;
      if (saved && Date.now() - saved.at < FRESH_MS[kind]) value = unpack(saved.value);
      else {
        try {
          value = await fetchIt();
          // 不完整的只在本次使用，下次打开重新取
          if (!(/** @type {any} */ (value).isPartial)) void vault.set(key, pack(value));
        } catch (error) {
          if (!saved) throw error;
          report(`archive.${kind}`, error);
          value = unpack(saved.value);
        }
      }
      cache.set(id, value);
      return value;
    })();
    running.set(key, task);
    try {
      return await task;
    } finally {
      running.delete(key);
    }
  }

  /** @param {StoredChapter} chapter */
  const pack = ({ underlines, quotes }) => ({ underlines, quotes: [...quotes] });
  /** @param {any} raw @returns {StoredChapter} */
  const unpack = ({ underlines, quotes }) => ({ underlines, quotes: new Map(quotes) });
  /** @param {string} book @param {number} uid */
  const get = (book, uid) => memory.chapter.get(`${book}|${uid}`);

  /** 整本书的热门划线 @param {string} book @param {AbortSignal} signal */
  const marks = (book, signal) => obtain('marks', book, () => library.hotMarks(book, signal));

  return {
    marks,
    /** 不发请求，没有取过时返回空 @param {string} book */
    knownMarks: (book) => memory.marks.get(book) ?? [],

    /** @param {string} book @param {AbortSignal} signal */
    toc: (book, signal) => obtain('toc', book, () => library.toc(book, signal)),

    /** 不发请求，没有取过时返回 undefined */
    get,

    /**
     * 一章里带想法的位置。热门划线自带原文，先填进去，不必再问。
     * 划线接口取不到时，就只用热门划线。
     * @param {string} book @param {number} uid @param {AbortSignal} signal @returns {Promise<StoredChapter>}
     */
    async load(book, uid, signal) {
      const known = get(book, uid);
      if (known) return known;
      const hot = (await marks(book, signal).catch(() => [])).filter((mark) => mark.chapterUid === uid);
      signal.throwIfAborted();
      return obtain(
        'chapter',
        `${book}|${uid}`,
        async () => {
          const saved = await vault.get(`chapter|${book}|${uid}`);
          /** @type {Underline[]} */
          let underlines = [];
          let isPartial = false;
          try {
            underlines = await library.underlines(book, uid, signal);
          } catch (error) {
            signal.throwIfAborted();
            // 本机有完整的旧数据时用旧的，都没有才只用热门划线
            if (saved || !hot.length) throw error;
            isPartial = true;
            report('archive.underlines', error);
          }
          if (!underlines.length) underlines = hot.map(({ start, end, count }) => ({ start, end, count }));
          /** 以前取过的原文接着用 */
          const quotes = saved ? unpack(saved.value).quotes : new Map();
          for (const { count: _, ...quote } of hot) quotes.set(rangeKey(quote), quote);
          return { underlines, quotes, ...(isPartial && { isPartial }) };
        },
        { pack, unpack }
      );
    },

    /**
     * 记下一批问过的位置，没有取到原文的也记下来，不再追问
     * @param {string} book @param {Quote[]} quotes @param {({ chapterUid: number } & Underline)[]} asked
     */
    store(book, quotes, asked) {
      const texts = new Map(quotes.map((quote) => [`${quote.chapterUid}|${rangeKey(quote)}`, quote]));
      for (const item of asked) {
        const key = rangeKey(item);
        get(book, item.chapterUid)?.quotes.set(key, texts.get(`${item.chapterUid}|${key}`) ?? null);
      }
    },

    /** 一批取完后写进本机 @param {string} book @param {Iterable<number>} uids */
    save(book, uids) {
      for (const uid of new Set(uids)) {
        const chapter = get(book, uid);
        if (chapter && !chapter.isPartial) void vault.set(`chapter|${book}|${uid}`, pack(chapter));
      }
    },

    /** @param {string} book */
    forget(book) {
      memory.marks.delete(book);
      memory.toc.delete(book);
      memory.chapter.deleteWhere((key) => key.startsWith(`${book}|`));
      for (const kind of ['marks', 'toc', 'chapter']) void vault.deletePrefix(`${kind}|${book}`);
    },
  };
}

/** @typedef {ReturnType<typeof createArchive>} Archive */
