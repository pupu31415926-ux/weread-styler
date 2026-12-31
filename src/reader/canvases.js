/** 判断哪些画布是读者此刻看得见的 */

/** @typedef {{ canvas: HTMLCanvasElement, box: DOMRect }} Placed */

/** @param {HTMLCanvasElement} canvas */
export function isShown(canvas) {
  if (!canvas.isConnected || !canvas.width || !canvas.height) return false;
  if (typeof canvas.checkVisibility === 'function') {
    return canvas.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  }
  return canvas.getClientRects().length > 0 && getComputedStyle(canvas).visibility !== 'hidden';
}

/** @param {HTMLCanvasElement[]} canvases @returns {Placed[]} */
export const place = (canvases) => canvases.filter(isShown).map((canvas) => ({ canvas, box: canvas.getBoundingClientRect() }));

/** @param {Placed} item */
export const isInWindow = ({ box }) => box.right > 0 && box.bottom > 0 && box.left < window.innerWidth && box.top < window.innerHeight;

/**
 * 前后几页可能叠放在同一个位置，只有最上面的看得见
 * @param {Placed[]} items
 */
export function dropCovered(items) {
  const overlap = (/** @type {DOMRect} */ a, /** @type {DOMRect} */ b) =>
    Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
  /** 在共同祖先之下比较层级；相同时按文档顺序，后面的在上 */
  const isAbove = (/** @type {Placed} */ { canvas: a }, /** @type {Placed} */ { canvas: b }) => {
    /** @param {Element} el @param {Element} other */
    const branch = (el, other) => {
      let node = el;
      while (node.parentElement && !node.parentElement.contains(other)) node = node.parentElement;
      return node;
    };
    const level = (/** @type {Element} */ el) => parseInt(getComputedStyle(el).zIndex, 10) || 0;
    const difference = level(branch(a, b)) - level(branch(b, a));
    return difference ? difference > 0 : Boolean(b.compareDocumentPosition(a) & Node.DOCUMENT_POSITION_FOLLOWING);
  };
  return items.filter(
    (item) => !items.some((other) => other !== item && overlap(item.box, other.box) > item.box.width * item.box.height * 0.8 && isAbove(other, item))
  );
}
