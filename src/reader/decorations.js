import { hexToRgb, luminance } from '../color/space.js';
import { SEL } from '../site.js';

const CLASS = 'wrp-neutral-block';
/** 小于该尺寸的多半是分隔线、边框或装饰，不是底色 */
const MIN_HEIGHT = 40;
const MIN_WIDTH_RATIO = 0.5;
const LIGHT_THRESHOLD = luminance(hexToRgb('#EBEBEB'));
const DARK_THRESHOLD = luminance(hexToRgb('#2E2E2E'));

/** @param {string} css getComputedStyle 返回的 rgb()/rgba() */
export function isNeutralBackground(css) {
  const n = css.match(/[\d.]+/g)?.map(Number);
  if (!n || n.length < 3 || n[3] === 0) return false;
  const [r, g, b] = n;
  if (Math.max(r, g, b) - Math.min(r, g, b) > 10) return false;
  const lum = luminance({ r, g, b });
  return lum > LIGHT_THRESHOLD || lum < DARK_THRESHOLD;
}

/**
 * 有些书给正文铺了大片纯白或近黑的底色，换主题后会露出一块突兀的白。
 * 只处理这类没有设计含义的中性底色；标题竖条、分隔线、彩色底纹保持原样。
 *
 * 严格分离「批量几何/样式读取」与「批量类名写入」，避免循环内读写交替引发强制同步重排（Layout Thrashing）。
 * @param {HTMLElement} root
 */
export function blendNeutralBlocks(root) {
  const blocks = /** @type {NodeListOf<HTMLElement>} */ (root.querySelectorAll(SEL.decoration));
  if (!blocks.length) return;

  const minWidth = root.offsetWidth * MIN_WIDTH_RATIO;
  /** @type {HTMLElement[]} */
  const matched = [];
  for (const el of blocks) {
    if (el.classList.contains(CLASS)) continue;
    const isLarge = el.offsetHeight >= MIN_HEIGHT && el.offsetWidth >= minWidth;
    if (isLarge && isNeutralBackground(getComputedStyle(el).backgroundColor)) {
      matched.push(el);
    }
  }
  for (const el of matched) el.classList.add(CLASS);
}
