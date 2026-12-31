import { disguise } from '../util/disguise.js';
import { report } from '../util/log.js';
import { endBurst } from './canvas-hook.js';

/**
 * 感知画布内容被擦除、盖住，或从别的画布贴过来。
 * 画布画完只剩像素，要知道上面「此刻」有什么，除了记下画过的字，还得知道哪些已经不在了。
 *
 * @typedef {{ left: number, top: number, right: number, bottom: number }} Region 画布像素坐标
 * @typedef {{
 *   wipe(canvas: HTMLCanvasElement): void,
 *   erase?(canvas: HTMLCanvasElement, region: Region): void,
 *   copy?(ctx: CanvasRenderingContext2D, args: any[]): void,
 * }} EraseListener wipe 整块清空或盖住；erase 擦去一部分；copy 用 drawImage 贴图
 */

/** @type {Set<EraseListener>} */
const listeners = new Set();
let installed = false;

/** @param {string} style 是否完全不透明 */
const isOpaque = (style) => /^#[\da-f]{6}$|^rgb\(/i.test(style);

/** @param {(listener: EraseListener) => void} task 出错不能影响站点绘制 */
function notify(task) {
  endBurst();
  for (const listener of listeners) {
    try {
      task(listener);
    } catch (error) {
      report('canvasErase', error);
    }
  }
}

/** @param {CanvasRenderingContext2D} ctx @param {number[]} rect @param {boolean} wholeOnly */
function onErase(ctx, [x, y, w, h], wholeOnly) {
  const { canvas } = ctx;
  const m = ctx.getTransform();
  const [left, right] = [m.a * x + m.e, m.a * (x + w) + m.e].sort((a, b) => a - b);
  const [top, bottom] = [m.d * y + m.f, m.d * (y + h) + m.f].sort((a, b) => a - b);
  const isWhole = left <= 1 && top <= 1 && right >= canvas.width - 1 && bottom >= canvas.height - 1;
  if (isWhole) notify((l) => l.wipe(canvas));
  else if (!wholeOnly) notify((l) => l.erase?.(canvas, { left, top, right, bottom }));
}

function install() {
  if (installed) return;
  installed = true;
  const ctxProto = /** @type {any} */ (CanvasRenderingContext2D.prototype);
  /** @type {Record<string, (ctx: CanvasRenderingContext2D, args: any[]) => void>} */
  const handlers = {
    clearRect: (ctx, args) => onErase(ctx, args, false),
    // 涂上不透明的底色，等于把原来的内容盖住
    fillRect: (ctx, args) => ctx.globalAlpha === 1 && isOpaque(String(ctx.fillStyle)) && onErase(ctx, args, true),
    drawImage: (ctx, args) => notify((l) => l.copy?.(ctx, args)),
    reset: (ctx) => notify((l) => l.wipe(ctx.canvas)),
  };
  for (const [method, handle] of Object.entries(handlers)) {
    const native = ctxProto[method];
    if (typeof native !== 'function') continue;
    const wrapped = /** @this {CanvasRenderingContext2D} */ function () {
      if (listeners.size) {
        try {
          handle(this, [...arguments]);
        } catch (error) {
          report('canvasErase', error);
        }
      }
      return native.apply(this, arguments);
    };
    ctxProto[method] = disguise(wrapped, native, method);
  }
  // 给画布设置宽高时，即使数值不变，内容也会被清空
  for (const side of /** @type {const} */ (['width', 'height'])) {
    const descriptor = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, side);
    const native = descriptor?.set;
    if (!descriptor?.configurable || !native) continue;
    const set = /** @this {HTMLCanvasElement} */ function (/** @type {number} */ value) {
      native.call(this, value);
      if (listeners.size) notify((l) => l.wipe(this));
    };
    Object.defineProperty(HTMLCanvasElement.prototype, side, { ...descriptor, set: disguise(set, native) });
  }
}

/** @param {EraseListener} listener 重复登记无妨。没有人关心时，每次擦除只多一次判断 */
export function watchErase(listener) {
  install();
  listeners.add(listener);
}

/** @param {EraseListener} listener */
export function unwatchErase(listener) {
  listeners.delete(listener);
}
