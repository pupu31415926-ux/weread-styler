import { locateAtEdges, locateQuotes } from '../match/locate.js';
import { indexText, toObjRange } from '../match/text.js';
import { bookIdOf, chapterUidOf, readBookMeta } from '../reader/book-meta.js';
import { readPage, rectsOfObjs } from '../reader/page-text.js';
import { runsOn, startLedger, stopLedger } from '../reader/text-ledger.js';
import { SEL } from '../site.js';
import { perFrame } from '../util/async.js';
import { report } from '../util/log.js';
import { buildGeometry, EMPTY_GEOMETRY } from './geometry.js';
import { ThoughtLayer } from './layer.js';

/** @typedef {import('./controller.js').ThoughtStatus} ThoughtStatus */
/** @typedef {import('./controller.js').Origin} Origin */
/** @typedef {import('./geometry.js').Group} Group */
/** @typedef {import('../match/imported.js').PageSource} PageSource */
/** @typedef {import('../match/locate.js').Quote} Quote */

/** 连续翻页时不发请求，停下来才查 */
const LOAD_DELAY_MS = 260;
/** 翻页动画、字体加载可能让文字在画完之后再移动，稍后按最终位置重新对准一次 */
const SETTLE_MS = 420;
const RETRY_DELAYS_MS = [2000, 6000];
const REDRAW_AFTER_MS = 800;
/** 这么久还没有文字，多半是封面或插图页 */
const BLANK_AFTER_MS = 2500;
const TOAST_DELAY_MS = 450;
const TOAST_MS = 15000;

/** @param {import('../reader/page-text.js').Page | null} page */
function layoutOf(page) {
  if (!page) return '';
  const { left, top } = page.container.getBoundingClientRect();
  let hash = 0;
  for (const { text, x = 0, y = 0 } of page.objs) {
    hash = (Math.imul(hash, 31) + (text.codePointAt(0) ?? 0) + Math.round((x - left) * 2) * 7 + Math.round((y - top) * 2) * 13) | 0;
  }
  return `${page.objs.length}|${hash}`;
}

/**
 * 双栏模式下，自己导入的书的想法。
 *
 * 普通书由微信读书自己显示。导入的书它不显示，而双栏阅读器没有交出排版数据的入口，
 * 所以这里从画布上读出当前这一屏的文字与位置，按原文匹配，再把虚线叠在上面。
 * 翻页、改字号、改窗口大小会重新绘制画布；预先画好的页则只是移动或显隐，所以也留意阅读器里的节点变化。
 *
 * 对外的方法与滚动模式的 ThoughtsController 相同，面板与快捷键不必区分。
 */
export class PagedThoughtsController {
  /**
   * @param {() => any} getVm 双栏阅读器实例，可能取不到
   * @param {import('./controller.js').ControllerDeps} deps
   */
  constructor(getVm, deps) {
    this.getVm = getVm;
    this.deps = deps;
    this.disposed = false;
    /** @type {ThoughtStatus} */
    this.status = { phase: 'waiting', count: 0, origin: null };
    /** @type {import('../reader/page-text.js').Page | null} */
    this.page = null;
    /** 当前这一屏的归一化文字，用来判断是不是翻了页 */
    this.text = '';
    /** 文字与位置的指纹，相同则不必重画 */
    this.layout = '';
    /** @type {PageSource | null} */
    this.source = null;
    /** source 是否已经对应当前这一屏，而不只是用旧数据先画 */
    this.settled = false;
    /** @type {Map<string, Quote>} */
    this.quotes = new Map();
    this.retries = 0;
    /** @type {AbortController | null} */
    this.loading = null;
    /** @type {AbortController | null} */
    this.opening = null;
    /** @type {ReturnType<typeof setTimeout> | undefined} */
    this.loadTimer = undefined;
    /** @type {ReturnType<typeof setTimeout> | undefined} */
    this.settleTimer = undefined;

    this.layer = new ThoughtLayer({
      getContainer: () => this.page?.container ?? null,
      onOpen: (group, event) => this.open(group, event),
      isSelecting: () => Boolean(getVm()?.hasSelection?.()) || !(getSelection()?.isCollapsed ?? true),
      paged: true,
    });
    this.refresh = perFrame(() => {
      this.#sync();
      clearTimeout(this.settleTimer);
      this.settleTimer = setTimeout(() => this.#sync(), SETTLE_MS);
      clearTimeout(this.blankTimer);
      if (!this.page) this.blankTimer = setTimeout(() => this.#declareBlank(), BLANK_AFTER_MS);
    });
    /** @type {ReturnType<typeof setTimeout> | undefined} */
    this.blankTimer = undefined;
    this.observer = new MutationObserver((records) => {
      if (records.some((r) => !this.layer.root.contains(r.target))) this.refresh.schedule();
    });
    /** @type {ReturnType<typeof setTimeout> | undefined} */
    this.redrawTimer = undefined;
    if (!deps.isEnabled()) {
      this.#setStatus('off');
      return;
    }
    this.#start();
    // 通常站点随后就会绘制；脚本注入得晚、页面已经画好时，才需要请它再画一遍
    this.redrawTimer = setTimeout(() => !this.page && this.#redraw(), REDRAW_AFTER_MS);
  }

  #start() {
    startLedger(this.refresh.schedule);
    const root = document.querySelector(`.${SEL.horizontalClass}`);
    if (root) this.observer.observe(root, { subtree: true, childList: true, attributes: true, attributeFilter: ['style', 'class', 'hidden'] });
  }

  get bookId() {
    return bookIdOf(this.getVm());
  }

  #declareBlank() {
    if (this.page || !this.deps.isEnabled()) return;
    this.source = { kind: 'none', reason: 'short' };
    this.#setStatus('ready');
  }

  /** 请阅读器再画一遍 */
  #redraw() {
    try {
      this.getVm()?.draw?.();
    } catch (error) {
      report('paged.redraw', error);
    }
    this.refresh.schedule();
  }

