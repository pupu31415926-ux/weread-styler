import { locateQuotes } from '../match/locate.js';
import { indexText, toObjRange } from '../match/text.js';
import { isImportedBook, readBookMeta } from '../reader/book-meta.js';
import { whenIdle, perFrame } from '../util/async.js';
import { report } from '../util/log.js';
import { REVIEWS_TIMEOUT_MS } from './api.js';
import { ChapterCache } from './cache.js';
import { buildGeometry, EMPTY_GEOMETRY, overlaps, parseRange } from './geometry.js';
import { ThoughtLayer } from './layer.js';
import { mountNativePanel } from './native-panel.js';

/** @typedef {import('../reader/registry.js').ReaderVm} ReaderVm */
/** @typedef {import('./geometry.js').Group} Group */
/** @typedef {import('./geometry.js').Range} Range */
/**
 * @typedef {import('../match/imported.js').Source} ImportedSource
 * @typedef {(
 *   | { kind: 'searching' | 'direct' }
 *   | { kind: 'matched', book: import('../match/library.js').Book, done: number, total: number }
 *   | { kind: 'none', reason: import('../match/imported.js').Unmatched, book?: import('../match/library.js').Book }
 * )} Origin 自己导入的书，想法来自哪里
 * @typedef {{ phase: 'off' | 'waiting' | 'loading' | 'ready' | 'failed', count: number, origin: Origin | null }} ThoughtStatus
 */
/**
 * @typedef {{
 *   api: import('./api.js').ThoughtsApi,
 *   imported: import('../match/imported.js').ImportedThoughts,
 *   webpack: import('../reader/webpack.js').WebpackBridge,
 *   isEnabled(): boolean,
 *   onStatus(status: ThoughtStatus): void,
 *   showDrawer(data: { reviews: any[], total: number, excerpt: string, onClose(): void }): void,
 *   closeDrawer(): void,
 *   perf: Record<string, number>,
 * }} ControllerDeps
 */

const RETRY_DELAYS_MS = [2000, 6000];
const TOAST_DELAY_MS = 450;

/** 24 章、10 分钟：足够覆盖来回翻阅，又不会长期看不到新想法 @type {ChapterCache<Range[]>} */
const rangeCache = new ChapterCache(24, 10 * 60 * 1000);

/**
 * 取出当前章节排版后的文字对象。
 * 它们保存在阅读器的闭包里，但 findNearestObjByOffset 会把整个数组传给实例方法
 * binaryFindObjIndex，临时替换后者即可拿到引用，用完立即还原。
 * @param {ReaderVm} vm @returns {any[]}
 */
function readContentObjs(vm) {
  const native = vm.binaryFindObjIndex;
  if (typeof vm.findNearestObjByOffset !== 'function' || typeof native !== 'function') return [];
  /** @type {unknown} */
  let captured;
  vm.binaryFindObjIndex = function (/** @type {unknown} */ objs) {
    captured = objs;
    return native.apply(this, arguments);
  };
  try {
    vm.findNearestObjByOffset(0);
  } catch {
    /* 章节尚未就绪 */
  } finally {
    vm.binaryFindObjIndex = native;
  }
  return Array.isArray(captured) ? captured : [];
}

/** @type {{ kind: 'native', ranges: Range[] }} */
const NOTHING = { kind: 'native', ranges: [] };

/** 文字对象在原书里的位置范围 @param {any[]} objs @returns {Range | null} */
function offsetsOf(objs) {
  const first = objs[0]?.offset;
  const last = objs.at(-1);
  const range = { start: first, end: last?.offset + (last?.text?.length || 1) };
  return Number.isFinite(range.start) && Number.isFinite(range.end) ? range : null;
}

/** @param {any} entry */
const reviewId = (entry) => entry?.reviewId || entry?.review?.reviewId;

