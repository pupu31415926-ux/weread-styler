import { SEL } from '../site.js';
import { report } from '../util/log.js';
import { unwatchErase, watchErase } from './canvas-erase.js';
import { isBookContext, setTextRecorder } from './canvas-hook.js';

/**
 * 画布文字账本：正文画布上此刻有哪些字、画在哪里。
 *
 * 双栏阅读器没有交出排版数据的入口，但它要显示的每个字都必须经过 fillText。
 * 这里把画上去的字记下来，擦掉的划去，得到的就是读者眼前的内容，与阅读器内部怎么实现无关。
 * 只有需要时（读自己导入的书的双栏模式）才开始记账，其余情况下每次绘制只多一次空值判断。
 *
 * @typedef {{
 *   text: string, x: number, y: number, sx: number, sy: number,
 *   font: string, spacing: string, baseline: CanvasTextBaseline, align: CanvasTextAlign,
 * }} Run 一次 fillText。x、y 为画布像素坐标，sx、sy 为当时的缩放
 */

/** 正常一屏不过两三千字，超过这个数说明漏记了擦除 */
const MAX_RUNS = 20000;

/** @type {WeakMap<HTMLCanvasElement, { runs: Run[], seen: Set<string> }>} */
let ledgers = new WeakMap();
/** @type {(() => void) | null} */
let onChange = null;

/** @param {Run} run */
const keyOf = ({ x, y, text }) => `${x.toFixed(1)}|${y.toFixed(1)}|${text}`;

/** @param {HTMLCanvasElement} canvas */
function wipe(canvas) {
  if (!ledgers.get(canvas)?.runs.length) return;
  ledgers.delete(canvas);
  onChange?.();
}

/** 正文画布，或尚未放进页面的画布（可能先画好再整张贴上去） @param {CanvasRenderingContext2D} ctx */
const isRelevant = (ctx) => (isBookContext(ctx) ? !ctx.canvas.closest(SEL.offstage) : ctx.canvas.isConnected === false);

/** @param {HTMLCanvasElement} canvas @param {Run} run */
function add(canvas, run) {
  let ledger = ledgers.get(canvas);
  if (!ledger) ledgers.set(canvas, (ledger = { runs: [], seen: new Set() }));
  // 有的重绘不先擦除，直接在原位再画一遍
  const key = keyOf(run);
  if (ledger.seen.has(key)) return;
  ledger.seen.add(key);
  ledger.runs.push(run);
  if (ledger.runs.length > MAX_RUNS) ledger.runs.splice(0, ledger.runs.length - MAX_RUNS);
}

/** @param {CanvasRenderingContext2D} ctx @param {unknown} text @param {number} x @param {number} y */
function record(ctx, text, x, y) {
  if (typeof text !== 'string' || !text.trim() || !isRelevant(ctx)) return;
  const m = ctx.getTransform();
  add(ctx.canvas, {
    text,
    x: m.a * x + m.c * y + m.e,
    y: m.b * x + m.d * y + m.f,
    sx: m.a,
    sy: m.d,
    font: ctx.font,
    spacing: ctx.letterSpacing || '0px',
    baseline: ctx.textBaseline,
    align: ctx.textAlign,
  });
  onChange?.();
}

/**
 * 把一块画布整张或部分贴到另一块上，字也跟着过去
 * @param {CanvasRenderingContext2D} ctx @param {any[]} args drawImage 的参数
 */
function copy(ctx, args) {
  const source = args[0];
  const runs = source instanceof HTMLCanvasElement ? ledgers.get(source)?.runs : null;
  if (!runs?.length || !isRelevant(ctx)) return;
  const { width, height } = source;
  const [sx, sy, sw, sh, dx, dy, dw, dh] =
    args.length >= 9 ? args.slice(1) : [0, 0, width, height, args[1], args[2], args[3] ?? width, args[4] ?? height];
  const m = ctx.getTransform();
  const kx = (dw / sw) * m.a;
  const ky = (dh / sh) * m.d;
  for (const run of runs) {
    if (run.x < sx || run.x > sx + sw || run.y < sy || run.y > sy + sh) continue;
    add(ctx.canvas, { ...run, x: m.a * dx + m.e + (run.x - sx) * kx, y: m.d * dy + m.f + (run.y - sy) * ky, sx: run.sx * kx, sy: run.sy * ky });
  }
  onChange?.();
}

/** @param {HTMLCanvasElement} canvas @param {import('./canvas-erase.js').Region} region 擦掉的区域 */
function erase(canvas, { left, top, right, bottom }) {
  const ledger = ledgers.get(canvas);
  if (!ledger?.runs.length) return;
  const kept = ledger.runs.filter((r) => r.x < left || r.x > right || r.y < top || r.y > bottom);
  if (kept.length === ledger.runs.length) return;
  ledgers.set(canvas, { runs: kept, seen: new Set(kept.map(keyOf)) });
  onChange?.();
}

const eraser = { wipe, erase, copy };

/** @param {() => void} listener 内容变化时调用，一次绘制会触发很多次，由调用者合并 */
export function startLedger(listener) {
  onChange = listener;
  watchErase(eraser);
  setTextRecorder((ctx, text, x, y) => {
    try {
      record(ctx, text, x, y);
    } catch (error) {
      report('textLedger', error); // 记账出错不能影响站点绘制
    }
  });
}

export function stopLedger() {
  onChange = null;
  unwatchErase(eraser);
  setTextRecorder(null);
  // 停止期间的擦除不会被记下来，旧账不能再用
  ledgers = new WeakMap();
}

/** @param {HTMLCanvasElement} canvas @returns {readonly Run[]} */
export const runsOn = (canvas) => ledgers.get(canvas)?.runs ?? [];
