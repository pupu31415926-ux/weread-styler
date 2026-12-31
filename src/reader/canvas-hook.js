import { SEL } from '../site.js';
import { disguise } from '../util/disguise.js';
import { report } from '../util/log.js';

/** 连续出错达到该次数后停用着色，把画布完全交还给站点 */
const MAX_FAILURES = 5;

/** 使用 WeakSet 记录正文画布上下文，既不在 DOM 节点上留下自定义属性，又省去逐字读取 ctx.canvas 的绑定开销 */
const bookContexts = new WeakSet();

/** @type {((style: string) => string) | null} */
let mapper = null;
let mapperEpoch = 0;
let failures = 0;
let installed = false;

/** 开始画一段字之前调用，见 ink.js @type {((ctx: CanvasRenderingContext2D) => void) | null} */
let onBurst = null;
/** 正在画的画布。换了画布、换了配色或擦除过，都算新的一段 @type {CanvasRenderingContext2D | null} */
let burstContext = null;
let burstEpoch = -1;

/** @param {typeof onBurst} next 传 null 停止 */
export function watchBursts(next) {
  onBurst = next;
  burstContext = null;
}

/** 下一个字算作新的一段 */
export function endBurst() {
  burstContext = null;
}

/** 当前是第几套配色 */
export const colorEpoch = () => mapperEpoch;

/** @param {CanvasRenderingContext2D} ctx */
function startBurst(ctx) {
  try {
    onBurst?.(ctx);
  } catch (error) {
    report('canvas.burst', error);
  }
  // onBurst 可能刚刚换过配色，因此在它之后记录
  burstContext = ctx;
  burstEpoch = mapperEpoch;
}

/** 记录画上去的文字，见 text-ledger.js @type {((ctx: CanvasRenderingContext2D, text: string, x: number, y: number) => void) | null} */
let recorder = null;

/** @param {typeof recorder} next 传 null 停止记录 */
export function setTextRecorder(next) {
  recorder = next;
}

/** @param {typeof mapper} next 传 null 表示恢复原书颜色 */
export function setTextMapper(next) {
  mapper = failures < MAX_FAILURES ? next : null;
  mapperEpoch++;
}

export function canvasHookState() {
  if (!installed) return 'missing';
  return failures >= MAX_FAILURES ? 'tripped' : 'ok';
}

/** @param {any} ctx */
function markBookContext(ctx) {
  // 只缓存正命中：阅读器会复用画布，负缓存可能让它移入正文后永久漏掉。
  // OffscreenCanvas 没有 closest；尚未挂到文档的正文画布仍可通过祖先识别。
  const canvas = ctx?.canvas;
  if (!canvas || typeof canvas.closest !== 'function' || !canvas.closest(SEL.bookCanvas)) return false;
  bookContexts.add(ctx);
  return true;
}

/** @param {CanvasRenderingContext2D} ctx */
export const isBookContext = (ctx) => bookContexts.has(ctx) || markBookContext(ctx);

/**
 * 正文由 Canvas 绘制，CSS 改不了字色，因此在绘制文字的瞬间换色，画完立即还原。
 * 站点读到的 fillStyle / strokeStyle 始终是它自己设置的值。
 * @param {any} proto
 * @param {'fillText' | 'strokeText'} method
 * @param {'fillStyle' | 'strokeStyle'} styleProp
 */
function wrap(proto, method, styleProp) {
  const native = proto[method];
  if (typeof native !== 'function') return;

  /** 单槽热缓存：正文连续成千上万字使用同一颜色，直接命中可跳过函数调用与 Map 查找；离开阅读页时随 epoch 立即失效 */
  let cachedEpoch = -1;
  let lastIn = '';
  let lastOut = '';

  const wrapped = /** @this {any} */ function (/** @type {string} */ text, /** @type {number} */ x, /** @type {number} */ y) {
    if (onBurst !== null && (this !== burstContext || burstEpoch !== mapperEpoch)) startBurst(this);
    if (recorder !== null && method === 'fillText') recorder(this, text, x, y);
    if (mapper === null || (!bookContexts.has(this) && !markBookContext(this))) {
      return arguments.length === 3 ? native.call(this, text, x, y) : native.apply(this, arguments);
    }

    const original = this[styleProp];
    let mapped = original;
    // 渐变、图案不是字符串，保持原样
    if (typeof original === 'string') {
      if (cachedEpoch === mapperEpoch && original === lastIn) {
        mapped = lastOut;
      } else {
        try {
          mapped = mapper(original);
          if (failures) failures = 0;
          cachedEpoch = mapperEpoch;
          lastIn = original;
          lastOut = mapped;
        } catch (error) {
          report('canvas', error);
          if (++failures >= MAX_FAILURES) mapper = null;
        }
      }
    }
    if (mapped === original) {
      return arguments.length === 3 ? native.call(this, text, x, y) : native.apply(this, arguments);
    }

    this[styleProp] = mapped;
    try {
      return arguments.length === 3 ? native.call(this, text, x, y) : native.apply(this, arguments);
    } finally {
      this[styleProp] = original;
    }
  };

  proto[method] = disguise(wrapped, native, method);
}

export function installCanvasHook() {
  const proto = window.CanvasRenderingContext2D?.prototype;
  if (!proto || installed) return;
  installed = true;
  wrap(proto, 'fillText', 'fillStyle');
  wrap(proto, 'strokeText', 'strokeStyle');
}
