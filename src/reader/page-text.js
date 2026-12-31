import { SEL } from '../site.js';
import { dropCovered, isShown, place } from './canvases.js';
import { runsOn } from './text-ledger.js';

/**
 * 把画布文字账本还原成读者眼前这一屏的正文：按阅读顺序排列，并知道每个字在哪里。
 *
 * @typedef {{ text: string, x: number, y: number, w: number, h: number }} Glyph 坐标相对视口
 * @typedef {{ text: string, x?: number, y?: number, w?: number, h?: number, line?: number }} PageObj
 *   没有坐标的是段落之间的换行与单词之间的空格
 * @typedef {{ objs: PageObj[], container: HTMLElement, canvases: number }} Page
 */

/** 虚线与文字下沿的距离，按字号计 */
const UNDERLINE_GAP = 0.24;

/** @type {CanvasRenderingContext2D | null} */
let ruler = null;
/** @type {Map<string, { ascent: number, descent: number, widths: Map<string, number> }>} */
const fonts = new Map();

/** 用与正文相同的字体设置测量。离屏画布不会被当作正文 @param {import('./text-ledger.js').Run} run */
function metricsOf({ font, spacing, baseline }) {
  const key = `${font}|${spacing}|${baseline}`;
  ruler ??= document.createElement('canvas').getContext('2d');
  const ctx = /** @type {CanvasRenderingContext2D} */ (ruler);
  ctx.font = font;
  ctx.textBaseline = baseline;
  if ('letterSpacing' in ctx) ctx.letterSpacing = spacing;
  let metrics = fonts.get(key);
  if (!metrics) {
    const m = ctx.measureText('国');
    if (fonts.size > 60) fonts.clear();
    fonts.set(key, (metrics = { ascent: m.actualBoundingBoxAscent, descent: m.actualBoundingBoxDescent, widths: new Map() }));
  }
  const { widths } = metrics;
  return {
    ...metrics,
    /** @param {string} text */
    width(text) {
      let w = widths.get(text);
      if (w === undefined) {
        w = ctx.measureText(text).width;
        if (widths.size > 5000) widths.clear();
        widths.set(text, w);
      }
      return w;
    },
  };
}

/**
 * 一块画布上的字，拆成单个字符。整行一次画出的，用测量结果推算每个字的位置。
 * @param {HTMLCanvasElement} canvas @param {DOMRect} view 只取这个范围内的，预先画好但在画面之外的页不算
 * @returns {Glyph[]}
 */
function glyphsOn(canvas, view) {
  const box = canvas.getBoundingClientRect();
  if (box.right <= view.left || box.left >= view.right || box.bottom <= view.top || box.top >= view.bottom) return [];
  const kx = box.width / canvas.width;
  const ky = box.height / canvas.height;
  /** @type {Glyph[]} */
  const glyphs = [];
  for (const run of runsOn(canvas)) {
    const { ascent, descent, width } = metricsOf(run);
    const total = width(run.text);
    const shift = run.align === 'center' ? total / 2 : run.align === 'right' || run.align === 'end' ? total : 0;
    const left = box.left + (run.x - shift * run.sx) * kx;
    const y = box.top + (run.y - ascent * run.sy) * ky;
    const h = (ascent + descent) * run.sy * ky;
    const middle = y + h / 2;
    if (middle < view.top || middle > view.bottom) continue;
    const scale = run.sx * kx;
    const chars = [...run.text];
    let done = '';
    for (const text of chars) {
      const from = chars.length > 1 && done ? width(done) : 0;
      done += text;
      const w = ((chars.length > 1 ? width(done) : total) - from) * scale;
      const x = left + from * scale;
      if (x + w / 2 < view.left || x + w / 2 > view.right) continue;
      const last = glyphs[glyphs.length - 1];
      // 用错开半像素重画一遍来加粗的字体
      if (last && last.text === text && Math.abs(last.x - x) < h * 0.25 && Math.abs(last.y - y) < h * 0.25) continue;
      glyphs.push({ text, x, y, w, h });
    }
  }
  return glyphs;
}

/** 字母与数字之间的空隙是词的分隔；汉字之间的空隙只是两端对齐造成的 @param {string} text */
const isLatin = (text) => /^[\p{Script=Latin}\p{N}]/u.test(text);

/** 换到了下一行。上标、注号只是略微错开，不算 @param {Glyph} glyph @param {Glyph} before */
const wraps = (glyph, before) =>
  glyph.y > before.y + before.h * 0.9 || (glyph.x <= before.x && glyph.y + glyph.h / 2 > before.y + before.h);

