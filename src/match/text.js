import { isTraditional, isUnstable, simplify, unify } from './variants.js';

/**
 * 正文的比对形式。
 *
 * 同一本书的不同版本，标点、空白、全半角、繁简和换行常有出入，文字本身却基本一致。
 * 因此比对时只保留汉字、字母与数字，统一成简体，同时记下每个字来自哪个排版对象，找到后可以原路返回。
 *
 * @typedef {{ text?: string, offset?: number }} ContentObj 阅读器排版后的文字对象
 * @typedef {{ objs: ContentObj[], size: number, text: string, owner: Int32Array, breaks: Uint8Array }} TextIndex
 *   text 为归一化后的全文；owner[i] 是第 i 个字所在对象的下标；breaks[i] 是第 i 个字之前的停顿，见 BREAK
 * @typedef {{ text: string, at: number }} Probe 一小段原文，at 是它在归一化全文中的位置
 */

const WORD = /[\p{L}\p{N}]/u;
/** 插图在划线原文里的占位文字，正文里没有对应内容 */
const PLACEHOLDER = /\[插图\]/g;
/** 注释号：[12]、〔三〕、①、上标数字。各版本有无注释不同，不算正文 */
const NOTE = /[[【〔(（]\s*(?:\d{1,3}|[一二三四五六七八九十]{1,3})\s*[\]】〕)）]|[\u2460-\u2473\u24EA\u2776-\u277F\u00B9\u00B2\u00B3\u2070-\u2079]+/g;

