import { consistentChain } from './locate.js';
import { normalize, weigh } from './text.js';

/**
 * 拿整本书的热门划线与本地的一段正文比对，看它对应书城版的哪几章。
 *
 * 把正文切成 6 字片段建立索引，每条划线数一数有多少片段落在同一处。
 * 全部在本地进行，不发请求；个别错字、修订只影响少数片段。
 *
 * @typedef {import('./locate.js').Quote} Quote
 * @typedef {import('./locate.js').Anchor} Anchor
 * @typedef {import('./text.js').TextIndex} TextIndex
 * @typedef {{ anchors: Anchor[], weight: number, count: number }} Alignment weight 是对得上的片段总数，count 是对得上的划线数
 */

const SHINGLE = 6;
/** 太短的句子到处都有，不作依据 */
const MIN_KEY = 8;
const MIN_RATIO = 0.5;
/** 一章至少有这么多片段对得上才算数，相当于一句 13 个字以上的原文 */
const MIN_CHAPTER_WEIGHT = 8;

/** 6 字片段 → 在正文里的位置；重复出现的记为 -1 @type {WeakMap<TextIndex, Map<string, number>>} */
const indexes = new WeakMap();

/** @param {TextIndex} index */
function shinglesOf(index) {
  let shingles = indexes.get(index);
  if (!shingles) {
    shingles = new Map();
    for (let i = 0; i + SHINGLE <= index.text.length; i++) {
      const key = index.text.slice(i, i + SHINGLE);
      shingles.set(key, shingles.has(key) ? -1 : i);
    }
    indexes.set(index, shingles);
  }
  return shingles;
}

/** 已经知道就在这附近时，短句也可以作依据，但必须逐字相同，而且只出现一次 */
const MIN_EXACT = 5;

/** @param {TextIndex} index @param {Quote[]} quotes @returns {Anchor[]} */
export function alignExactly({ text }, quotes) {
  /** @type {Anchor[]} */
  const anchors = [];
  for (const quote of quotes) {
    const key = (quote.key ??= normalize(quote.text));
    const at = weigh(key) < MIN_EXACT ? -1 : text.indexOf(key);
    if (at !== -1 && text.indexOf(key, at + 1) === -1) anchors.push({ chapterUid: quote.chapterUid, offset: quote.start, at });
  }
  return consistentChain(anchors);
}

/** @param {TextIndex} index @param {Quote[]} marks @returns {Alignment} */
export function align(index, marks) {
  const shingles = shinglesOf(index);
  /** @type {Map<number, { anchor: Anchor, weight: number }[]>} */
  const byChapter = new Map();
  for (const mark of marks) {
    const key = (mark.key ??= normalize(mark.text));
    if (weigh(key) < MIN_KEY) continue;
    /** @type {number[]} */
    const shifts = [];
    for (let i = 0; i + SHINGLE <= key.length; i++) {
      const at = shingles.get(key.slice(i, i + SHINGLE));
      if (at !== undefined && at >= 0) shifts.push(at - i);
    }
    const total = key.length - SHINGLE + 1;
    if (shifts.length < total * MIN_RATIO) continue;
    shifts.sort((a, b) => a - b);
    const middle = shifts[shifts.length >> 1];
    const drift = 2 + key.length * 0.1;
    const aligned = shifts.filter((s) => Math.abs(s - middle) <= drift);
    if (aligned.length < total * MIN_RATIO) continue;
    const list = byChapter.get(mark.chapterUid) ?? [];
    list.push({ anchor: { chapterUid: mark.chapterUid, offset: mark.start, at: Math.max(0, aligned[0]) }, weight: (aligned.length * weigh(key)) / key.length });
    byChapter.set(mark.chapterUid, list);
  }

  /** @type {Alignment} */
  const result = { anchors: [], weight: 0, count: 0 };
  for (const list of byChapter.values()) {
    // 先后顺序也要一致，偶然相同的句子会在这里被排除
    const chain = new Set(consistentChain(list.map((item) => item.anchor)));
    const kept = list.filter((item) => chain.has(item.anchor));
    const weight = kept.reduce((sum, item) => sum + item.weight, 0);
    if (weight < MIN_CHAPTER_WEIGHT) continue;
    result.anchors.push(...kept.map((item) => item.anchor));
    result.weight += weight;
    result.count += kept.length;
  }
  return result;
}