/** 纯几何部分，便于单独测试 @param {Glyph[]} glyphs 按绘制先后 @param {number} middle 左右两页的分界 @returns {PageObj[]} */
export function arrange(glyphs, middle) {
  /** 自上而下连续画出的一段。突然跳回上方，说明换了一栏或换了一页 @type {Glyph[][]} */
  const blocks = [];
  /** @type {Glyph | null} */
  let previous = null;
  for (const glyph of glyphs) {
    const jumpsBack = previous && (glyph.y + glyph.h / 2 < previous.y - previous.h * 0.3 || (glyph.x < previous.x && glyph.y + glyph.h / 2 < previous.y + previous.h));
    if (!previous || jumpsBack) blocks.push([]);
    blocks[blocks.length - 1].push(glyph);
    previous = glyph;
  }

  const placed = blocks.map((block) => {
    const left = Math.min(...block.map((g) => g.x));
    const right = Math.max(...block.map((g) => g.x + g.w));
    // 窗口较窄时只显示一栏，文字会横跨中线
    const isWide = left < middle - 40 && right > middle + 40;
    return { block, right, column: !isWide && left >= middle - 8 ? 1 : 0, top: block[0].y };
  });
  placed.sort((a, b) => a.column - b.column || a.top - b.top);

  /** @type {PageObj[]} */
  const objs = [];
  let line = 0;
  for (const { block, right } of placed) {
    if (objs.length) {
      objs.push({ text: '\n' });
      line++;
    }
    block.forEach((glyph, i) => {
      const before = block[i - 1];
      if (before && wraps(glyph, before)) {
        line++;
        // 上一行没有写满，说明段落到此结束
        const isFull = before.x + before.w >= right - before.h * 1.2;
        if (!isFull) objs.push({ text: '\n' });
        else if (isLatin(before.text) && isLatin(glyph.text)) objs.push({ text: ' ' });
      } else if (before && isLatin(before.text) && isLatin(glyph.text) && glyph.x - before.x - before.w > glyph.h * 0.12) {
        objs.push({ text: ' ' });
      }
      objs.push({ ...glyph, line });
    });
  }
  return objs;
}

/** @returns {Page | null} 当前显示的正文；还没有画出文字时返回 null */
export function readPage() {
  const root = document.querySelector(`.${SEL.horizontalClass}`);
  if (!root) return null;
  const canvases = [...root.querySelectorAll('canvas')].filter((c) => runsOn(c).length > 0 && isShown(c));
  if (!canvases.length) return null;

  const spread = canvases[0].closest(SEL.spread);
  const container = spread && canvases.every((c) => spread.contains(c)) ? spread : root;
  const box = container.getBoundingClientRect();
  const view = new DOMRect(
    Math.max(0, box.left),
    Math.max(0, box.top),
    Math.min(window.innerWidth, box.right) - Math.max(0, box.left),
    Math.min(window.innerHeight, box.bottom) - Math.max(0, box.top)
  );
  const glyphs = dropCovered(place(canvases))
    .sort((a, b) => a.box.left - b.box.left || a.box.top - b.box.top)
    .flatMap(({ canvas }) => glyphsOn(canvas, view));
  if (!glyphs.length) return null;
  return { objs: arrange(glyphs, view.left + view.width / 2), container: /** @type {HTMLElement} */ (container), canvases: canvases.length };
}

/**
 * 一段文字占据的矩形，每行一个，下沿留出画虚线的位置
 * @param {PageObj[]} objs @param {{ left: number, top: number }} origin
 */
export function rectsOfObjs(objs, origin) {
  /** @type {Map<number, { x: number, right: number, y: number, bottom: number }>} */
  const lines = new Map();
  for (const { x, y, w, h, line } of objs) {
    if (x === undefined || y === undefined || w === undefined || h === undefined || line === undefined) continue;
    const bottom = y + h * (1 + UNDERLINE_GAP);
    const known = lines.get(line);
    if (known) {
      known.x = Math.min(known.x, x);
      known.right = Math.max(known.right, x + w);
      known.y = Math.min(known.y, y);
      known.bottom = Math.max(known.bottom, bottom);
    } else {
      lines.set(line, { x, right: x + w, y, bottom });
    }
  }
  return [...lines.values()].map((l) => ({ x: l.x - origin.left, y: l.y - origin.top, w: l.right - l.x, h: l.bottom - l.y }));
}
