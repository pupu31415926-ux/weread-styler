import { SEL } from '../site.js';
import { perFrame } from '../util/async.js';
import { unwatchErase, watchErase } from './canvas-erase.js';
import { colorEpoch, isBookContext, watchBursts } from './canvas-hook.js';
import { dropCovered, isInWindow, place } from './canvases.js';

/**
 * 墨色核对：眼前每块画布上的字，都必须是用当前这套配色画的。
 *
 * 画布画完就只剩像素，换了配色只能请站点重画一遍。但站点可能正画到一半，可能把短时间内的几次重绘合并成一次，
 * 也可能觉得内容没变而不画；预先画好的前后几页更不会跟着重画。所以这里不假设一次重绘一定有效，
 * 而是记下每块画布上的字是用第几套配色画的，重绘之后核对，没有换过来就再请一次。
 *
 * @typedef {{ oldest: number | null, latest: number }} Mark
 *   oldest 是画布上现存最早的字所用的配色，没有字时为 null；latest 是最近一次画字所用的配色
 */

/** 换了配色，或读者翻页、滚动之后，每隔这么久核对一次，全部换过来就停 */
const CHECK_DELAYS_MS = [120, 240, 400, 900, 1800];
/** 每换一次配色，同一块画布最多请站点重画几次，两次之间至少隔多久 */
const MAX_TRIES = 8;
const TRY_INTERVAL_MS = 100;
/** 请了几次、过了多久仍然一个字都没重画，就改用触发窗口缩放的办法 */
const NUDGE_TRIES = 3;
const NUDGE_AFTER_MS = 700;
/** 可能让另一块画布露出来的操作 */
const STIR_EVENTS = ['scroll', 'wheel', 'click', 'keydown', 'touchend'];

const CANVAS_SELECTOR = SEL.bookCanvas.split(',').map((s) => `${s.trim()} canvas`).join();

