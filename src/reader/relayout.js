import { report } from '../util/log.js';
import { isScrollReader } from './registry.js';

/** @typedef {import('./registry.js').ReaderVm} ReaderVm */

const SETTLE_MS = 80;
const RETRY_MS = 150;
const MAX_RETRY = 60;
const RESTORE_TIMEOUT_MS = 4000;

/** @param {ReaderVm} vm @returns {number | null} */
function readOffset(vm) {
  try {
    const offset = vm.computeProgressData?.({ computeSummary: false, computeProgress: false })?.offset;
    return typeof offset === 'number' && offset > 0 ? offset : null;
  } catch {
    return null;
  }
}

/**
 * 检查滚动阅读器当前容器内宽与画布已排版宽度是否发生偏离（如百分比宽度下缩放窗口，或窗口窄于设定宽度被裁切）。
 * @param {ReaderVm} vm
 */
function hasWidthDrifted(vm) {
  if (!isScrollReader(vm)) return false;
  const targetWidth = vm.$refs?.renderTargetContainerSibling?.offsetWidth ?? 0;
  const canvas = /** @type {HTMLCanvasElement | null} */ (vm.$el?.querySelector?.('canvas') ?? null);
  const canvasWidth = canvas ? canvas.offsetWidth : 0;
  return targetWidth > 0 && canvasWidth > 0 && Math.abs(targetWidth - canvasWidth) > 1;
}

/**
 * 宽度变化后让滚动阅读器重新排版，并回到原来的阅读位置。
 * @param {() => ReaderVm[]} getReaders
 */
export function createRelayout(getReaders) {
  /** @type {Set<ReaderVm>} */
  const pending = new Set();
  /** 仅因窗口缩放而待检查的实例：若站点自己的断点监听已经完成了重排则跳过 @type {WeakSet<ReaderVm>} */
  const onlyIfDrifted = new WeakSet();
  /** @type {WeakMap<ReaderVm, { offset: number, stop(): void }>} */
  const restores = new WeakMap();
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;

  /** @param {ReaderVm} vm @param {number} offset */
  function restoreWhenDone(vm, offset) {
    const restore = {
      offset,
      stop() {
        clearTimeout(expire);
        unwatch();
        if (restores.get(vm) === restore) restores.delete(vm);
      },
    };
    restores.set(vm, restore);
    const unwatch = vm.$watch('chapterContentState', (/** @type {string} */ state) => {
      if (state !== 'DONE') return;
      restore.stop();
      vm.$nextTick(() => {
        try {
          vm.scrollTo({ chapterOffset: offset, ignoreWhenScrollToTop: true });
        } catch (error) {
          report('relayout.restore', error);
        }
      });
    });
    const expire = setTimeout(restore.stop, RESTORE_TIMEOUT_MS);
  }

  /** @param {ReaderVm} vm */
  function relayout(vm) {
    if (typeof vm.resizeToReCollect !== 'function') return;
    // 上一次的位置还没恢复完就再次重排时，沿用最初的位置，避免逐次漂移
    const previous = restores.get(vm);
    const offset = previous ? previous.offset : readOffset(vm);
    previous?.stop();

    requestAnimationFrame(() => {
      const width = vm._isDestroyed ? 0 : vm.$refs?.renderTargetContainerSibling?.offsetWidth;
      if (!width) return;
      try {
        vm.resizeToReCollect(width);
        if (offset !== null && typeof vm.scrollTo === 'function') restoreWhenDone(vm, offset);
      } catch (error) {
        report('relayout', error);
      }
    });
  }

  /**
   * 上一次排版还没完成时不能丢弃本次请求，否则画布会停留在旧宽度；等它完成后再补一次。
   * @param {number} attempt
   */
  function flush(attempt) {
    for (const vm of [...pending]) {
      if (isScrollReader(vm) && vm.chapterContentState !== 'DONE') continue;
      pending.delete(vm);
      const checkDrift = onlyIfDrifted.has(vm);
      onlyIfDrifted.delete(vm);
      if (isScrollReader(vm) && (!checkDrift || hasWidthDrifted(vm))) relayout(vm);
    }
    if (pending.size && attempt < MAX_RETRY) timer = setTimeout(flush, RETRY_MS, attempt + 1);
    else pending.clear();
  }

  return {
    request() {
      clearTimeout(timer);
      timer = setTimeout(() => {
        for (const vm of getReaders()) {
          onlyIfDrifted.delete(vm);
          pending.add(vm);
        }
        flush(0);
      }, SETTLE_MS);
    },
    /** 窗口尺寸稳定后调用：仅当站点自身没有跟上新容器宽度时补做重排 */
    syncResize() {
      let added = false;
      for (const vm of getReaders()) {
        if (vm.chapterContentState !== 'DONE' || hasWidthDrifted(vm)) {
          if (!pending.has(vm)) onlyIfDrifted.add(vm);
          pending.add(vm);
          added = true;
        }
      }
      if (added) {
        clearTimeout(timer);
        flush(0);
      }
    },
    cancel() {
      clearTimeout(timer);
      pending.clear();
    },
  };
}
