import { report } from '../util/log.js';
import { align } from './align.js';
import { mapLimited } from './collect.js';
import { normalize, pickProbes } from './text.js';
import { coreTitle, titleQueries, titleSimilarity } from './title.js';

/**
 * 在书城里找到与导入的书相同的那一本。
 *
 * 先按书名找，把最像的几本的热门划线取回来，与眼前的正文在本地比对。多数书到这一步就认出来了，
 * 而且同一份划线接下来就用来定位和显示，没有多余的请求。
 * 书名对不上，或者这一章恰好没有热门划线时，再拿正文里的几句话去搜，并逐本确认。
 *
 * 名句会出现在几百本书里，搜索只给前几十本，所以书名是首要线索；
 * 同名的改写本、解读本也很多，所以书名再像，也要正文对得上才算。
 *
 * @typedef {import('./library.js').Library} Library
 * @typedef {import('./library.js').Book} Book
 * @typedef {import('./library.js').BookResult} BookResult
 * @typedef {import('./text.js').TextIndex} TextIndex
 * @typedef {BookResult & { similarity: number, sameAuthor: boolean }} Candidate
 */

const MIN_SIMILARITY = 0.45;
const SAME_TITLE = 0.8;
/** 按书名找到的，最多取这么多本的热门划线来比对 */
const MAX_BY_MARKS = 4;
/** 热门划线对得上多少才能认定：几处划线、合计多少片段 */
const STRONG = { count: 2, weight: 24 };
const PROBES = 5;
/** 正文里有几句对得上才算同一本 */
const HITS = 2;
const MAX_BY_PROBES = 6;

