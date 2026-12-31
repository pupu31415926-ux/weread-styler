/**
 * 创建元素。内容一律作为文本写入，站点数据不会被当成 HTML 解析。
 * @template {keyof HTMLElementTagNameMap} K
 * @param {K} tag
 * @param {Record<string, any>} [props]
 * @param {...(Node | string | null | undefined | false)} children
 * @returns {HTMLElementTagNameMap[K]}
 */
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === false) continue;
    if (key.startsWith('on')) {
      el.addEventListener(key.slice(2), value);
    } else if (
      key !== 'style' &&
      key !== 'list' &&
      key !== 'role' &&
      !key.startsWith('aria') &&
      !key.startsWith('data-') &&
      key in el
    ) {
      /** @type {any} */ (el)[key] = value;
    } else {
      el.setAttribute(key, value === true ? '' : String(value));
    }
  }
  el.append(.../** @type {(Node | string)[]} */ (children.filter((c) => c || c === '')));
  return el;
}

/**
 * 创建轻点空白关闭的遮罩层。要求按下与抬起均落在遮罩自身上，
 * 避免在面板内拖动滑块或框选导入文字滑出边界松手时误关面板。
 * @param {() => void} onDismiss
 */
export function createBackdrop(onDismiss) {
  let pressedOnSelf = false;
  const backdrop = h('div', {
    className: 'backdrop',
    onpointerdown: (/** @type {PointerEvent} */ event) => {
      pressedOnSelf = event.target === backdrop;
    },
    onclick: (/** @type {MouseEvent} */ event) => {
      if (event.target !== backdrop) return;
      // detail === 0 兼容键盘触发或脚本直接调用 click()
      if (pressedOnSelf || event.detail === 0) onDismiss();
      pressedOnSelf = false;
    },
  });
  return backdrop;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

/** @param {string[]} paths @param {string} [viewBox] */
export function icon(paths, viewBox = '0 0 24 24') {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', viewBox);
  svg.setAttribute('aria-hidden', 'true');
  for (const d of paths) {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', d);
    svg.append(path);
  }
  return svg;
}

export const ICONS = {
  palette: [
    'M12 3a9 9 0 1 0 0 18c1 0 1.6-.7 1.6-1.6 0-.45-.2-.8-.45-1.1-.27-.3-.42-.65-.42-1.1 0-.9.7-1.6 1.6-1.6h1.9A4.8 4.8 0 0 0 21 10.8C21 6.5 17 3 12 3Z',
    'M7.6 12.4v.01M9.2 8.2v.01M13.8 7.2v.01M17.2 10v.01',
  ],
  sun: ['M8 5.2a2.8 2.8 0 1 0 0 5.6 2.8 2.8 0 0 0 0-5.6Z', 'M8 1v1.4M8 13.6V15M1 8h1.4M13.6 8H15M3 3l1 1M12 12l1 1M13 3l-1 1M4 12l-1 1'],
  moon: ['M13.6 9.8A6 6 0 0 1 6.2 2.4a6 6 0 1 0 7.4 7.4Z'],
};
