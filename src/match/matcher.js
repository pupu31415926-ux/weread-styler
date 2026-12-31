import { ChapterCache } from '../thoughts/cache.js';
import { report } from '../util/log.js';
import { align, alignExactly } from './align.js';
import { rangeKey } from './archive.js';
import { collectQuotes, mapLimited } from './collect.js';
import { consistentChain } from './locate.js';
import { normalize, pickProbes } from './text.js';
import { titleSimilarity } from './title.js';

/**
 * 已知对应书城里的哪一本，找出一段正文（滚动模式的一章，或双栏模式的一屏）在书里的位置，并取回那里的划线原文。
 *
 * 找位置有三条路，由省到费：
 * 1. 与整本书的热门划线在本地比对，不发请求，付费章节也一样有效；
 * 2. 没有覆盖到的地方，取几句话在书内搜索。没有阅读权限的章节只说「有」，不说在哪里；
 * 3. 还不知道是哪一章时，按章节标题、前后章、上一次读到的地方与全站搜索的结果猜，取一些划线的原文来核实。
 *
 * @typedef {import('./library.js').Library} Library
 * @typedef {import('./library.js').Underline} Underline
 * @typedef {import('./locate.js').Quote} Quote
 * @typedef {import('./locate.js').Anchor} Anchor
 * @typedef {import('./text.js').TextIndex} TextIndex
 * @typedef {{ quotes: Quote[], anchors: Anchor[], done: number, total: number }} PageQuotes
 * @typedef {{ anchors: Anchor[], isInBook: boolean, isWhole?: boolean }} Spot
 *   isInBook 书里有这段话，哪怕不知道在哪里；isWhole 不知道在章内的位置，核对整章
 * @typedef {{
 *   heading: string, order: number | null, focus: number, isPage: boolean, trail: Trail,
 * }} Place heading 本地的章节标题；order 是本地章节的序号；focus 是正在读的位置，0～1
 * @typedef {{
 *   chapters: Map<number, number[]>, recent: number[], offset: number,
 * }} Trail 这本书读过的地方：本地章节 → 书城章节；最近读过的几章；上一屏在书城版里的位置
 */

const ZONE = 2500;
const MAX_PROBES = 8;
/** 完全没有线索时换几轮不同的句子 */
const ROUNDS = 3;
/** 问过这么多句都没有，书里就是没有 */
const ENOUGH = 4;
const MAX_GUESSES = 4;
/** 正文里夹着或连着的整章，最多再补这么多 */
const MAX_NEIGHBORS = 12;
/** 已知的几章之外，还多出这么多字没有着落，就看看相邻的章节 */
const UNCOVERED = 300;
/** 核实一章时取多少处划线的原文；一屏只是一章的一小部分，要多取一些才碰得上 */
const SAMPLE = { page: 60, chapter: 10 };
const MIN_PROOF = 6;

/** 每个字在书城版里最多占到的位置，留足标签与标点的余量 */
const SPREAD = 3;
const SLACK = 400;
/** 一次最多核对这么多处 */
const LIMIT = { page: 120, chapter: 400 };
const RECENT = 3;
/** 书城版可能修订，存在本机的位置隔一段时间重新找 */
const SPOT_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/** @returns {Trail} */
export const createTrail = () => ({ chapters: new Map(), recent: [], offset: 0 });

/** 「第十二章 风雪山神庙」与「风雪山神庙」是同一章 @param {string} title */
const bareTitle = (title) => normalize(title.replace(/^\s*(?:正文\s*)?第\s*[\d〇零一二三四五六七八九十百千两]+\s*[章节回卷部篇集]/, ''));

