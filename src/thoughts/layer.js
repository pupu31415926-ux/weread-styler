import { SEL } from '../site.js';
import { perFrame } from '../util/async.js';
import { EMPTY_GEOMETRY, hitTest, toPath } from './geometry.js';

/** @typedef {import('./geometry.js').Geometry} Geometry */
/** @typedef {import('./geometry.js').Group} Group */

const SVG_NS = 'http://www.w3.org/2000/svg';
const DRAG_TOLERANCE = 6;
const JITTER_TOLERANCE = 3;
const SMOOTH_SCROLL_GUARD_MS = 420;
const MAX_HIT_POOL = 12;
/** 顶栏以下才算「看得到」 */
const VISIBLE_TOP = 80;

/**
 * 正文上的想法划线层。
 *
 * 整章划线画在一个 SVG 路径里，不随想法数量增加节点；层本身不接收指针事件。
 * 指针移动时用几何信息判断落在哪一处想法上，只为那一处临时放上可点击的热区。
 * 这样正文里的脚注、插图、链接和选词工具栏都不会被划线层挡住。
 */
export class ThoughtLayer {
  /**
   * @param {{
   *   getContainer(): HTMLElement | null,
   *   onOpen(group: Group, event: MouseEvent | null): void,
   *   isSelecting(): boolean,
   *   paged?: boolean,
   * }} options paged 双栏模式：整屏都看得见，不需要滚动；页面上可能另有盖住正文的层，点击改在外层判断
   */
  constructor({ getContainer, onOpen, isSelecting, paged = false }) {
    this.paged = paged;
    this.getContainer = getContainer;
    this.onOpen = onOpen;
    this.isSelecting = isSelecting;

    /** @type {Geometry} */
    this.geometry = EMPTY_GEOMETRY;
    /** @type {HTMLElement | null} */
    this.container = null;
    /** @type {Group | null} */
    this.active = null;
    /** 当前高亮由键盘选中。滚动会让静止的指针触发移动事件，此时不能改掉键盘的选择 */
    this.pinned = false;
    this.pointer = { x: 0, y: 0 };
    /** @type {EventTarget | null} */
    this.pointerTarget = null;
    this.pressed = { x: 0, y: 0 };
    this.#scrollingUntil = 0;

    this.root = document.createElement('div');
    this.root.className = 'wrp-thoughts';
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('aria-hidden', 'true');
    this.path = document.createElementNS(SVG_NS, 'path');
    svg.append(this.path);
    this.root.append(svg);

    this.track = perFrame(() => this.#updateFromPointer());
    this.root.addEventListener('click', (event) => this.#onClick(event));
  }

  /** 离屏复用的热区节点池，避免鼠标扫过正文时频繁创建与销毁 DOM 元素 @type {HTMLDivElement[]} */
  #pool = [];
  /** 当前挂载的热区节点 @type {HTMLDivElement[]} */
  #activeHits = [];
  /** 键盘平滑滚动保护截止时间戳 */
  #scrollingUntil = 0;
  /** 当前容器内是否存在脚注、链接、按钮或插图；不存在时整章可 0 次调用 elementsFromPoint */
  #hasNativeTargets = false;
  /** 容器结构变动监听：动态插入脚注或工具栏时刷新 #hasNativeTargets @type {MutationObserver | null} */
  #targetObserver = null;

  #refreshNativeTargets() {
    this.#hasNativeTargets = Boolean(this.container?.querySelector(`${SEL.nativeInteractive}, ${SEL.image}`));
  }

  /** @param {PointerEvent} event */
  #onPointer = (event) => {
    if (event.type === 'pointerdown') {
      this.pressed = { x: event.clientX, y: event.clientY };
      this.#scrollingUntil = 0;
    } else if (event.buttons) {
      // 按住拖动是在选字，不要在途中改变指针下的元素
      return;
    } else if (this.pinned) {
      const moved = Math.hypot(event.clientX - this.pointer.x, event.clientY - this.pointer.y);
      if (moved === 0 || (performance.now() < this.#scrollingUntil && moved <= JITTER_TOLERANCE)) return;
    }
    this.pinned = false;
    this.pointer = { x: event.clientX, y: event.clientY };
    this.pointerTarget = event.target;
    // 触屏没有悬停阶段，必须在合成 click 之前放好热区
    if (event.type === 'pointerdown') this.#updateFromPointer();
    else this.track.schedule();
  };

  /** @param {PointerEvent} event */
  #onLeave = (event) => {
    // 触屏抬起手指时先触发 pointerleave 再触发 click，热区要留到点击之后；
    // 手指转为滚动时浏览器会改发 pointercancel
    if (event.type === 'pointerleave' && event.pointerType === 'touch') return;
    this.track.cancel();
    if (!this.pinned) this.setActive(null);
  };

  /** 读者自己滚动后，下一次键盘跳转应从当前视野重新开始 */
  #onWheel = () => {
    this.#scrollingUntil = 0;
    this.pinned = false;
  };

