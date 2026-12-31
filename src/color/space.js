/**
 * 颜色空间换算与对比度。全部为纯函数，RGB 通道取值 0-255。
 * OKLab 公式见 Björn Ottosson, "A perceptual color space for image processing" (2020)。
 *
 * @typedef {{ r: number, g: number, b: number }} Rgb
 * @typedef {{ l: number, c: number, h: number }} Oklch  l: 0-1，h: 弧度
 */

/** @param {number} n */
export const clampByte = (n) => Math.max(0, Math.min(255, Math.round(n)));

/** @param {string} hex 形如 #RRGGBB @returns {Rgb} */
export function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

/** @param {Rgb} rgb */
export function rgbToHex({ r, g, b }) {
  return `#${[r, g, b].map((v) => clampByte(v).toString(16).padStart(2, '0')).join('')}`.toUpperCase();
}

/** @param {Rgb} rgb @param {number} alpha */
export function rgba({ r, g, b }, alpha) {
  return `rgba(${clampByte(r)}, ${clampByte(g)}, ${clampByte(b)}, ${Number(alpha.toFixed(3))})`;
}

/** 按权重混合两色，weight 为 b 所占比例 @param {Rgb} a @param {Rgb} b @param {number} weight @returns {Rgb} */
export function mix(a, b, weight) {
  const w = Math.max(0, Math.min(1, weight));
  return {
    r: a.r + (b.r - a.r) * w,
    g: a.g + (b.g - a.g) * w,
    b: a.b + (b.b - a.b) * w,
  };
}

/** @param {number} v */
const toLinear = (v) => {
  const s = v / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};

/** @param {number} v */
const toGamma = (v) => 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);

/** WCAG 相对亮度 @param {Rgb} rgb */
export function luminance({ r, g, b }) {
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

/** WCAG 对比度，1-21 @param {Rgb} a @param {Rgb} b */
export function contrast(a, b) {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** @param {Rgb} rgb @returns {Oklch} */
export function rgbToOklch(rgb) {
  const r = toLinear(rgb.r);
  const g = toLinear(rgb.g);
  const b = toLinear(rgb.b);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return {
    l: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    c: Math.hypot(A, B),
    h: Math.atan2(B, A),
  };
}

/** @param {Oklch} lch 线性光下的通道值，可能超出 0-1 */
function oklchToLinear({ l, c, h }) {
  const A = c * Math.cos(h);
  const B = c * Math.sin(h);
  const L = (l + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const M = (l - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const S = (l - 0.0894841775 * A - 1.291485548 * B) ** 3;
  return [
    4.0767416621 * L - 3.3077115913 * M + 0.2309699292 * S,
    -1.2684380046 * L + 2.6097574011 * M - 0.3413193965 * S,
    -0.0041960863 * L - 0.7034186147 * M + 1.707614701 * S,
  ];
}

/** @param {Oklch} lch @returns {Rgb} */
export function oklchToRgb(lch) {
  const [r, g, b] = oklchToLinear(lch).map((v) => clampByte(toGamma(Math.max(0, Math.min(1, v)))));
  return { r, g, b };
}

/** 给定明度与色相，sRGB 能显示的最大彩度 @param {number} l @param {number} h */
export function maxChroma(l, h) {
  if (l <= 0 || l >= 1) return 0;
  let low = 0;
  let high = 0.4;
  for (let i = 0; i < 11; i++) {
    const c = (low + high) / 2;
    const inGamut = oklchToLinear({ l, c, h }).every((v) => v >= -1e-4 && v <= 1 + 1e-4);
    if (inGamut) low = c;
    else high = c;
  }
  return low;
}