/** 一个滚动阅读器对应一个控制器，负责它的想法加载、划线与面板 */
export class ThoughtsController {
  /** @param {ReaderVm} vm @param {ControllerDeps} deps */
  constructor(vm, deps) {
    this.vm = vm;
    this.deps = deps;
    this.disposed = false;
    /** @type {ThoughtStatus} */
    this.status = { phase: 'waiting', count: 0, origin: null };

    /** 本章的想法：位置，或者（按原文匹配时）书城版的划线原文 @type {{ kind: 'native', ranges: Range[] } | ImportedSource} */
    this.source = NOTHING;
    /** 按原文匹配时，每处划线对应书城版的哪一处 @type {Map<string, import('../match/locate.js').Quote>} */
    this.quotes = new Map();
    /** 还有原文没取回来，再次加载时需要继续 */
    this.unfinished = false;
    /** 已加载的「书籍|章节」。不同书的章节号会重复，不能只看章节号 @type {string | null} */
    this.loadedKey = null;
    this.retries = 0;
    /** @type {ReturnType<typeof setTimeout> | undefined} */
    this.retryTimer = undefined;
    /** 进行中的请求；被取代后其结果一律丢弃 @type {{ key: string, controller: AbortController } | null} */
    this.loading = null;
    /** @type {AbortController | null} */
    this.opening = null;
    /** @type {import('../util/async.js').Handle | null} */
    this.idle = null;
    /** @type {ReturnType<typeof mountNativePanel>} */
    this.panel = null;
    /** @type {{ timer: ReturnType<typeof setTimeout> | undefined, visible: boolean }} */
    this.toast = { timer: undefined, visible: false };

    this.layer = new ThoughtLayer({
      getContainer: () => vm.$refs?.renderTargetContainer ?? null,
      onOpen: (group, event) => this.open(group, event),
      isSelecting: () => Boolean(vm.hasSelection?.()),
    });
    this.draw = perFrame(() => this.#draw());
    /** 排版不变时几何信息可以复用 @type {import('./geometry.js').Geometry | null} */
    this.geometry = null;

    this.unwatch = [
      vm.$watch(() => this.chapterKey, () => this.#onChapterChange(), { immediate: true }),
      vm.$watch('renderContentsVersion', () => this.relayouted()),
      vm.$watch('chapterContentState', (/** @type {string} */ state) => {
        if (state === 'DONE') this.relayouted();
      }),
      vm.$watch('notesListInCurrentChapter', () => this.panel?.syncUnderlines()),
    ];
  }

  get chapterUid() {
    // 导入的书章节号可能从 0 开始
    return this.vm.currentChapter?.chapterUid ?? (this.vm.currentChapterUid || null);
  }

  get chapterKey() {
    const { bookId } = this.vm;
    const uid = this.chapterUid;
    return bookId && uid != null ? `${bookId}|${uid}` : null;
  }

  get isLaidOut() {
    return this.vm.chapterContentState === 'DONE';
  }

  /** @param {ThoughtStatus['phase']} phase @param {number} [count] */
  #setStatus(phase, count = 0) {
    const origin = phase === 'off' ? null : this.#origin();
    const { status } = this;
    if (status.phase === phase && status.count === count && JSON.stringify(status.origin) === JSON.stringify(origin)) return;
    this.status = { phase, count, origin };
    this.deps.onStatus(this.status);
  }

  /** @returns {Origin | null} */
  #origin() {
    const { source } = this;
    if (!isImportedBook(this.vm)) return null;
    if (source.kind === 'matched') return { kind: 'matched', book: source.book, done: source.done, total: source.total };
    if (source.kind === 'none') return source;
    return { kind: source.kind === 'direct' ? 'direct' : 'searching' };
  }

