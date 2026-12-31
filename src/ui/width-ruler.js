import { WIDTH_LIMITS, WIDTH_PRESETS } from '../settings/schema.js';
import { h } from './dom.js';

/** @typedef {import('../settings/schema.js').WidthUnit} WidthUnit */

/** 站点按钮栏等占用的横向空间，与 site.css 中的 --wrp-page-width 一致 */
const RESERVED = 104;
const SNAP_PX = 14;

/** 当前窗口能容纳的最大页面宽度 */
export const availableWidth = () => window.innerWidth - RESERVED;

/** @param {number} value @param {WidthUnit} unit */
export const toPixels = (value, unit) => (unit === '%' ? (window.innerWidth * value) / 100 : value);

/**
 * 页面标尺：整条代表浏览器窗口，中间的纸代表正文页面。拖动时在真实页面上画出边线，
 * 松手后才重新排版。键盘操作由隐藏的 range 输入承担。
 * @param {{ onPreview(text: string): void, onCommit(value: number, unit: WidthUnit): void, mountGuides(node: HTMLElement): void }} options
 */
export function createWidthRuler({ onPreview, onCommit, mountGuides }) {
  let value = 1240;
  /** @type {WidthUnit} */
  let unit = 'px';

  const page = h('div', { className: 'ruler-page' }, h('i'), h('i'));
  const input = h('input', { type: 'range', className: 'visually-hidden', 'aria-label': '页面宽度' });
  const element = h('div', { className: 'ruler' }, page, input);

  const size = h('output');
  const guides = h('div', { className: 'guides', hidden: true }, size);

  function paint() {
    const pixels = Math.min(toPixels(value, unit), availableWidth());
    page.style.setProperty('--share', String(pixels / window.innerWidth));
    input.value = String(value);
    input.setAttribute('aria-valuetext', `${value}${unit}`);
    guides.style.width = `${pixels}px`;
    guides.style.left = `${(document.documentElement.clientWidth - pixels) / 2}px`;
    size.textContent = unit === '%' ? `${value}%，${Math.round(pixels)}px` : `${value}px`;
  }

  /** @param {number} next */
  function preview(next) {
    const { min, max } = WIDTH_LIMITS[unit];
    value = Math.max(min, Math.min(max, next));
    if (!guides.isConnected) mountGuides(guides);
    guides.hidden = false;
    paint();
    onPreview(`${value}${unit}`);
  }

  function commit() {
    guides.hidden = true;
    onCommit(value, unit);
  }

  /** @param {PointerEvent} event */
  function valueAt(event) {
    const box = element.getBoundingClientRect();
    const half = Math.abs(event.clientX - (box.left + box.width / 2));
    const pixels = Math.min((half / (box.width / 2)) * window.innerWidth, availableWidth());
    if (unit === '%') return Math.round((pixels / window.innerWidth) * 100);
    const preset = WIDTH_PRESETS.map((p) => parseInt(p.id, 10)).find((w) => w > 100 && Math.abs(w - pixels) < SNAP_PX);
    return preset ?? Math.round(pixels / 10) * 10;
  }

  element.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    element.setPointerCapture(event.pointerId);
    preview(valueAt(event));
  });
  element.addEventListener('pointermove', (event) => {
    if (element.hasPointerCapture(event.pointerId)) preview(valueAt(event));
  });
  element.addEventListener('pointerup', commit);
  element.addEventListener('pointercancel', commit);

  input.addEventListener('input', () => preview(Number(input.value)));
  input.addEventListener('change', commit);

  return {
    element,
    /** @param {number} nextValue @param {WidthUnit} nextUnit */
    set(nextValue, nextUnit) {
      value = nextValue;
      unit = nextUnit;
      const { min, max } = WIDTH_LIMITS[unit];
      Object.assign(input, { min, max, step: unit === '%' ? 1 : 10 });
      paint();
    },
    hideGuides() {
      guides.hidden = true;
    },
  };
}