/** @param {{ repaint(): void, beforeDraw(): void }} deps beforeDraw 在站点每次开始画字前调用 */
export function createInkKeeper({ repaint, beforeDraw }) {
  /** @type {WeakMap<HTMLCanvasElement, Mark>} */
  let marks = new WeakMap();
  /** 换成当前配色以来，请站点重画过几次、最近一次在什么时候 @type {WeakMap<HTMLCanvasElement, { count: number, at: number }>} */
  let tries = new WeakMap();
  let changedAt = 0;
  /** 开始记录之前就已经在页面上的画布，上面可能有没见过的字 @type {WeakSet<HTMLCanvasElement>} */
  let inherited = new WeakSet();
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;
  let isStarted = false;
  let nudgedAt = -1;
  let isListening = false;

  const bookCanvases = () =>
    /** @type {HTMLCanvasElement[]} */ ([...document.querySelectorAll(CANVAS_SELECTOR)]).filter((c) => !c.closest(SEL.offstage));
  const shownCanvases = () => dropCovered(place(bookCanvases()).filter(isInWindow)).map(({ canvas }) => canvas);

  /** @param {HTMLCanvasElement} canvas */
  function isOutdated(canvas) {
    if ((tries.get(canvas)?.count ?? 0) >= MAX_TRIES) return false;
    const mark = marks.get(canvas);
    return mark ? mark.oldest !== null && mark.oldest !== colorEpoch() : inherited.has(canvas);
  }

  /** @param {HTMLCanvasElement[]} canvases @param {boolean} [includeUnseen] 从没见画过字的也算上 */
  function repaintIfOutdated(canvases, includeUnseen = false) {
    const now = performance.now();
    const outdated = canvases.filter((c) => isOutdated(c) || (includeUnseen && !marks.has(c)));
    const due = outdated.filter((c) => now - (tries.get(c)?.at ?? -Infinity) >= TRY_INTERVAL_MS);
    if (!due.length) return;
    for (const canvas of due) tries.set(canvas, { count: (tries.get(canvas)?.count ?? 0) + 1, at: now });
    repaint();
  }

  /** 请求重绘完全没有回应时，让站点以为窗口大小变了：它必须处理这种情况，会重新画出整页 */
  function nudge() {
    if (nudgedAt === colorEpoch() || performance.now() - changedAt < NUDGE_AFTER_MS) return;
    const isIgnored = (/** @type {HTMLCanvasElement} */ canvas) =>
      isOutdated(canvas) && marks.get(canvas)?.latest !== colorEpoch() && (tries.get(canvas)?.count ?? 0) >= NUDGE_TRIES;
    if (!shownCanvases().some(isIgnored)) return;
    nudgedAt = colorEpoch();
    window.dispatchEvent(new Event('resize'));
  }

  /** @param {number} [round] */
  function follow(round = 0) {
    clearTimeout(timer);
    timer = setTimeout(() => {
      nudge();
      repaintIfOutdated(shownCanvases());
      // 看不见的画布先不管，等它露出来再处理
      const isDone = !bookCanvases().some(isOutdated);
      listen(!isDone);
      if (!isDone && round + 1 < CHECK_DELAYS_MS.length) follow(round + 1);
    }, CHECK_DELAYS_MS[round]);
  }

  const stir = perFrame(() => {
    nudge();
    repaintIfOutdated(shownCanvases());
    follow();
  });

  /** @param {boolean} on 还有没换过来的画布时，才留意读者的操作 */
  function listen(on) {
    if (on === isListening) return;
    isListening = on;
    const options = { capture: true, passive: true };
    for (const type of STIR_EVENTS) {
      if (on) window.addEventListener(type, stir.schedule, options);
      else window.removeEventListener(type, stir.schedule, options);
    }
  }

  const refresh = perFrame(() => {
    repaintIfOutdated(bookCanvases(), true);
    follow();
  });

  /** @param {CanvasRenderingContext2D} ctx */
  function onBurst(ctx) {
    beforeDraw();
    if (!isBookContext(ctx)) return;
    const mark = marks.get(ctx.canvas);
    if (mark && mark.oldest !== null) mark.latest = colorEpoch();
    else marks.set(ctx.canvas, { oldest: colorEpoch(), latest: colorEpoch() });
  }

  /** @type {import('./canvas-erase.js').EraseListener} */
  const eraser = {
    wipe: (canvas) => void marks.set(canvas, { oldest: null, latest: colorEpoch() }),
    copy(ctx, [source]) {
      const from = source instanceof HTMLCanvasElement ? marks.get(source) : undefined;
      if (!from || from.oldest === null || source === ctx.canvas) return;
      const to = marks.get(ctx.canvas);
      marks.set(ctx.canvas, { oldest: Math.min(from.oldest, to?.oldest ?? Infinity), latest: Math.max(from.latest, to?.latest ?? 0) });
    },
  };

  return {
    /** 进入阅读页，开始记录 */
    start() {
      if (isStarted) return;
      isStarted = true;
      inherited = new WeakSet(bookCanvases());
      watchBursts(onBurst);
      watchErase(eraser);
    },
    /** 离开阅读页 */
    stop() {
      isStarted = false;
      watchBursts(null);
      unwatchErase(eraser);
      refresh.cancel();
      stir.cancel();
      clearTimeout(timer);
      listen(false);
      marks = new WeakMap();
      tries = new WeakMap();
    },
    /** 配色刚刚换过：下一帧重绘，同一帧内多次调用只执行一次。站点自己已经用新颜色画好的，不再重复 */
    changed() {
      tries = new WeakMap();
      changedAt = performance.now();
      refresh.schedule();
    },
    /** 配色刚刚换过，并且要在这一刻就画好（用于整页淡化） */
    changedNow() {
      refresh.cancel();
      tries = new WeakMap();
      changedAt = performance.now();
      repaint();
      follow();
    },
    /** 只有数量，用于诊断 */
    diagnostics() {
      const canvases = bookCanvases();
      const outdated = canvases.filter((c) => (marks.get(c)?.oldest ?? colorEpoch()) !== colorEpoch());
      return { canvases: canvases.length, outdated: outdated.length };
    },
  };
}

/** @typedef {ReturnType<typeof createInkKeeper>} InkKeeper */