/** @param {{ library: Library, archive: import('./archive.js').Archive }} deps */
export function createIdentifier({ library, archive }) {
  /** 按书名找到的候选，同一本书只搜一次 @type {Map<string, Candidate[]>} */
  const shortlists = new Map();

  /** @param {BookResult} book @param {string[]} queries @param {string} author @returns {Candidate} */
  const describe = (book, queries, author) => ({
    ...book,
    // 版本说明不影响是不是同一本，几个版本之间由读的人数决定先后
    similarity: Math.max(0, ...queries.flatMap((q) => [titleSimilarity(q, book.title), titleSimilarity(q, coreTitle(book.title))])),
    sameAuthor: Boolean(author && book.author && titleSimilarity(author, book.author) > 0.5),
  });

  /** 书名相近、读的人多的排在前面：读的人多，划线和想法才多 @param {Candidate} c */
  const priority = (c) => c.similarity * 4 + (c.sameAuthor ? 1.5 : 0) + Math.log10(1 + c.popularity) * 0.8;

  /** @param {{ bookId: string, title: string, author: string }} request @param {AbortSignal} signal */
  async function byTitle({ bookId, title, author }, signal) {
    const known = shortlists.get(bookId);
    if (known) return known;
    const queries = titleQueries(title);
    if (!queries.length) return [];
    const found = (await mapLimited(queries, 2, (query) => library.searchStore(query, signal), signal)).flatMap((list) => list ?? []);
    /** @type {Map<string, Candidate>} */
    const unique = new Map();
    for (const book of found) if (!unique.has(book.id)) unique.set(book.id, describe(book, queries, author));
    const list = [...unique.values()]
      .filter((c) => !c.excerpt && (c.similarity >= MIN_SIMILARITY || c.sameAuthor))
      .sort((a, b) => priority(b) - priority(a));
    shortlists.set(bookId, list);
    return list;
  }

  /**
   * 逐本拿几句话去问「书里有没有」
   * @param {Candidate[]} candidates @param {import('./text.js').Probe[]} probes
   * @param {Map<string, number>} evidence 每本已经对上几句，会随之更新 @param {AbortSignal} signal
   */
  async function confirm(candidates, probes, evidence, signal) {
    /** @type {unknown} */
    let lastError;
    let failures = 0;
    for (const candidate of candidates.slice(0, MAX_BY_PROBES)) {
      let proven = evidence.get(candidate.id) ?? 0;
      const excerpt = normalize(candidate.excerpt);
      const rest = probes.filter((p) => !excerpt.includes(normalize(p.text)));
      proven += probes.length - rest.length;
      try {
        // 先问两句，再问两句仍然都没有，就换下一本
        for (let i = 0; i < rest.length && proven < HITS && (proven || i < 4); i += 2) {
          const hits = await mapLimited(rest.slice(i, i + 2), 2, (p) => library.findInBook(candidate.id, p.text, signal), signal);
          proven += hits.filter((hit) => hit?.total).length;
        }
      } catch (error) {
        signal.throwIfAborted();
        failures++;
        lastError = error;
        continue;
      }
      if (proven >= HITS) return candidate;
      evidence.set(candidate.id, proven);
    }
    if (failures) throw lastError;
    return null;
  }

  return {
    /**
     * @param {{ bookId: string, title: string, author: string }} request @param {TextIndex} index
     * @param {Set<string>} excluded 已经确认没有这段正文的书
     * @param {boolean} isThorough 是否拿正文去搜；否则只与按书名找到的几本比对，不发新的请求
     * @param {AbortSignal} signal
     * @returns {Promise<Book | 'short' | 'notfound'>}
     */
    async identify(request, index, excluded, isThorough, signal) {
      /** @type {unknown} */
      let failure;
      const titled = (await byTitle(request, signal).catch((error) => {
        signal.throwIfAborted();
        failure = error;
        return /** @type {Candidate[]} */ ([]);
      })).filter((c) => !excluded.has(c.id));

      /** 每本书已经对上几处。热门划线只对上一点点的，与其他线索一起判断 @type {Map<string, number>} */
      const evidence = new Map();
      for (const candidate of titled.slice(0, MAX_BY_MARKS)) {
        try {
          const { count, weight } = align(index, await archive.marks(candidate.id, signal));
          if (count >= STRONG.count && weight >= STRONG.weight) return toBook(candidate);
          if (count) evidence.set(candidate.id, 1);
        } catch (error) {
          signal.throwIfAborted();
          report('identify.marks', error);
        }
      }

      if (!isThorough) return 'notfound';

      const probes = pickProbes(index, PROBES);
      // 只有一句话时，「版权所有翻印必究」之类也会对上
      if (probes.length < HITS) return 'short';
      const queries = titleQueries(request.title);
      /** @type {Map<string, Candidate>} */
      const pool = new Map(titled.map((c) => [c.id, c]));
      /** @type {Map<string, number>} */
      const quoted = new Map();
      // 碰上名句或错字时，前几十本里多半没有要找的，换几句再试
      const second = pickProbes(index, PROBES, 1);
      for (const [asked, searched] of [[probes, probes.slice(0, 3)], [second, second.slice(0, 3)]]) {
        const searches = await mapLimited(searched, 3, (p) => library.searchStore(p.text, signal), signal).catch((error) => {
          signal.throwIfAborted();
          failure = error;
          return [];
        });
        for (const book of searches.flatMap((list) => list ?? [])) {
          if (!book.excerpt || excluded.has(book.id)) continue;
          quoted.set(book.id, Math.min(HITS, (quoted.get(book.id) ?? 0) + 1));
          const known = pool.get(book.id) ?? describe(book, queries, request.author);
          pool.set(book.id, { ...known, excerpt: `${known.excerpt} ${book.excerpt}` });
        }
        // 同一段正文往往有好几个版本都有，仍以读的人多的优先
        const rank = (/** @type {Candidate} */ c) => priority(c) + (quoted.get(c.id) ?? 0) * 0.8;
        // 上一轮一句都没有对上的，只有书名很像时才再给一次机会
        const ranked = [...pool.values()].filter((c) => evidence.get(c.id) !== 0 || c.similarity >= SAME_TITLE).sort((a, b) => rank(b) - rank(a));
        const found = await confirm(ranked, asked, evidence, signal);
        if (found) return toBook(found);
      }
      // 接口不通时不能断定书城里没有
      if (failure) throw failure;
      return 'notfound';
    },

    /** @param {string} bookId */
    forget: (bookId) => void shortlists.delete(bookId),
  };
}

/** @param {Candidate} candidate @returns {Book} */
const toBook = ({ id, title, author }) => ({ id, title, author });