  /** 换章或换书：丢弃上一章的请求、面板与划线，控制器本身继续复用 */
  #onChapterChange() {
    this.#cancelLoading();
    this.#cancelOpening();
    this.#closePanels();
    this.retries = 0;
    this.loadedKey = null;
    this.source = NOTHING;
    this.geometry = null;
    this.layer.render(EMPTY_GEOMETRY);
    this.#setStatus(this.deps.isEnabled() ? 'waiting' : 'off');
    this.#loadWhenIdle();
  }

  /** 正文重新排版后调用：旧的几何信息全部作废 */
  relayouted() {
    this.geometry = null;
    if (this.loadedKey === this.chapterKey && this.loadedKey) this.draw.schedule();
    else this.#loadWhenIdle();
  }

  /** 开关切换后调用 */
  enabledChanged() {
    if (this.deps.isEnabled()) {
      this.load();
      return;
    }
    this.#cancelLoading();
    this.layer.render(EMPTY_GEOMETRY);
    this.#setStatus('off');
  }

  /** 首屏优先：等正文排版完成，再于浏览器空闲时加载 */
  #loadWhenIdle() {
    this.idle?.cancel();
    this.idle = null;
    if (this.disposed || !this.isLaidOut || !this.deps.isEnabled()) return;
    this.idle = whenIdle(() => {
      this.idle = null;
      this.load();
    }, 360);
  }

  #cancelLoading() {
    clearTimeout(this.retryTimer);
    this.loading?.controller.abort();
    this.loading = null;
  }

  /** @param {{ fresh?: boolean }} [options] fresh 忽略缓存，用于手动重试或更换书目 */
  async load({ fresh = false } = {}) {
    const key = this.chapterKey;
    if (this.disposed || !key || !this.deps.isEnabled()) return;
    if (this.loading?.key === key && !fresh) return;
    if (fresh) {
      this.retries = 0;
      this.loadedKey = null;
      rangeCache.delete(key);
      this.deps.imported.forget(this.vm.bookId);
      this.#cancelOpening();
      this.#closePanels();
      this.source = NOTHING;
      this.geometry = null;
      this.layer.render(EMPTY_GEOMETRY);
    }
    if (this.loadedKey === key && !this.unfinished) {
      this.draw.schedule();
      return;
    }

    this.#cancelLoading();
    const cached = rangeCache.get(key);
    if (cached) {
      this.#accept(key, { kind: 'native', ranges: cached });
      return;
    }
    // 按原文匹配需要正文，排版完成后会再次触发加载
    const objs = isImportedBook(this.vm) ? readContentObjs(this.vm) : null;
    if (objs && !objs.length) return;

    const request = { key, controller: new AbortController() };
    this.loading = request;
    this.#setStatus('loading');
    const startedAt = performance.now();
    try {
      await this.deps.webpack.resolveIdly('review');
      if (this.loading !== request) return;
      if (objs) {
        await this.#loadImported(request, objs);
        return;
      }
      const listing = this.deps.api.listRanges(this.vm, /** @type {any} */ (this.chapterUid), request.controller);
      // 必须在 listRanges 之后：它会先注册想法模块，「我的想法」的 action 才存在
      this.deps.api.syncMine(this.vm);
      const list = await listing;
      if (this.loading !== request) return;
      const ranges = /** @type {Range[]} */ (list.map((item) => parseRange(item?.range)).filter(Boolean));
      rangeCache.set(key, ranges);
      this.#accept(key, { kind: 'native', ranges });
    } catch (error) {
      if (this.loading !== request) return;
      report('thoughts.load', error);
      this.#scheduleRetry();
    } finally {
      if (this.loading === request) this.loading = null;
      this.deps.perf.syncMs = Math.round(performance.now() - startedAt);
    }
  }

  /**
   * 自己导入的书：由 match/imported.js 决定想法从哪里来，边取边画
   * @param {{ key: string, controller: AbortController }} request @param {any[]} objs
   */
  async #loadImported(request, objs) {
    const { vm } = this;
    this.deps.api.syncMine(vm);
    const box = vm.$refs?.renderTargetContainer?.getBoundingClientRect();
    const focus = box?.height ? Math.min(1, Math.max(0, (window.innerHeight / 3 - box.top) / box.height)) : 0;
    const chapter = { bookId: String(vm.bookId), chapterUid: this.chapterUid, ...readBookMeta(vm), objs, focus };
    const source = await this.deps.imported.load(chapter, request.controller.signal, (partial) => {
      if (this.loading === request) this.#accept(request.key, partial, true);
    });
    if (this.loading === request) this.#accept(request.key, source);
  }

  /** @param {string} key @param {ThoughtsController['source']} source @param {boolean} [unfinished] */
  #accept(key, source, unfinished = false) {
    this.loadedKey = key;
    this.unfinished = unfinished;
    this.retries = 0;
    this.source = source;
    this.geometry = null;
    this.draw.schedule();
  }

  #scheduleRetry() {
    const delay = RETRY_DELAYS_MS[this.retries++];
    if (delay === undefined) {
      this.#setStatus('failed');
      return;
    }
    this.retryTimer = setTimeout(() => this.load(), delay);
  }

  #draw() {
    if (this.disposed || !this.deps.isEnabled() || !this.isLaidOut || !this.layer.attach()) return;
    const startedAt = performance.now();
    if (!this.loadedKey) return;
    if (!this.geometry) {
      const { vm, source } = this;
      const quotes = source.kind === 'matched' ? source.quotes : [];
      const ranges = 'ranges' in source ? source.ranges : [];
      const objs = quotes.length || ranges.length ? readContentObjs(vm) : [];
      if ((quotes.length || ranges.length) && !objs.length) return; // 排版尚未就绪，等下一次通知
      this.quotes.clear();
      const rectsOf = (/** @type {any[]} */ slice) => {
        const rects = slice?.length ? vm.getRectsByContentObjs(slice) : null;
        return Array.isArray(rects) ? rects : [];
      };
      this.geometry =
        source.kind === 'matched'
          ? buildGeometry(this.#placeQuotes(objs, source), ({ start, end }) => rectsOf(objs.slice(start, end)))
          : buildGeometry(ranges, ({ start, end }) => rectsOf(vm.findObjsInOffsetRange(objs, start, end)));
    }
    this.layer.render(this.geometry);
    this.#setStatus('ready', this.geometry.groups.length);
    this.deps.perf.drawMs = Number((performance.now() - startedAt).toFixed(2));

    // 趁空闲把原生面板找出来，第一次点击就不必等待
    this.deps.webpack.resolveIdly('panel');
  }

  /**
   * 把书城版的划线放到导入的正文里。这里的范围是文字对象的下标，与 range 的坐标无关。
   * @param {any[]} objs @param {Extract<ImportedSource, { kind: 'matched' }>} source @returns {Range[]}
   */
  #placeQuotes(objs, { quotes, anchors }) {
    const index = indexText(objs);
    return locateQuotes(index.text, quotes, anchors).map(({ quote, from, to }) => {
      const range = toObjRange(index, from, to, quote.text);
      const id = `${range.start}-${range.end}`;
      if (!this.quotes.has(id)) this.quotes.set(id, quote);
      return range;
    });
  }

  /** @param {1 | -1} direction */
  step(direction) {
    return this.layer.step(direction);
  }

  /** 打开当前高亮的想法 */
  openActive() {
    if (this.layer.active) this.open(this.layer.active, null);
  }

  #clearHighlight() {
    if (this.vm._isDestroyed) return;
    this.vm.clearHighLight?.();
    this.vm.clearHighLightDom?.();
  }

  #hideToast() {
    clearTimeout(this.toast.timer);
    if (this.toast.visible) this.vm.$hideToast?.();
    this.toast.visible = false;
  }

  #cancelOpening() {
    this.opening?.abort();
    this.opening = null;
    this.#hideToast();
  }

  #closePanels() {
    this.panel?.destroy();
    this.panel = null;
    this.deps.closeDrawer();
  }

  #ensurePanel() {
    if (this.panel) return this.panel;
    this.deps.webpack.resolveNow('panel');
    if (!this.deps.webpack.panel) return null;
    try {
      this.panel = mountNativePanel(this.vm, this.deps.webpack.panel, { onHide: () => this.#clearHighlight() });
    } catch (error) {
      report('nativePanel.mount', error); // 退回到脚本自带的想法浮层
    }
    return this.panel;
  }

  /** @param {Group} group @param {MouseEvent | null} event */
  async open(group, event) {
    const { vm } = this;
    const chapterUid = this.chapterUid;
    const all = readContentObjs(vm);
    const quote = this.quotes.get(group.id);
    const objs = quote ? all.slice(group.start, group.end) : vm.findObjsInOffsetRange(all, group.start, group.end);
    if (this.disposed || chapterUid == null || !objs?.length) return;
    // 滚动阅读器的文字对象不带章节号，补上后原生面板的「加载更多 / 写想法 / 删除」才能工作
    for (const obj of objs) if (obj) obj.chapterUid ??= chapterUid;

    vm.clearSelection?.();
    vm.highLightObjs?.(objs);
    const anchor = this.#anchorRect(group, event);

    this.#cancelOpening();
    const controller = new AbortController();
    this.opening = controller;
    this.toast.timer = setTimeout(() => {
      if (!vm.$toast) return;
      this.toast.visible = true;
      vm.$toast('加载想法中...', REVIEWS_TIMEOUT_MS);
    }, TOAST_DELAY_MS);

    try {
      const panel = this.#ensurePanel();
      const here = quote ? offsetsOf(objs) : group;
      const range = here ? `${here.start}-${here.end}` : '';
      /** @type {Awaited<ReturnType<import('./api.js').ThoughtsApi['listReviews']>>} */
      const data = quote
        ? await this.deps.imported.reviews(quote, controller.signal)
        : await this.deps.api.listReviews(vm, chapterUid, range, controller);
      // 已被新的点击或换章取代，界面由后者负责
      if (this.opening !== controller) return;
      this.#hideToast();

      const reviews = this.#mergeReviews(here, chapterUid, data.pageReviews ?? []);
      const total = data.totalCount || reviews.length;
      if (panel) {
        panel.show({
          reviewList: reviews,
          objs,
          rects: [anchor],
          maxIdx: data.maxIdx || (data.pageReviews ?? []).length,
          hasMore: data.hasMore || 0,
          range: data.range || range,
          totalCount: total,
          onSendReviewSucc: () => {
            vm.syncMyNote?.({ bookmark: '', review: 'append' });
            this.deps.api.syncMine(vm);
          },
        });
      } else {
        this.deps.showDrawer({
          reviews,
          total,
          excerpt: objs.map((/** @type {any} */ o) => o?.text ?? '').join(''),
          onClose: () => this.#clearHighlight(),
        });
      }
    } catch (error) {
      if (this.opening !== controller) return;
      report('thoughts.open', error);
      this.#hideToast();
      this.#clearHighlight();
      const timedOut = error instanceof Error && error.name === 'TimeoutError';
      vm.$toast?.(timedOut ? '加载书友想法超时，请稍后重试' : '加载书友想法失败，请稍后重试');
    } finally {
      if (this.opening === controller) this.opening = null;
    }
  }

  /** 我在该范围内的想法排在前面，并去重 @param {Range | null} range @param {string | number} chapterUid @param {any[]} others */
  #mergeReviews(range, chapterUid, others) {
    const mine = this.deps.api.mine(this.vm).filter((entry) => {
      const own = parseRange(entry?.review?.range);
      return range && own && Number(entry.review.chapterUid) === Number(chapterUid) && overlaps(range, own);
    });
    const seen = new Set();
    return [...mine, ...others].filter((entry) => {
      const id = reviewId(entry);
      if (!id) return true;
      return !seen.has(id) && seen.add(id);
    });
  }

  /** 面板要对准的那一行，坐标相对视口 @param {Group} group @param {MouseEvent | null} event */
  #anchorRect(group, event) {
    const box = this.layer.root.getBoundingClientRect();
    const y = event ? event.clientY - box.top : group.rects[0].y;
    const distance = (/** @type {import('./geometry.js').Rect} */ r) => Math.abs(r.y + r.h / 2 - y);
    const line = group.rects.reduce((best, r) => (distance(r) < distance(best) ? r : best));
    const left = box.left + line.x;
    const top = Math.max(36, Math.min(window.innerHeight - 56, box.top + line.y));
    const { w, h } = line;
    return { x: left, y: top, w, h, left, top, width: w, height: h, right: left + w, bottom: top + h };
  }

  dispose() {
    this.disposed = true;
    for (const stop of this.unwatch) stop();
    this.idle?.cancel();
    this.draw.cancel();
    this.#cancelLoading();
    this.#cancelOpening();
    this.#closePanels();
    this.layer.detach();
  }
}