/** @param {{ library: Library, archive: import('./archive.js').Archive, vault: import('./vault.js').Vault }} deps */
export function createMatcher({ library, archive, vault }) {
  /** 一段正文 → 位置，翻回来时不必再找 @type {ChapterCache<Spot>} */
  const spots = new ChapterCache(120, 60 * 60 * 1000);
  const keyOf = (/** @type {string} */ book, /** @type {TextIndex} */ { text }) => `${book}|${text.length}|${text.slice(0, 24)}|${text.slice(text.length >> 1, (text.length >> 1) + 24)}|${text.slice(-24)}`;

  /** 用已经取到的原文比对，不发请求 @param {string} book @param {TextIndex} index @param {number[]} uids @param {boolean} [isNear] 多半就是这几章 */
  function alignKnown(book, index, uids, isNear = false) {
    const quotes = uids.flatMap((uid) => [...(archive.get(book, uid)?.quotes.values() ?? [])].filter((q) => q !== null));
    if (!quotes.length) return [];
    const { anchors } = align(index, quotes);
    return anchors.length || !isNear ? anchors : alignExactly(index, quotes);
  }

  /**
   * @param {string} book @param {TextIndex} index @param {Place} place @param {AbortSignal} signal
   * @param {(spot: Spot) => void} [onEarly] 只凭热门划线就能确定一部分时，先通知一次
   * @returns {Promise<Spot>}
   */
  async function findSpot(book, index, place, signal, onEarly) {
    const key = keyOf(book, index);
    const known = spots.get(key);
    if (known) return known;
    const saved = await vault.get(`spot|${key}`);
    if (saved && Date.now() - saved.at < SPOT_TTL_MS) {
      spots.set(key, saved.value);
      return saved.value;
    }
    let isReliable = true;
    const marks = await archive.marks(book, signal).catch((error) => {
      signal.throwIfAborted();
      isReliable = false;
      report('matcher.marks', error);
      return [];
    });
    let { anchors } = align(index, marks);
    if (!anchors.length) anchors.push(...alignKnown(book, index, place.trail.recent));

    if (anchors.length) onEarly?.({ anchors: [...anchors], isInBook: true });

    const probed = await probe(book, index, anchors, place, signal);
    anchors.push(...probed.anchors);
    let isWhole = false;
    if (anchors.length) anchors.push(...(await extend(book, index, anchors, place, signal)));
    // 换了几句都说没有，就是真的没有，不必再猜
    else if (probed.evidence || probed.asked < ENOUGH) ({ anchors, isWhole } = await guess(book, index, probed.evidence > 0, place, signal));

    /** @type {Spot} */
    const spot = { anchors, isInBook: anchors.length > 0 || probed.evidence > 0, isWhole };
    spots.set(key, spot);
    if (anchors.length && isReliable) void vault.set(`spot|${key}`, spot);
    return spot;
  }

  /**
   * 热门划线没有覆盖到的地方，取几句话去书内搜索
   * @param {string} book @param {TextIndex} index @param {Anchor[]} known @param {Place} place @param {AbortSignal} signal
   */
  async function probe(book, index, known, place, signal) {
    const zones = place.isPage ? 2 : Math.min(MAX_PROBES, Math.max(3, Math.ceil(index.text.length / ZONE)));
    const size = index.text.length / zones;
    const covered = new Set(known.map((a) => Math.min(zones - 1, Math.floor(a.at / size))));
    const chapters = new Set(known.map((a) => a.chapterUid));
    /** @type {Anchor[]} */
    const anchors = [];
    let evidence = 0;
    let asked = 0;
    let failures = 0;
    /** @type {unknown} */
    let lastError;
    for (let round = 0; round < ROUNDS; round++) {
      const probes = pickProbes(index, zones, round).filter((p) => !covered.has(Math.min(zones - 1, Math.floor(p.at / size))));
      // 一屏里已经有一处确定，另一处多半在同一章，不必再问
      if (!probes.length || (place.isPage && known.length > 1)) break;
      const hits = await mapLimited(probes, 3, (p) => library.findInBook(book, p.text, signal), signal).catch((error) => {
        signal.throwIfAborted();
        lastError = error;
        failures++;
        return [];
      });
      hits.forEach((hit, i) => {
        if (hit) asked++;
        if (!hit?.total) return;
        evidence++;
        const { places } = hit;
        // 在书里重复出现的句子，只有恰好一处落在已知的章节时才可信
        const nearby = places.filter((p) => chapters.has(p.chapterUid) || place.trail.recent.includes(p.chapterUid));
        const found = hit.total === 1 && places.length === 1 ? places[0] : nearby.length === 1 ? nearby[0] : null;
        if (found) anchors.push({ ...found, at: probes[i].at });
      });
      if (known.length || anchors.length || evidence > 1) break;
    }
    // 接口不通与「书里没有」是两回事
    if (failures && !known.length && !anchors.length && !evidence) throw lastError;
    return { anchors, evidence, asked };
  }

  /** 目录与每章的次序。取不到时返回空目录 @param {string} book @param {AbortSignal} signal */
  async function outline(book, signal) {
    const toc = await archive.toc(book, signal).catch((error) => {
      signal.throwIfAborted();
      report('matcher.toc', error);
      return [];
    });
    return { toc, position: new Map(toc.map(({ uid }, i) => [uid, i])) };
  }

  /**
   * 导入的一章可能连着书城版的好几章，其中一些没有热门划线。补上夹在中间的，以及前后还有大段文字没有着落时的相邻章节
   * @param {string} book @param {TextIndex} index @param {Anchor[]} known @param {Place} place @param {AbortSignal} signal
   * @returns {Promise<Anchor[]>}
   */
  async function extend(book, index, known, place, signal) {
    const sorted = [...known].sort((a, b) => a.at - b.at);
    const { toc, position } = await outline(book, signal);
    const uids = [...new Set(sorted.map((a) => a.chapterUid))].filter((uid) => position.has(uid));
    if (!uids.length) return [];
    const places = uids.map((uid) => /** @type {number} */ (position.get(uid)));
    const [low, high] = [Math.min(...places), Math.max(...places)];
    // 相隔太远说明其中有的只是引用了别处的句子
    if (high - low > MAX_NEIGHBORS) return [];
    /** @type {number[]} */
    const wanted = [];
    for (let i = low + 1; i < high; i++) if (!places.includes(i)) wanted.push(i);

    // 书城版的位置把标签也算在内，实际的字数只会更少
    const first = sorted[0];
    for (let i = low - 1, spare = first.at - first.offset; i >= 0 && spare > UNCOVERED && wanted.length < MAX_NEIGHBORS; i--) {
      wanted.push(i);
      spare -= toc[i].words || UNCOVERED;
    }
    const last = sorted[sorted.length - 1];
    const behind = toc[high].words ? Math.max(0, toc[high].words - last.offset * 0.6) : Infinity;
    for (let i = high + 1, spare = index.text.length - last.at - behind; i < toc.length && spare > UNCOVERED && wanted.length < MAX_NEIGHBORS; i++) {
      wanted.push(i);
      spare -= toc[i].words || UNCOVERED;
    }
    const found = await mapLimited(wanted, 2, (i) => verify(book, toc[i].uid, index, place, true, signal), signal);
    return found.flatMap((anchors) => anchors ?? []);
  }

  /**
   * 完全没有线索时，猜可能是哪一章，取一些划线的原文，在正文里找得到才算数
   * @param {string} book @param {TextIndex} index @param {boolean} isInBook 已知书里有这段话
   * @param {Place} place @param {AbortSignal} signal
   * @returns {Promise<{ anchors: Anchor[], isWhole: boolean }>}
   */
  async function guess(book, index, isInBook, place, signal) {
    const { trail } = place;
    const { toc, position } = await outline(book, signal);
    /** @type {number[]} */
    const candidates = [];
    /** 标题唯一相同的一章 @type {number | null} */
    let namesake = null;
    const add = (/** @type {number | undefined} */ i) => {
      const uid = i === undefined ? undefined : toc[i]?.uid;
      if (uid !== undefined && !candidates.includes(uid)) candidates.push(uid);
    };
    // 标题相同
    const heading = bareTitle(place.heading);
    if (heading.length >= 2) {
      const far = (/** @type {number} */ i) => Math.abs(i - (place.order ?? 0));
      const scored = toc.map(({ title }, i) => ({ i, score: titleSimilarity(heading, bareTitle(title)) })).filter((t) => t.score > 0.6);
      scored.sort((a, b) => b.score - a.score || far(a.i) - far(b.i));
      for (const { i } of scored.slice(0, 2)) add(i);
      if (scored.length === 1 || scored[0]?.score > (scored[1]?.score ?? 0)) namesake = toc[scored[0].i].uid;
    }
    // 接着上次读到的地方
    if (place.isPage) for (const uid of trail.recent.slice(0, 1)) for (const step of [0, 1, -1]) add((position.get(uid) ?? NaN) + step);
    else if (place.order !== null) {
      for (const step of [1, -1, 2, -2, 3, -3]) {
        const uids = trail.chapters.get(place.order - step);
        const edge = uids?.at(step > 0 ? -1 : 0);
        if (edge !== undefined) add((position.get(edge) ?? NaN) + step);
      }
    }

    /** @param {number[]} uids @returns {Promise<Anchor[]>} */
    const firstOf = async (uids) => {
      for (const uid of uids) {
        const anchors = await verify(book, uid, index, place, isInBook && (uid === namesake || trail.recent.includes(uid)), signal);
        if (anchors.length) return anchors;
      }
      return [];
    };
    const likely = candidates.slice(0, MAX_GUESSES);
    let anchors = await firstOf(likely);
    if (anchors.length || !isInBook) return { anchors, isWhole: false };

    // 全站搜索的结果里带有章节，没有阅读权限的也一样
    const found = await findChapter(book, index, signal);
    anchors = await firstOf(found.filter((uid) => !likely.includes(uid)));
    if (anchors.length) return { anchors, isWhole: false };
    // 书里有这段话，又能确定是哪一章，只是还没有碰上落在这里的划线：核对整章
    const uid = found[0] ?? namesake;
    return uid === null ? { anchors, isWhole: false } : { anchors: [{ chapterUid: uid, offset: 0, at: 0 }], isWhole: true };
  }

  /** 用全站搜索查一句话在这本书的哪一章 @param {string} book @param {TextIndex} index @param {AbortSignal} signal @returns {Promise<number[]>} */
  async function findChapter(book, index, signal) {
    const probes = pickProbes(index, 2);
    const results = await mapLimited(probes, 2, (p) => library.searchStore(p.text, signal), signal).catch((error) => {
      signal.throwIfAborted();
      report('matcher.findChapter', error);
      return [];
    });
    const uids = results.flatMap((list) => list ?? []).filter((b) => b.id === book && b.chapterUid !== null).map((b) => Number(b.chapterUid));
    return [...new Set(uids)];
  }

  /** @param {string} book @param {number} uid @param {TextIndex} index @param {Place} place @param {boolean} isNear @param {AbortSignal} signal */
  async function verify(book, uid, index, place, isNear, signal) {
    try {
      const chapter = await archive.load(book, uid, signal);
      const known = alignKnown(book, index, [uid], isNear);
      if (known.length) return known;
      const sample = chapter.underlines
        .filter((u) => !chapter.quotes.has(rangeKey(u)) && u.end - u.start >= MIN_PROOF)
        // 接着上一屏的位置往后找；没有时先试长句，长句更能说明问题
        .sort((a, b) =>
          place.isPage && place.trail.recent[0] === uid
            ? Math.abs(a.start - place.trail.offset) - Math.abs(b.start - place.trail.offset)
            : b.end - b.start - (a.end - a.start)
        )
        .slice(0, place.isPage ? SAMPLE.page : SAMPLE.chapter)
        .map((u) => ({ ...u, chapterUid: uid }));
      if (!sample.length) return [];
      await collectQuotes(library, book, sample, signal, (quotes, answered) => archive.store(book, quotes, answered));
      return alignKnown(book, index, [uid], isNear);
    } catch (error) {
      signal.throwIfAborted();
      report('matcher.verify', error);
      return [];
    }
  }

  /**
   * 正文可能只是书城版一章里的一部分，用对照点估算范围，不去核对明显在外面的划线
   * @param {Anchor[]} anchors 同一章的 @param {number} length
   */
  function windowOf(anchors, length) {
    const chain = consistentChain(anchors);
    const first = chain[0];
    const last = chain[chain.length - 1];
    return { low: first.offset - first.at * SPREAD - SLACK, high: last.offset + (length - last.at) * SPREAD + SLACK };
  }

  /**
   * 已经有原文的划线，以及还要去问的
   * @param {string} book @param {TextIndex} index @param {Spot} spot @param {Place} place
   */
  function select(book, index, { anchors, isWhole }, place) {
    const { length } = index.text;
    /** @type {({ chapterUid: number, distance: number } & Underline)[]} */
    let wanted = [];
    for (const chapterUid of new Set(anchors.map((a) => a.chapterUid))) {
      const here = anchors.filter((a) => a.chapterUid === chapterUid);
      const { low, high } = isWhole ? { low: -Infinity, high: Infinity } : windowOf(here, length);
      // 从正在读的地方向两边取，眼前的划线最先出现
      const near = here.reduce((a, b) => (Math.abs(b.at - place.focus * length) < Math.abs(a.at - place.focus * length) ? b : a));
      for (const u of archive.get(book, chapterUid)?.underlines ?? []) {
        if (u.end > low && u.start < high) wanted.push({ ...u, chapterUid, distance: Math.abs(u.start - near.offset) + Math.abs(near.at - place.focus * length) });
      }
    }
    const limit = place.isPage && !isWhole ? LIMIT.page : LIMIT.chapter;
    if (wanted.length > limit) wanted = wanted.sort((a, b) => (place.isPage ? a.distance - b.distance : b.count - a.count)).slice(0, limit);
    wanted.sort((a, b) => a.distance - b.distance);
    /** @type {Quote[]} */
    const quotes = [];
    const pending = wanted.filter((u) => {
      const quote = archive.get(book, u.chapterUid)?.quotes.get(rangeKey(u));
      if (quote) quotes.push(quote);
      return quote === undefined;
    });
    return { quotes, pending, total: wanted.length };
  }

  /** 记下读到了哪里，下一章、下一屏从这里接着找 @param {Spot} spot @param {Place} place */
  function remember({ anchors }, { trail, order, isPage }) {
    const uids = [...new Set([...anchors].sort((a, b) => a.at - b.at).map((a) => a.chapterUid))];
    if (!uids.length) return;
    if (order !== null && !isPage) trail.chapters.set(order, uids);
    trail.recent = [...uids, ...trail.recent.filter((uid) => !uids.includes(uid))].slice(0, RECENT);
    trail.offset = Math.max(...anchors.map((a) => a.offset));
  }

  return {
    findSpot,

    /**
     * 位置还没有全部确定时，先给出已经有原文的那些
     * @param {string} book @param {TextIndex} index @param {Spot} spot @param {Place} place @param {AbortSignal} signal @returns {Promise<PageQuotes>}
     */
    async preview(book, index, spot, place, signal) {
      await mapLimited([...new Set(spot.anchors.map((a) => a.chapterUid))], 2, (uid) => archive.load(book, uid, signal), signal);
      const { quotes, total } = select(book, index, spot, place);
      return { quotes, anchors: spot.anchors, done: quotes.length, total };
    },

    /** 不发请求，只用已经取到的 @param {string} book @param {TextIndex} index @param {Place} place @returns {PageQuotes} */
    peek(book, index, place) {
      let spot = spots.get(keyOf(book, index));
      if (!spot) {
        const { recent } = place.trail;
        const anchors = align(index, archive.knownMarks(book)).anchors;
        spot = { anchors: anchors.length ? anchors : alignKnown(book, index, recent, true), isInBook: true };
        // 说不准在哪里时，把刚读过的几章都拿来试，放不放得下由 locate.js 决定
        if (!spot.anchors.length) spot = { anchors: recent.map((uid) => ({ chapterUid: uid, offset: 0, at: 0 })), isInBook: true, isWhole: true };
      }
      return { quotes: select(book, index, spot, place).quotes, anchors: spot.anchors, done: 0, total: 0 };
    },

    /**
     * 取回这段正文里全部划线的原文，边取边通知
     * @param {string} book @param {TextIndex} index @param {Spot} spot @param {Place} place
     * @param {AbortSignal} signal @param {(page: PageQuotes) => void} onUpdate @returns {Promise<PageQuotes>}
     */
    async collect(book, index, spot, place, signal, onUpdate) {
      const { anchors } = spot;
      const uids = [...new Set(anchors.map((a) => a.chapterUid))];
      await mapLimited(uids, 2, (uid) => archive.load(book, uid, signal), signal);
      remember(spot, place);
      const { pending } = select(book, index, spot, place);
      let left = pending.length;
      const current = () => {
        const { quotes, total } = select(book, index, spot, place);
        return { quotes, anchors, done: total - left, total };
      };
      if (pending.length) {
        onUpdate(current());
        await collectQuotes(library, book, pending, signal, (quotes, answered) => {
          archive.store(book, quotes, answered);
          left -= answered.length;
          onUpdate(current());
        }).catch((error) => {
          signal.throwIfAborted();
          // 已经有一部分可以显示时，取不到的就算了
          if (!current().quotes.length) throw error;
          report('matcher.collect', error);
        });
        archive.save(book, uids);
      }
      const result = current();
      // 个别取不回来的不再等待
      return { ...result, done: result.total };
    },

    /** @param {string} book */
    forget(book) {
      spots.deleteWhere((key) => key.startsWith(`${book}|`));
      void vault.deletePrefix(`spot|${book}|`);
    },
  };
}

/** @typedef {ReturnType<typeof createMatcher>} Matcher */
