import { derivePalette } from './color/palette.js';
import { CUSTOM_ID, findPaper } from './color/presets.js';
import { rgba } from './color/space.js';
import { createTextMapper } from './color/text-mapper.js';
import { setTextMapper } from './reader/canvas-hook.js';
import { createInkKeeper } from './reader/ink.js';
import { activeSlot } from './settings/slots.js';
import { DAY_CLASS } from './site.js';
import { crossfade } from './util/crossfade.js';
import { setRootAttr, setRootVar } from './util/root-vars.js';

/** @typedef {import('./settings/schema.js').Settings} Settings */
/** @typedef {import('./settings/schema.js').Slot} Slot */

const NEUTRAL_LINE = { r: 120, g: 126, b: 136 };

export const isNativeDay = () => document.body?.classList.contains(DAY_CLASS) ?? true;

/** 一套配色对应的纸与墨；「原生默认」返回 null @param {Slot} slot */
export function colorsOf({ themeId, customBg, customText }) {
  if (themeId === CUSTOM_ID) return { bg: customBg, text: customText };
  const paper = findPaper(themeId);
  return paper && { bg: paper.bg, text: paper.text };
}

/**
 * 把设置变成页面外观：CSS 变量、根节点属性、正文画布颜色。
 * @param {{ getSettings(): Settings, repaint(): void }} deps
 */
export function createAppearance({ getSettings, repaint }) {
  /** @type {import('./color/palette.js').Palette | null} */
  let palette = null;
  /** 画布上次绘制所用的颜色，相同则不必重绘 */
  let painted = '';
  /** 当前这套颜色是按日间还是夜间选的 @type {boolean | null} */
  let day = null;
  const ink = createInkKeeper({
    repaint,
    // 类名的变化要等站点的代码执行完才会通知过来，而站点往往改完类名紧接着就重画正文。
    // 所以在它落笔之前先看一眼，免得又用旧颜色画一遍
    beforeDraw() {
      if (day !== null && day !== isNativeDay() && apply()) ink.changed();
    },
  });
  /** @type {string[]} */
  let varNames = [];

  /** @returns {boolean} 正文颜色是否变化 */
  function apply() {
    const s = getSettings();
    day = isNativeDay();
    const colors = colorsOf(activeSlot(s, day));
    palette = colors && derivePalette(colors.bg, colors.text, s.buttonBlendMode);

    const vars = palette?.vars ?? {};
    for (const name of varNames) if (!(name in vars)) setRootVar(name, null);
    varNames = Object.keys(vars);
    for (const name of varNames) setRootVar(name, vars[name]);

    setRootVar('thought-line', rgba(palette?.rgb.fg ?? NEUTRAL_LINE, s.thoughtLineOpacity));
    setRootVar('thought-line-hover', palette ? rgba(palette.rgb.fg, 0.92) : null);
    setRootAttr('data-wrp-theme', palette && (palette.isDark ? 'dark' : 'light'));
    // 主题明暗与微信读书当前的图标套系相反时，翻转单色图标
    setRootAttr('data-wrp-invert-icons', palette && palette.isDark === day ? '' : null);

    const signature = colors ? `${colors.bg}|${colors.text}|${s.keepBookColors}` : 'native';
    if (signature === painted) return false;
    painted = signature;
    setTextMapper(palette && createTextMapper(palette, s.keepBookColors));
    return true;
  }

  return {
    /** 进入阅读页 */
    start: ink.start,
    /** @param {{ transition?: boolean }} [options] */
    refresh({ transition = false } = {}) {
      if (transition) {
        crossfade(() => {
          if (apply()) ink.changedNow();
        });
      } else if (apply()) {
        ink.changed();
      }
    },
    /** 离开阅读页 */
    clear() {
      ink.stop();
      day = null;
      palette = null;
      painted = '';
      varNames = [];
      setTextMapper(null);
    },
    get palette() { return palette; },
    inkDiagnostics: ink.diagnostics,
  };
}