  #onScrollEnd = () => {
    this.#scrollingUntil = 0;
  };

  #updateFromPointer() {
    if (!this.root.isConnected) return;
    const { x, y } = this.pointer;
    const box = this.root.getBoundingClientRect();
    const group = hitTest(this.geometry, x - box.left, y - box.top);
    this.setActive(group && this.#nativeTargetAt(x, y, group) ? null : group);
  }

  /**
   * 判断单个元素是否属于正文自带的可交互目标（脚注、链接、按钮或行内小插图）。
   * @param {Element} el @param {number} maxImageHeight
   */
  #isNativeInteractive(el, maxImageHeight) {
    if (this.root.contains(el) || !this.container?.contains(el)) return false;
    if (el.closest(SEL.nativeInteractive)) return true;
    // 整页背景图也是 img，只有与文字行差不多高的插图才算可点击目标
    return el.matches(SEL.image) && el.getBoundingClientRect().height <= maxImageHeight;
  }

  /**
   * 该位置是否有正文自带的可点击元素。
   * 1. 若本章容器内根本没有脚注、链接、按钮或插图，直接返回 false（整章 0 次 elementsFromPoint）。
   * 2. 划线层为 pointer-events: none：当事件目标不是 .wrp-hit 时，event.target 已是指针正下方的正文元素，直接检查它。
   * 3. 仅当本章存在可交互元素且指针正停在 .wrp-hit 热区上方时，才用 elementsFromPoint 穿透检查热区下方。
   * @param {number} x @param {number} y @param {Group} group
   */
  #nativeTargetAt(x, y, group) {
    if (!this.#hasNativeTargets) return false;
    let maxLineHeight = 0;
    for (const r of group.rects) if (r.h > maxLineHeight) maxLineHeight = r.h;
    const maxImageHeight = maxLineHeight * 1.5;

    const direct = this.pointerTarget;
    if (direct instanceof Element && !direct.classList.contains('wrp-hit')) {
      return this.#isNativeInteractive(direct, maxImageHeight);
    }
    return document.elementsFromPoint(x, y).some((el) => this.#isNativeInteractive(el, maxImageHeight));
  }

  /** 双栏模式下先于站点收到点击。只有确实落在划线上时才拦下 @param {MouseEvent} event */
  #onClickCapture = (event) => {
    if (event.button !== 0 || !this.#isPageSurface(/** @type {Element} */ (event.target))) return;
    this.pointer = { x: event.clientX, y: event.clientY };
    this.pointerTarget = event.target;
    this.#updateFromPointer();
    if (this.active) this.#tryOpen(event);
  };

  /**
   * 点在正文本身或盖住整页的透明层上，才算点在划线上；选字工具条、站点自己的划线等小块元素照常交给站点。
   * @param {Element} target
   */
  #isPageSurface(target) {
    if (target.classList.contains('wrp-hit') || target.querySelector('canvas') || target instanceof HTMLCanvasElement) return true;
    const box = target.getBoundingClientRect();
    const page = this.root.getBoundingClientRect();
    return box.width * box.height > page.width * page.height * 0.4;
  }

  /** @param {MouseEvent} event */
  #onClick(event) {
    const target = /** @type {Element} */ (event.target);
    if (!this.active || !target.classList.contains('wrp-hit')) return;
    this.#tryOpen(event);
  }

  /** @param {MouseEvent} event */
  #tryOpen(event) {
    if (!this.active) return;
    const dragged = Math.hypot(event.clientX - this.pressed.x, event.clientY - this.pressed.y) > DRAG_TOLERANCE;
    if (dragged || this.isSelecting()) return;
    event.stopPropagation();
    this.onOpen(this.active, event);
  }

  /** @returns {boolean} 正文容器尚不存在时返回 false */
  attach() {
    const container = this.getContainer();
    if (!container) return false;
    if (this.root.parentElement === container) return true;
    this.detach();
    this.container = container;
    container.append(this.root);
    this.#refreshNativeTargets();
    this.#targetObserver = new MutationObserver((records) => {
      if (records.some((r) => !this.root.contains(r.target))) this.#refreshNativeTargets();
    });
    this.#targetObserver.observe(container, { childList: true, subtree: true });
    for (const type of /** @type {const} */ (['pointermove', 'pointerdown'])) {
      container.addEventListener(type, this.#onPointer, { passive: true });
    }
    if (this.paged) container.addEventListener('click', this.#onClickCapture, true);
    container.addEventListener('pointerleave', this.#onLeave);
    container.addEventListener('pointercancel', this.#onLeave);
    container.addEventListener('wheel', this.#onWheel, { passive: true });
    window.addEventListener('scrollend', this.#onScrollEnd, { passive: true });
    return true;
  }

  detach() {
    this.track.cancel();
    this.setActive(null);
    this.#scrollingUntil = 0;
    this.pointerTarget = null;
    this.#hasNativeTargets = false;
    this.#targetObserver?.disconnect();
    this.#targetObserver = null;
    this.container?.removeEventListener('pointermove', this.#onPointer);
    this.container?.removeEventListener('pointerdown', this.#onPointer);
    this.container?.removeEventListener('click', this.#onClickCapture, true);
    this.container?.removeEventListener('pointerleave', this.#onLeave);
    this.container?.removeEventListener('pointercancel', this.#onLeave);
    this.container?.removeEventListener('wheel', this.#onWheel);
    window.removeEventListener('scrollend', this.#onScrollEnd);
    this.container = null;
    this.root.remove();
  }

  /** @param {Geometry} geometry */
  render(geometry) {
    const keep = this.active?.id;
    this.setActive(null);
    this.geometry = geometry;
    this.#refreshNativeTargets();
    this.path.setAttribute('d', toPath(geometry.segments));
    if (keep) this.setActive(geometry.byId.get(keep) ?? null);
  }

  /** @param {Group | null} group */
  setActive(group) {
    if (this.active === group) return;
    this.active = group;
    const rects = group?.rects ?? [];
    const active = this.#activeHits;

    // 多出的热区移出文档并放回复用池，保证非激活态 DOM 零多余节点
    while (active.length > rects.length) {
      const hit = /** @type {HTMLDivElement} */ (active.pop());
      hit.remove();
      if (this.#pool.length < MAX_HIT_POOL) this.#pool.push(hit);
    }

    for (let i = 0; i < rects.length; i++) {
      const { x, y, w, h } = rects[i];
      let hit = active[i];
      if (!hit) {
        hit = this.#pool.pop() ?? document.createElement('div');
        hit.className = 'wrp-hit';
        active.push(hit);
        this.root.append(hit);
      }
      const { style } = hit;
      style.left = `${x}px`;
      style.top = `${y}px`;
      style.width = `${w}px`;
      style.height = `${h}px`;
    }
  }

  /**
   * 跳到相邻的一处想法。已有选中项时按顺序前后移动，否则从当前视野开始找。
   * @param {1 | -1} direction @returns {Group | null} 没有更多时返回 null
   */
  step(direction) {
    if (!this.root.isConnected) return null;
    const { groups } = this.geometry;
    const top = this.root.getBoundingClientRect().top;
    const anchor = window.innerHeight * 0.35;
    const y = (/** @type {Group} */ g) => top + g.rects[0].y;

    let index;
    if (this.paged) {
      index = this.active ? groups.indexOf(this.active) + direction : direction > 0 ? 0 : groups.length - 1;
    } else if (this.active && (this.pinned || (y(this.active) > 0 && y(this.active) < window.innerHeight))) {
      index = groups.indexOf(this.active) + direction;
    } else if (direction > 0) {
      index = groups.findIndex((g) => y(g) >= VISIBLE_TOP);
    } else {
      index = groups.findLastIndex((g) => y(g) < VISIBLE_TOP);
    }
    const group = groups[index];
    if (!group) return null;

    if (!this.paged) {
      const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
      this.#scrollingUntil = reduced ? 0 : performance.now() + SMOOTH_SCROLL_GUARD_MS;
      window.scrollTo({ top: window.scrollY + y(group) - anchor, behavior: reduced ? 'auto' : 'smooth' });
    }
    this.setActive(group);
    this.pinned = true;
    return group;
  }
}
