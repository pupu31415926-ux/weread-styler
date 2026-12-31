import { luminance, maxChroma, oklchToRgb, rgbToOklch } from './space.js';

/** @typedef {import('./space.js').Rgb} Rgb */

/** WCAG 2.x AA 级正文对比度 */
export const AA = 4.5;

const WHITE = { r: 255, g: 255, b: 255 };
const BLACK = { r: 0, g: 0, b: 0 };

/** 粉彩压暗后彩度会放大，超过该比例（占该明度可用彩度）就显得刺眼 */
const MAX_GROWN_CHROMA = 0.66;

/**
 * 返回一个函数，计算某种颜色在这些背景上的最低对比度。
 * 最低值只可能出现在最亮或最暗的背景上，因此每次只需比较两个亮度。
 * @param {Rgb[]} backgrounds @returns {(color: Rgb) => number}
 */
export function contrastAgainst(backgrounds) {
  const lums = backgrounds.map(luminance);
  const darkest = Math.min(...lums) + 0.05;
  const lightest = Math.max(...lums) + 0.05;
  return (color) => {
    const lum = luminance(color) + 0.05;
    if (lum <= darkest) return darkest / lum;
    if (lum >= lightest) return lum / lightest;
    // 介于最暗与最亮之间，中间的背景可能更接近，需要逐个比较
    return Math.min(...lums.map((bg) => Math.max(lum, bg + 0.05) / Math.min(lum, bg + 0.05)));
  };
}

/**
 * 让颜色在所有给定背景上都清晰可读。
 *
 * 已经达标的颜色原样返回；否则在 OKLCH 中保持色相，只把明度移动到刚好达标的位置。
 * 彩度按「占该明度可用彩度的比例」保持：微信读书夜间会把深酒红提亮成浅粉，
 * 若直接保持绝对彩度，压暗后会发灰，读者认不出原来的颜色。本来就鲜明的颜色不受上限影响。
 *
 * @param {Rgb} color
 * @param {Rgb[]} backgrounds
 * @param {number} [target]
 * @returns {Rgb}
 */
export function fitToBackgrounds(color, backgrounds, target = AA) {
  const contrastOf = contrastAgainst(backgrounds);
  if (contrastOf(color) >= target) return color;

  const { l, c, h } = rgbToOklch(color);
  const available = maxChroma(l, h);
  const relative = available > 0 ? Math.min(c / available, 1) : 0;
  /** @param {number} lightness */
  const at = (lightness) => {
    const max = maxChroma(lightness, h);
    return oklchToRgb({ l: lightness, c: Math.min(relative * max, Math.max(c, MAX_GROWN_CHROMA * max)), h });
  };

  // 朝上限更高的方向移动。单一背景一定有解；多个背景明暗跨度过大时取能达到的最好结果
  let good = contrastOf(WHITE) > contrastOf(BLACK) ? 1 : 0;
  let bad = l;
  for (let i = 0; i < 14; i++) {
    const mid = (good + bad) / 2;
    if (contrastOf(at(mid)) >= target) good = mid;
    else bad = mid;
  }
  return at(good);
}
