import { normalize, weigh } from './text.js';

/**
 * 在导入书的正文里找到书城版的划线。
 *
 * 大部分划线能逐字找到，而且只出现一次，它们互相印证，构成两个版本之间的对照点。
 * 剩下的分两种：重复出现的短句，按前后对照点推算应在哪一处；有错字或修订的长句，
 * 按三字片段的重合程度找最接近的位置。都不满足时宁可不标，也不标错。
 *
 * @typedef {{ bookId: string, chapterUid: number, start: number, end: number, text: string, key?: string }} Quote
 *   书城版的一处划线。start / end 是它在书城版里的位置
 * @typedef {{ chapterUid: number, offset: number, at: number }} Anchor
 *   对照点：书城版 offset 处的文字，在本地归一化全文的 at 处
 * @typedef {{ quote: Quote, from: number, to: number }} Located
 */

const MIN_KEY = 2;
/** 达到这个长度的句子只出现一次时，可以直接采信 */
const TRUSTED = 12;
/** 达到这个长度的句子可以作为对照点 */
const ANCHORING = 6;
/** 达到这个长度的句子才允许不完全一致 */
const FUZZY = 10;
const FUZZY_RATIO = 0.5;
const GRAM = 3;
const MAX_OCCURRENCES = 80;
/** 没有足够对照点时的估计：书城版的位置按带标签的原文计算，比纯文字长 */
const DEFAULT_RATE = 0.7;

/** @param {string} text @param {string} key */
function occurrences(text, key) {
  const found = [];
  for (let i = text.indexOf(key); i !== -1 && found.length < MAX_OCCURRENCES; i = text.indexOf(key, i + 1)) found.push(i);
  return found;
}

/**
 * 去掉互相矛盾的对照点：两个版本的先后顺序应当一致，取能保持一致的最多的一组。
 * @param {Anchor[]} anchors
 */
export function consistentChain(anchors) {
  const sorted = [...anchors].sort((a, b) => a.offset - b.offset || a.at - b.at);
  /** 长度为 i+1 的链，末尾 at 最小的那个点 @type {number[]} */
  const tails = [];
  const previous = new Array(sorted.length).fill(-1);
  sorted.forEach(({ at }, i) => {
    let low = 0;
    let high = tails.length;
    while (low < high) {
      const mid = (low + high) >> 1;
      if (sorted[tails[mid]].at <= at) low = mid + 1;
      else high = mid;
    }
    if (low) previous[i] = tails[low - 1];
    tails[low] = i;
  });
  const chain = [];
  for (let i = tails.at(-1) ?? -1; i !== -1; i = previous[i]) chain.push(sorted[i]);
  return chain.reverse();
}

/** 划线的起止是否算上标点，各处并不统一，允许差这么多 */
const SLOP = 2;

/**
 * 书城版的一处划线大致对应本地的哪里，以及它一定落在哪两个对照点之间。
 * @param {Anchor[]} chain @param {Quote} quote @param {number} length 本地全文长度
 */
function project(chain, { start, end }, length) {
  if (!chain.length) return null;
  const before = chain.findLast((a) => a.offset <= start + SLOP);
  const after = chain.find((a) => a.offset >= end - SLOP);
  let at;
  if (before && after) {
    const gap = after.offset - before.offset;
    at = gap > 0 ? before.at + ((after.at - before.at) * Math.max(0, start - before.offset)) / gap : before.at;
  } else {
    const near = before ?? after ?? chain[0];
    const span = chain[chain.length - 1].offset - chain[0].offset;
    const rate = span > 200 ? (chain[chain.length - 1].at - chain[0].at) / span : DEFAULT_RATE;
    at = near.at + (start - near.offset) * rate;
  }
  return { at, low: before ? before.at : 0, high: after ? after.at : length };
}

/** 同一章会边取边定位，只记住最近一次的全文 @type {{ text: string, index: Map<string, number[]> } | null} */
let lastGrams = null;

/** 三字片段 → 出现的位置 @param {string} text */
function gramIndex(text) {
  if (lastGrams?.text === text) return lastGrams.index;
  /** @type {Map<string, number[]>} */
  const index = new Map();
  for (let i = 0; i + GRAM <= text.length; i++) {
    const gram = text.slice(i, i + GRAM);
    const list = index.get(gram);
    if (list) list.push(i);
    else index.set(gram, [i]);
  }
  lastGrams = { text, index };
  return index;
}

/**
 * 找与 key 最接近的一段。真正对应的位置上，各片段的「正文位置 − 句内位置」几乎相同。
 * @param {Map<string, number[]>} grams @param {string} key @param {number} low @param {number} high
 */
function findSimilar(grams, key, low, high) {
  /** @type {{ shift: number, i: number, p: number }[]} */
  const votes = [];
  const total = key.length - GRAM + 1;
  for (let i = 0; i < total; i++) {
    for (const p of grams.get(key.slice(i, i + GRAM)) ?? []) if (p >= low && p < high) votes.push({ shift: p - i, i, p });
  }
  votes.sort((a, b) => a.shift - b.shift);

  // 允许漏字、多字造成的少量错位
  const drift = Math.max(3, Math.floor(key.length * 0.12));
  let best = { size: 0, from: 0, to: 0 };
  for (let from = 0, to = 0; from < votes.length; from++) {
    while (to < votes.length && votes[to].shift - votes[from].shift <= drift) to++;
    const size = new Set(votes.slice(from, to).map((v) => v.i)).size;
    if (size > best.size) best = { size, from, to };
  }
  if (best.size / total < FUZZY_RATIO) return null;

  const cluster = votes.slice(best.from, best.to);
  const head = cluster.reduce((a, b) => (b.i < a.i ? b : a));
  const tail = cluster.reduce((a, b) => (b.i > a.i ? b : a));
  return { from: head.p - head.i, to: tail.p + (key.length - tail.i), drift };
}

