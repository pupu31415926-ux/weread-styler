import { NATIVE_BLUES } from '../site.js';
import { fitToBackgrounds } from './contrast.js';
import { hexToRgb, rgba, rgbToHex } from './space.js';

/** @typedef {import('./space.js').Rgb} Rgb */

const CACHE_LIMIT = 128;

/**
 * 解析 Canvas 归一化后的颜色字符串。
 * 规范规定 fillStyle 读出来只会是 #rrggbb、rgba(...) 或 color(srgb ...)。
 * @param {string} value
 * @returns {(Rgb & { a: number }) | null}
 */
export function parseCanvasColor(value) {
  if (/^#[0-9a-f]{6}$/i.test(value)) return { ...hexToRgb(value), a: 1 };
  const parts = value.match(/^(rgba?|color)\((?:srgb )?([^)]+)\)$/i);
  if (!parts) return null;
  const nums = parts[2].split(/[\s,/]+/).filter(Boolean).map(Number);
  if (nums.length < 3 || !nums.every(Number.isFinite)) return null;
  const scale = parts[1].toLowerCase() === 'color' ? 255 : 1;
  return { r: nums[0] * scale, g: nums[1] * scale, b: nums[2] * scale, a: nums[3] ?? 1 };
}

/** @param {Rgb} c */
const spread = (c) => Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b);

/** 图注、脚注一类的灰色次要文字 @param {Rgb} c */
function isMuted(c) {
  const max = Math.max(c.r, c.g, c.b);
  return spread(c) < 28 && max >= 92 && max <= 175;
}

/** 搜索、选中等高亮蓝 @param {Rgb} c */
const isBlue = (c) => c.b - c.r > 70 && c.b > 160;

/**
 * 书籍自带的彩色文字。普通颜色看通道差即可；夜间模式下的浅色标题通道差很小
 * （如 #F9DBE5），再辅以饱和度识别。正文与注释的灰阶不会命中。
 * @param {Rgb} c
 */
export function isChromatic(c) {
  const d = spread(c);
  if (d >= 28) return true;
  if (d < 14) return false;
  const sum = Math.max(c.r, c.g, c.b) + Math.min(c.r, c.g, c.b);
  return d / (255 - Math.abs(sum - 255)) >= 0.5;
}

/**
 * 生成「原书颜色 → 主题颜色」的映射函数。每个字都会调用一次，因此同一原色只计算一次。
 * @param {import('./palette.js').Palette} palette
 * @param {boolean} keepBookColors
 * @returns {(style: string) => string}
 */
export function createTextMapper(palette, keepBookColors) {
  const { bg, fg, textSec, accent } = palette.rgb;
  /** @type {Map<string, string>} */
  const cache = new Map();

  /** @param {(Rgb & { a: number }) | null} color @param {string} style */
  const resolve = (color, style) => {
    if (!color) return fg;
    if (NATIVE_BLUES.includes(style.toLowerCase())) return accent;
    if (keepBookColors && isChromatic(color)) return fitToBackgrounds(color, [bg]);
    if (isBlue(color)) return accent;
    return isMuted(color) ? textSec : fg;
  };

  return (style) => {
    const hit = cache.get(style);
    if (hit !== undefined) {
      // 接近容量上限时将高频颜色移至队尾，避免多色书籍淘汰正文主色
      if (cache.size >= CACHE_LIMIT - 16) {
        cache.delete(style);
        cache.set(style, hit);
      }
      return hit;
    }
    const parsed = parseCanvasColor(style);
    const alpha = parsed?.a ?? 1;
    const target = resolve(parsed, style);
    // 半透明是原书的排版层次，换色时一并保留
    const mapped = alpha < 0.995 ? rgba(target, alpha) : rgbToHex(target).toLowerCase();
    if (cache.size >= CACHE_LIMIT) {
      const oldest = cache.keys().next().value;
      if (oldest !== undefined) cache.delete(oldest);
    }
    cache.set(style, mapped);
    return mapped;
  };
}