  /** @param {ThoughtStatus['phase']} phase @param {number} [count] */
  #setStatus(phase, count = 0) {
    const origin = phase === 'off' ? null : this.#origin();
    const { status } = this;
    if (status.phase === phase && status.count === count && JSON.stringify(status.origin) === JSON.stringify(origin)) return;
    this.status = { phase, count, origin };
    this.deps.onStatus(this.status);
  }

  /** @returns {Origin} */
  #origin() {
    const { source } = this;
    if (source?.kind === 'none') return source;
    if (source?.kind === 'direct') return { kind: 'direct' };
    if (source?.kind === 'matched') return { kind: 'matched', book: source.book, done: source.done, total: source.total };
    return { kind: 'searching' };
  }

  /** 画布内容变化后调用：读出这一屏，翻了页就重新加载，否则只需重新对准 */
  #sync() {
    if (this.disposed) return;
    if (!this.deps.isEnabled()) {
      this.#setStatus('off');
      return;
    }
    const startedAt = performance.now();
    this.page = readPage();
    const layout = layoutOf(this.page);
    if (layout && layout === this.layout && this.layer.root.isConnected) return; // 只是无关的节点变化
    this.layout = layout;
    const text = this.page ? indexText(this.page.objs).text : '';
    if (text !== this.text) {
      this.text = text;
      this.#cancelLoading();
      this.#cancelOpening();
      this.deps.closeDrawer();
      this.retries = 0;
      this.settled = false;
      this.source = this.page && this.deps.imported.peekPage(this.bookId, this.page.objs);
      if (text) this.loadTimer = setTimeout(() => this.load(), LOAD_DELAY_MS);
    }
    this.#draw();
    this.deps.perf.drawMs = Number((performance.now() - startedAt).toFixed(2));
  }

  #draw() {
    const { page, source } = this;
    this.quotes.clear();
    if (!page || !this.layer.attach()) {
      this.layer.render(EMPTY_GEOMETRY);
      if (source?.kind !== 'none') this.#setStatus('waiting');
      return;
    }
    let count = 0;
    if (source && source.kind !== 'none' && source.quotes.length) {
      const origin = this.layer.root.getBoundingClientRect();
      const ranges = this.#placeQuotes(page.objs, source);
      const geometry = buildGeometry(ranges, ({ start, end }) => rectsOfObjs(page.objs.slice(start, end), origin), { inTextOrder: true });
      this.layer.render(geometry);
      count = geometry.groups.length;
    } else {
      this.layer.render(EMPTY_GEOMETRY);
    }
    if (count || this.settled) this.#setStatus('ready', count);
    else if (this.status.phase !== 'failed') this.#setStatus(this.loading ? 'loading' : 'waiting');
  }

  /** @param {import('../reader/page-text.js').PageObj[]} objs @param {Exclude<PageSource, { kind: 'none' }>} source */
  #placeQuotes(objs, { quotes, anchors }) {
    const index = indexText(objs);
    const located = locateQuotes(index.text, quotes, anchors);
    const found = new Set(located.map((l) => l.quote));
    located.push(...locateAtEdges(index.text, quotes.filter((q) => !found.has(q))));
    return located.map(({ quote, from, to }) => {
      const range = toObjRange(index, from, to, quote.text);
      const id = `${range.start}-${range.end}`;
      if (!this.quotes.has(id)) this.quotes.set(id, quote);
      return range;
    });
  }

  #cancelLoading() {
    clearTimeout(this.loadTimer);
    this.loading?.abort();
    this.loading = null;
  }

  /** @param {{ fresh?: boolean }} [options] fresh 忽略缓存，用于手动重试或更换书目 */
  async load({ fresh = false } = {}) {
    if (this.disposed || !this.page || !this.text || !this.deps.isEnabled()) return;
    if (!fresh && (this.loading || this.settled)) return;
    this.#cancelLoading();
    const { bookId, page } = this;
    if (fresh) {
      this.retries = 0;
      this.deps.imported.forget(bookId);
      this.#cancelOpening();
      this.deps.closeDrawer();
      this.source = null;
      this.settled = false;
      this.layer.render(EMPTY_GEOMETRY);
    }

    const controller = new AbortController();
    this.loading = controller;
    if (!this.status.count || fresh) this.#setStatus('loading');
    const vm = this.getVm();
    const startedAt = performance.now();
    try {
      const request = { bookId, chapterUid: chapterUidOf(vm), ...readBookMeta(vm), objs: page.objs };
      const source = await this.deps.imported.loadPage(request, controller.signal, (partial) => {
        if (this.loading !== controller) return;
        this.source = partial;
        this.#draw();
      });
      if (this.loading !== controller) return;
      this.loading = null;
      this.source = source;
      this.settled = true;
      this.retries = 0;
      this.#draw();
    } catch (error) {
      if (this.loading !== controller) return;
      this.loading = null;
      report('paged.load', error);
      this.#scheduleRetry();
    } finally {
      this.deps.perf.syncMs = Math.round(performance.now() - startedAt);
    }
  }

  #scheduleRetry() {
    const delay = RETRY_DELAYS_MS[this.retries++];
    if (delay === undefined) this.#setStatus('failed');
    else this.loadTimer = setTimeout(() => this.load(), delay);
  }

  /** 开关切换后调用 */
  enabledChanged() {
    if (this.deps.isEnabled()) {
      this.#start();
      this.text = '';
      this.layout = '';
      this.#redraw();
      return;
    }
    this.#stop();
    this.layer.render(EMPTY_GEOMETRY);
    this.#setStatus('off');
  }

  #stop() {
    stopLedger();
    this.observer.disconnect();
    this.refresh.cancel();
    clearTimeout(this.settleTimer);
    clearTimeout(this.redrawTimer);
    clearTimeout(this.blankTimer);
    this.#cancelLoading();
    this.#cancelOpening();
  }

  /** @param {1 | -1} direction */
  step(direction) {
    return this.layer.step(direction);
  }

  /** 打开当前高亮的想法 */
  openActive() {
    if (this.layer.active) this.open(this.layer.active, null);
  }

  #cancelOpening() {
    this.opening?.abort();
    this.opening = null;
  }

  /** @param {Group} group @param {MouseEvent | null} _event */
  async open(group, _event) {
    const quote = this.quotes.get(group.id);
    if (this.disposed || !quote) return;
    this.#cancelOpening();
    const controller = new AbortController();
    this.opening = controller;
    const vm = this.getVm();
    let toasted = false;
    const toast = setTimeout(() => {
      toasted = Boolean(vm?.$toast);
      vm?.$toast?.('加载想法中...', TOAST_MS);
    }, TOAST_DELAY_MS);
    // 浮层打开期间，让这一处保持高亮
    this.layer.pinned = true;
    try {
      const { pageReviews, totalCount } = await this.deps.imported.reviews(quote, controller.signal);
      if (this.opening !== controller) return;
      this.deps.showDrawer({
        reviews: pageReviews,
        total: totalCount,
        excerpt: quote.text,
        onClose: () => {
          this.layer.pinned = false;
          this.layer.setActive(null);
        },
      });
    } catch (error) {
      if (this.opening !== controller) return;
      report('paged.open', error);
      this.layer.pinned = false;
      const timedOut = error instanceof Error && error.name === 'TimeoutError';
      vm?.$toast?.(timedOut ? '加载书友想法超时，请稍后重试' : '加载书友想法失败，请稍后重试');
      toasted = false;
    } finally {
      clearTimeout(toast);
      if (toasted) vm?.$hideToast?.();
      if (this.opening === controller) this.opening = null;
    }
  }

  /** 只有数量，不含正文 */
  diagnostics() {
    const canvases = [...document.querySelectorAll(`.${SEL.horizontalClass} canvas`)];
    return {
      reader: Boolean(this.getVm()),
      canvases: canvases.length,
      withText: canvases.filter((c) => runsOn(/** @type {HTMLCanvasElement} */ (c)).length > 0).length,
      used: this.page?.canvases ?? 0,
      glyphs: this.page?.objs.length ?? 0,
    };
  }

  dispose() {
    this.disposed = true;
    this.#stop();
    this.deps.closeDrawer();
    this.layer.detach();
  }
}