/** 不完全一致时起止会差一两个字，用首尾两个字对准 @param {string} text @param {string} pair @param {number} near @param {number} reach */
function snap(text, pair, near, reach) {
  for (let d = 0; d <= reach; d++) {
    if (text.startsWith(pair, near - d)) return near - d;
    if (text.startsWith(pair, near + d)) return near + d;
  }
  return near;
}

/** 被页边截断的句子，至少露出这么多字才标出来 */
const MIN_VISIBLE = 5;

/**
 * 分页显示时，句子可能从上一页延续过来，或在下一页才结束。找出露在这一页首尾的部分。
 * @param {string} text 这一页的归一化文字 @param {Quote[]} quotes @returns {Located[]}
 */
export function locateAtEdges(text, quotes) {
  /** @type {Located[]} */
  const located = [];
  for (const quote of quotes) {
    const key = (quote.key ??= normalize(quote.text));
    // 字母文字的几个字母说明不了什么，按分量折算
    const least = Math.ceil((MIN_VISIBLE * key.length) / (weigh(key) || 1));
    for (let n = Math.min(key.length - 1, text.length); n >= least; n--) {
      if (text.endsWith(key.slice(0, n))) {
        located.push({ quote, from: text.length - n, to: text.length });
        break;
      }
      if (text.startsWith(key.slice(-n))) {
        located.push({ quote, from: 0, to: n });
        break;
      }
    }
    // 句子比一整页还长
    if (key.length > text.length && text.length >= MIN_VISIBLE && key.includes(text)) located.push({ quote, from: 0, to: text.length });
  }
  return located;
}

/**
 * @param {string} text 本地归一化全文 @param {Quote[]} quotes @param {Anchor[]} [anchors] 已知的对照点
 * @returns {Located[]}
 */
export function locateQuotes(text, quotes, anchors = []) {
  /** @type {Located[]} */
  const located = [];
  /** @type {Map<string, number[]> | null} */
  let grams = null;

  for (const uid of new Set(quotes.map((q) => q.chapterUid))) {
    const items = quotes
      .filter((quote) => quote.chapterUid === uid)
      .map((quote) => {
        const key = (quote.key ??= normalize(quote.text));
        return { quote, key, places: key.length >= MIN_KEY ? occurrences(text, key) : [] };
      });
    const known = anchors.filter((a) => a.chapterUid === uid);
    /** 已确定的划线，首尾都是对照点 @type {Anchor[]} */
    const settled = [];
    const accept = (/** @type {Quote} */ quote, /** @type {number} */ from, /** @type {number} */ to) => {
      const range = { quote, from: Math.max(0, from), to: Math.min(text.length, to) };
      if (range.from >= range.to) return;
      located.push(range);
      settled.push({ chapterUid: uid, offset: quote.start, at: range.from }, { chapterUid: uid, offset: quote.end, at: range.to });
    };
    const inWindow = (/** @type {number[]} */ places, /** @type {number} */ size, /** @type {{ low: number, high: number }} */ w) =>
      places.filter((p) => p >= w.low - SLOP && p + size <= w.high + SLOP);

    // 一、只出现一次的长句
    const unique = items.filter(({ key, places }) => places.length === 1 && weigh(key) >= ANCHORING);
    const chain = consistentChain([...known, ...unique.map(({ quote, places }) => ({ chapterUid: uid, offset: quote.start, at: places[0] }))]);
    const trusted = new Set(chain.map((a) => `${a.offset}|${a.at}`));
    for (const { quote, key, places } of unique) {
      if (weigh(key) >= TRUSTED || (chain.length > 1 && trusted.has(`${quote.start}|${places[0]}`))) accept(quote, places[0], places[0] + key.length);
    }

    // 二、有错字或修订的长句
    for (const { quote, key, places } of items) {
      if (places.length || weigh(key) < FUZZY) continue;
      grams ??= gramIndex(text);
      const margin = key.length + 40;
      const window = project(chain, quote, text.length);
      const similar = findSimilar(grams, key, window ? window.low - margin : 0, window ? window.high + margin : text.length);
      if (!similar) continue;
      const from = snap(text, key.slice(0, 2), similar.from, similar.drift);
      const to = snap(text, key.slice(-2), similar.to - 2, similar.drift) + 2;
      accept(quote, from, to);
    }

    // 三、短句与重复出现的句子：前后都确定之后，看它夹在哪里
    const done = new Set(located.map((l) => l.quote));
    const bounds = consistentChain([...known, ...settled]);
    for (const { quote, key, places } of items) {
      if (!places.length || done.has(quote)) continue;
      const window = project(bounds, quote, text.length);
      if (!window) continue;
      const [first, second] = inWindow(places, key.length, window).sort((a, b) => Math.abs(a - window.at) - Math.abs(b - window.at));
      if (first === undefined) continue;
      // 两处差不多远时无从分辨
      if (second !== undefined && Math.abs(first - window.at) * 2 > Math.abs(second - window.at)) continue;
      accept(quote, first, first + key.length);
    }
  }
  return located;
}