/** 两个字之间的停顿：没有、句中标点、句末、换段 */
const BREAK = { none: 0, clause: 1, sentence: 2, paragraph: 3 };
const SENTENCE_END = /[。！？；…!?;”’」』"]/;

/** @param {number} code */
const isHan = (code) => code >= 0x3400 && code <= 0x9fff;

/** @param {string} char 单个字符 @returns {string} 归一化结果，标点与空白为空串 */
function fold(char) {
  const code = /** @type {number} */ (char.codePointAt(0));
  if (isHan(code)) return unify(char);
  let out = '';
  for (const c of char.normalize('NFKC').toLowerCase()) if (WORD.test(c)) out += unify(c);
  return out;
}

/** 一段归一化文字的分量，以汉字计。字母文字的一个词相当于一两个汉字 @param {string} key */
export const weigh = (key) => (key && !isHan(key.charCodeAt(0)) && !isHan(key.charCodeAt(key.length >> 1)) ? key.length / 2.5 : key.length);

/** @param {string} text */
export function normalize(text) {
  let out = '';
  for (const char of text.replace(PLACEHOLDER, '').replace(NOTE, '')) out += fold(char);
  return out;
}

/** 排版不变时对象数组也不变，不必重复建立索引 @type {WeakMap<ContentObj[], TextIndex>} */
const indexes = new WeakMap();

/** @param {ContentObj[]} objs @returns {TextIndex} */
export function indexText(objs) {
  const known = indexes.get(objs);
  if (known?.size === objs.length) return known;

  // 先拼成整段再去掉注释号，它的几个字符分属不同的对象
  let raw = '';
  /** @type {number[]} */
  const rawOwner = [];
  /** 换段的位置 @type {Set<number>} */
  const starts = new Set();
  let expected = NaN;
  for (let i = 0; i < objs.length; i++) {
    const { text, offset } = objs[i] ?? {};
    if (typeof text !== 'string') continue;
    // 位置不连续说明中间隔着标签，通常是换了段落
    if (typeof offset === 'number') {
      if (offset !== expected) starts.add(raw.length);
      expected = offset + text.length;
    }
    for (let n = 0; n < text.length; n++) rawOwner.push(i);
    raw += text;
  }
  const skipped = new Uint8Array(raw.length);
  for (const note of raw.matchAll(NOTE)) skipped.fill(1, note.index, note.index + note[0].length);

  let text = '';
  /** @type {number[]} */
  const owner = [];
  /** @type {number[]} */
  const breaks = [];
  let pause = BREAK.paragraph;
  for (let i = 0; i < raw.length; ) {
    if (starts.has(i)) pause = BREAK.paragraph;
    const char = String.fromCodePoint(/** @type {number} */ (raw.codePointAt(i)));
    const folded = skipped[i] ? '' : fold(char);
    for (let n = 0; n < folded.length; n++) {
      owner.push(rawOwner[i]);
      breaks.push(n ? BREAK.none : pause);
    }
    text += folded;
    if (folded) pause = BREAK.none;
    else if (!skipped[i] && char.trim()) pause = Math.max(pause, SENTENCE_END.test(char) ? BREAK.sentence : BREAK.clause);
    i += char.length;
  }
  const index = { objs, size: objs.length, text, owner: Int32Array.from(owner), breaks: Uint8Array.from(breaks) };
  indexes.set(objs, index);
  return index;
}

/**
 * 探针的长度。书内搜索忽略标点，却不容许错一个字：长了容易碰上版本差异，短了会在别处重复。
 * 字母文字的一个词相当于一两个汉字，需要更长的片段。
 */
const HAN_PROBE = 12;
const LATIN_PROBE = 36;
const MIN_PROBE = 6;
const MIN_LATIN_PROBE = 14;

/** 整篇是不是繁体，每篇只判断一次 @type {WeakMap<TextIndex, boolean>} */
const traditional = new WeakMap();

/** @param {TextIndex} index */
function isTraditionalText(index) {
  let known = traditional.get(index);
  if (known === undefined) {
    let count = 0;
    for (let i = 0; i < index.owner.length && count < 200; i += 3) if (isTraditional(index.objs[index.owner[i]].text ?? '')) count++;
    known = count * 3 > index.owner.length * 0.03;
    traditional.set(index, known);
  }
  return known;
}

/** 归一化全文中的一段 → 可以拿去搜索的写法：简体，汉字之间不留标点，字母文字保留空格 @param {TextIndex} index @param {number} from @param {number} to */
function searchable(index, from, to) {
  const { objs, owner } = index;
  const all = isTraditionalText(index);
  let out = '';
  for (let i = owner[from]; i <= owner[to - 1]; i++) {
    for (const char of objs[i]?.text ?? '') {
      if (fold(char)) out += simplify(char, all);
      else if (out && !out.endsWith(' ') && !isHan(/** @type {number} */ (out.codePointAt(out.length - 1))) && /[\s'’-]/.test(char)) out += /\s/.test(char) ? ' ' : char;
    }
  }
  return out.trim();
}

/**
 * 从正文里均匀地取几段原文，用来在书城里找到同一本书、同一章。
 * 只取在本章里不重复的片段，否则无法用来定位。
 * @param {TextIndex} index @param {number} count 把正文均分成几份，每份取一段
 * @param {number} [round] 第几轮。上一轮没有结果时，下一轮在同样的位置附近换一段
 * @returns {Probe[]}
 */
export function pickProbes(index, count, round = 0) {
  const { text, breaks } = index;
  if (!text) return [];
  // 开头多半是章节标题，编号写法各版本不同
  const secondParagraph = breaks.indexOf(BREAK.paragraph, 1);
  const from = secondParagraph > 0 && secondParagraph < 60 && text.length - secondParagraph >= HAN_PROBE ? secondParagraph : 0;
  const zones = Math.max(1, Math.min(count, Math.floor((text.length - from) / HAN_PROBE)));
  const zone = (text.length - from) / zones;
  /** @type {Probe[]} */
  const probes = [];
  /** 上一段取到了哪里，相互重叠的不能算两条证据 */
  let used = 0;
  for (let z = 0; z < zones; z++) {
    const range = [Math.max(used, Math.floor(from + zone * z)), Math.min(text.length, Math.floor(from + zone * (z + 1)))];
    // 先从句首里挑，整段没有标点时才考虑其他位置
    const chosen = choose(index, range[0], range[1], round, true) ?? choose(index, range[0], range[1], round, false);
    if (!chosen) continue;
    used = chosen.end;
    probes.push({ text: searchable(index, chosen.at, chosen.end), at: chosen.at });
  }
  return probes;
}

/** @param {TextIndex} index @param {number} from @param {number} to @param {number} rank 取第几合适的 @param {boolean} atBreaks 只从停顿之后开始 */
function choose(index, from, to, rank, atBreaks) {
  const { text, breaks } = index;
  /** @type {{ at: number, end: number, cost: number }[]} */
  const options = [];
  for (let at = from; at < to; at++) {
    if (atBreaks && !breaks[at]) continue;
    const isLatin = !isHan(text.charCodeAt(at));
    // 字母文字只能从词首开始、在词尾结束
    if (isLatin && !startsWord(index, at)) continue;
    let end = Math.min(text.length, at + (isLatin ? LATIN_PROBE : HAN_PROBE));
    if (isLatin) while (end < text.length && end > at && !startsWord(index, end)) end--;
    if (end - at < (isLatin ? MIN_LATIN_PROBE : MIN_PROBE)) continue;
    options.push({ at, end, cost: costOf(index, at, end) });
  }
  options.sort((a, b) => a.cost - b.cost);
  /** @type {typeof options} */
  const taken = [];
  for (const option of options) {
    if (taken.some((t) => option.at < t.end && option.end > t.at)) continue;
    const key = text.slice(option.at, option.end);
    if (text.indexOf(key) !== option.at || text.indexOf(key, option.at + 1) !== -1) continue;
    if (taken.push(option) > rank) return option;
  }
  return null;
}

/** @param {TextIndex} index @param {number} at */
const startsWord = ({ objs, owner, text, breaks }, at) => isHan(text.charCodeAt(at)) || breaks[at] > 0 || owner[at] - owner[at - 1] !== 1 || /^\s/.test(objs[owner[at]].text ?? '');

/** 一段原文有多不适合拿去搜索 @param {TextIndex} index @param {number} from @param {number} to */
function costOf({ text, breaks, objs, owner }, from, to) {
  let cost = breaks[from] ? 0 : 1.5;
  for (let i = from; i < to; i++) {
    // 跨过标点也能搜到，但停顿越大，两个版本断开的地方越可能不同
    if (i > from) cost += [0, 0.5, 2, 6][breaks[i]];
    if (isUnstable(objs[owner[i]].text ?? '')) cost += 3;
    if (text.charCodeAt(i) < 0x3a) cost += 2; // 数字在各版本里有的用汉字，有的用阿拉伯数字
  }
  return cost + Math.max(0, HAN_PROBE - (to - from)) * 0.8;
}

/** @param {string} raw @returns {string[]} 首个文字之前的标点 */
const leadingMarks = (raw) => {
  const marks = [];
  for (const char of raw.trim()) {
    if (fold(char)) break;
    if (char.trim()) marks.push(char);
  }
  return marks;
};

/**
 * 归一化全文中的一段 → 排版对象的下标范围。
 * 原文首尾带有引号、句号时一并包括进来，虚线的起止与书城版一致。
 * @param {TextIndex} index @param {number} from @param {number} to @param {string} raw 划线原文
 * @returns {{ start: number, end: number }}
 */
export function toObjRange({ objs, owner }, from, to, raw) {
  let start = owner[from];
  let end = owner[to - 1] + 1;
  const isMark = (/** @type {ContentObj | undefined} */ obj) => Boolean(obj?.text?.trim() && !normalize(obj.text));
  for (let n = leadingMarks(raw).length; n > 0 && isMark(objs[start - 1]); n--) start--;
  for (let n = leadingMarks([...raw].reverse().join('')).length; n > 0 && isMark(objs[end]); n--) end++;
  return { start, end };
}
