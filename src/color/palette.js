import { AA, contrastAgainst, fitToBackgrounds } from './contrast.js';
import { clampByte, contrast, hexToRgb, luminance, mix, rgba, rgbToHex } from './space.js';

/** @typedef {import('./space.js').Rgb} Rgb */

const WHITE = { r: 255, g: 255, b: 255 };
const BLACK = { r: 0, g: 0, b: 0 };

/** @param {Rgb} c @returns {Rgb} */
const quantize = (c) => ({ r: clampByte(c.r), g: clampByte(c.g), b: clampByte(c.b) });

/**
 * 在「尽量淡」与「看得清」之间取值：从目标淡化程度开始，逐步加深直到达标。
 * 文字色本身就不达标时返回文字色，不会比正文更淡。
 * @param {Rgb} fg @param {Rgb} bg @param {number} fade @param {Rgb[]} surfaces
 */
function softenText(fg, bg, fade, surfaces) {
  const contrastOf = contrastAgainst(surfaces);
  for (let w = fade; w > 0; w -= 0.02) {
    const candidate = quantize(mix(fg, bg, w));
    if (contrastOf(candidate) >= AA) return candidate;
  }
  return fg;
}

/**
 * 由一张纸（背景）和一种墨（文字）推导整套界面颜色。
 * @param {string} bgHex
 * @param {string} textHex
 * @param {'tinted' | 'flat'} blend tinted 保留轻微层次，flat 与页面完全一体
 */
export function derivePalette(bgHex, textHex, blend) {
  const bg = hexToRgb(bgHex);
  const fg = hexToRgb(textHex);
  const isDark = luminance(bg) < 0.36;
  const flat = blend === 'flat';

  // 页外留白：同色相，只做极轻的明度差
  const outer = quantize(flat ? bg : isDark ? mix(bg, BLACK, 0.24) : mix(bg, fg, 0.04));

  // 右侧悬浮按钮、「下一章」等控件
  const button = quantize(
    flat
      ? mix(bg, fg, isDark ? 0.05 : 0.035)
      : isDark
        ? mix(bg, WHITE, 0.075)
        : mix(mix(bg, WHITE, 0.34), fg, 0.035)
  );
  const buttonHover = quantize(mix(button, fg, isDark ? 0.12 : 0.085));
  const buttonActive = quantize(mix(button, fg, isDark ? 0.18 : 0.13));

  // 目录、笔记、想法等浮层，以及浮层里的卡片
  const panel = quantize(mix(bg, WHITE, isDark ? 0.055 : 0.28));
  const card = quantize(mix(bg, WHITE, isDark ? 0.095 : 0.52));
  const subtle = quantize(mix(bg, fg, isDark ? 0.09 : 0.055));

  const surfaces = [bg, outer, button, panel, card, subtle];
  const textSec = softenText(fg, bg, 0.3, surfaces);
  const textMuted = softenText(fg, bg, 0.48, surfaces);
  // 读者可以把字色调得很淡，但设置面板必须始终看得清，否则就没法调回来了
  const uiSurfaces = [panel, card, subtle];
  const uiText = quantize(fitToBackgrounds(fg, uiSurfaces));
  const uiTextSec = softenText(uiText, bg, 0.3, uiSurfaces);
  const accent = quantize(
    fitToBackgrounds(hexToRgb(isDark ? '#38A3FF' : '#197CE6'), [...surfaces, buttonHover])
  );
  const onAccent = contrast(accent, WHITE) >= contrast(accent, BLACK) ? WHITE : BLACK;

  return {
    isDark,
    rgb: { bg, fg, textSec, accent },
    /** @type {Record<string, string>} CSS 变量名（不含 --wrp- 前缀）到取值 */
    vars: {
      bg: rgbToHex(bg),
      'outer-bg': rgbToHex(outer),
      'topbar-bg': flat ? rgbToHex(bg) : rgba(bg, 0.96),
      'btn-bg': rgbToHex(button),
      'btn-hover': rgbToHex(buttonHover),
      'btn-active': rgbToHex(buttonActive),
      'panel-bg': rgbToHex(panel),
      'card-bg': rgbToHex(card),
      'subtle-fill': rgbToHex(subtle),
      text: rgbToHex(fg),
      'text-sec': rgbToHex(textSec),
      'text-muted': rgbToHex(textMuted),
      'ui-text': rgbToHex(uiText),
      'ui-text-sec': rgbToHex(uiTextSec),
      border: rgba(uiText, isDark ? 0.14 : 0.1),
      'border-strong': rgba(uiText, isDark ? 0.22 : 0.16),
      shadow: isDark ? '0 4px 20px rgba(0, 0, 0, 0.34)' : `0 4px 18px ${rgba(fg, 0.07)}`,
      'panel-shadow': isDark ? '0 14px 44px rgba(0, 0, 0, 0.52)' : `0 12px 40px ${rgba(fg, 0.13)}`,
      accent: rgbToHex(accent),
      'on-accent': rgbToHex(onAccent),
      scrollbar: rgba(fg, isDark ? 0.24 : 0.2),
      'scrollbar-hover': rgba(fg, isDark ? 0.42 : 0.36),
    },
  };
}

/** @typedef {ReturnType<typeof derivePalette>} Palette */
