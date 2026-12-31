import { normalize } from './text.js';
import { isTraditional, simplify } from './variants.js';

/** 上传的文件名常带扩展名、来源网站与版本说明，这些会干扰搜索 */
const NOISE = /z-?lib|library|epub|txt|mobi|azw|pdf|www\.|\.com|\.net|\.org|下载|精校|校对|全本|完本|全集|整理|制作|扫描|珍藏|定本|导读|版/i;
const EXTENSION = /\.(?:epub|txt|mobi|azw3?|pdf|docx?|fb2|html?)$/i;
const BRACKETS = /[（([【〔「][^（([【〔「）)\]】〕」]*[）)\]】〕」]/g;
const MAX_LENGTH = 40;

/** @param {string} raw */
const tidy = (raw) => raw.replace(/\s+/g, ' ').trim().slice(0, MAX_LENGTH);

/** 去掉括号里的版本说明：「彷徨（果麦经典）」就是《彷徨》 @param {string} title */
export const coreTitle = (title) => tidy(title.replace(BRACKETS, ' ')) || title;

/** @param {string} raw */
export function cleanTitle(raw) {
  const traditional = [...raw].some(isTraditional);
  const text = [...raw].map((char) => simplify(char, traditional)).join('').replace(EXTENSION, '');
  return tidy(text.replace(BRACKETS, (part) => (NOISE.test(part) ? ' ' : part)).replace(/[《》_]/g, ' '));
}

/**
 * 用来搜索书名的几种写法，从最完整到最简单。
 * 书城的搜索要求每个词都命中，多一个字都可能一无所获，所以准备几种；作者名加进去反而会搜到研究这位作者的书。
 * @param {string} raw @returns {string[]}
 */
export function titleQueries(raw) {
  const clean = cleanTitle(raw);
  const quoted = /《([^》]{1,40})》/.exec(raw)?.[1] ?? '';
  const bare = coreTitle(clean);
  // 副标题、作者、来源往往接在这些符号后面
  const [main = ''] = bare.split(/[:：|｜/／]|\s[-–—]+\s|[-–—]{2,}|作者|\s(?=\S)/).map(tidy).filter((part) => normalize(part).length > 1);
  const [head = ''] = bare.split(/[:：|｜/／·•,，-]/).map(tidy).filter(Boolean);
  const queries = [quoted && cleanTitle(quoted), clean, main, head].filter((q) => q && normalize(q));
  return [...new Set(queries)];
}

/** @param {string} text */
const pairs = (text) => {
  const out = new Set();
  for (let i = 0; i < text.length - 1; i++) out.add(text.slice(i, i + 2));
  return out;
};

/**
 * 书名的接近程度，0～1。副标题、「全集」「（修订版）」之类的差别仍给出较高的分数。
 * @param {string} a @param {string} b
 */
export function titleSimilarity(a, b) {
  const x = normalize(a);
  const y = normalize(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  if (x.includes(y) || y.includes(x)) return 0.6 + (0.4 * Math.min(x.length, y.length)) / Math.max(x.length, y.length);
  const p = pairs(x);
  const q = pairs(y);
  let shared = 0;
  for (const pair of p) if (q.has(pair)) shared++;
  return p.size + q.size ? (2 * shared) / (p.size + q.size) : 0;
}
