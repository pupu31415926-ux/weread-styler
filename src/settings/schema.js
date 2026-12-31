import { CUSTOM_ID, PAPER_IDS } from '../color/presets.js';

/**
 * @typedef {{ themeId: string, customBg: string, customText: string }} Slot 一套配色
 * @typedef {'px' | '%'} WidthUnit
 * @typedef {Slot & {
 *   schemaVersion: 3,
 *   followDayNight: boolean,
 *   day: Slot,
 *   night: Slot,
 *   buttonBlendMode: 'tinted' | 'flat',
 *   keepBookColors: boolean,
 *   widthMode: string,
 *   customWidthVal: number,
 *   customWidthUnit: WidthUnit,
 *   scrollThoughtsEnabled: boolean,
 *   thoughtLineOpacity: number,
 * }} Settings
 */

export const WIDTH_PRESETS = [
  { id: '800px', label: '800', desc: '紧凑' },
  { id: '1000px', label: '1000', desc: '官方默认' },
  { id: '1120px', label: '1120', desc: '适中' },
  { id: '1280px', label: '1280', desc: '宽屏推荐' },
  { id: '1440px', label: '1440', desc: '大屏舒展' },
  { id: '85%', label: '85%', desc: '随窗口变化' },
];

/** @type {Record<WidthUnit, { min: number, max: number, fallback: number }>} */
export const WIDTH_LIMITS = {
  px: { min: 560, max: 2400, fallback: 1240 },
  '%': { min: 40, max: 96, fallback: 85 },
};

export const OPACITY_LIMITS = { min: 0.2, max: 0.95 };

/** @type {Readonly<Settings>} */
export const DEFAULTS = Object.freeze({
  schemaVersion: 3,
  themeId: 'parchment',
  customBg: '#F3EAD8',
  customText: '#2A231B',
  followDayNight: true,
  day: Object.freeze({ themeId: 'parchment', customBg: '#F3EAD8', customText: '#2A231B' }),
  night: Object.freeze({ themeId: 'pine_dark', customBg: '#1B1F24', customText: '#CDD3DA' }),
  buttonBlendMode: 'tinted',
  keepBookColors: false,
  widthMode: '1280px',
  customWidthVal: 1240,
  customWidthUnit: 'px',
  scrollThoughtsEnabled: true,
  thoughtLineOpacity: 0.58,
});

/** @param {unknown} v @returns {Record<string, unknown>} */
const asObject = (v) => (v && typeof v === 'object' ? /** @type {any} */ (v) : {});

/**
 * 规范化十六进制颜色，支持 #abc 与省略 # 的写法；无效时返回 fallback。
 * @template T
 * @param {unknown} value @param {T} fallback @returns {string | T}
 */
export function normalizeHex(value, fallback) {
  if (typeof value !== 'string') return fallback;
  const s = value.trim().replace(/^#?/, '#');
  if (/^#[0-9a-f]{6}$/i.test(s)) return s.toUpperCase();
  if (/^#[0-9a-f]{3}$/i.test(s)) return `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}`.toUpperCase();
  return fallback;
}

/**
 * @param {unknown} raw @param {WidthUnit} unit @param {number} [fallback]
 */
export function clampWidth(raw, unit, fallback = WIDTH_LIMITS[unit].fallback) {
  // Number('') 与 Number(null) 都是 0，需先排除空值，否则清空输入框会被当成最小宽度
  const n = raw === '' || raw === null || raw === undefined ? NaN : Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(WIDTH_LIMITS[unit].min, Math.min(WIDTH_LIMITS[unit].max, Math.round(n)));
}

/** @param {unknown} raw @param {Slot} fallback @returns {Slot} */
function sanitizeSlot(raw, fallback) {
  const src = asObject(raw);
  return {
    themeId: PAPER_IDS.includes(String(src.themeId)) ? String(src.themeId) : fallback.themeId,
    customBg: normalizeHex(src.customBg, fallback.customBg),
    customText: normalizeHex(src.customText, fallback.customText),
  };
}

/** @param {unknown} v @param {boolean} fallback */
const asBoolean = (v, fallback) => (v === undefined ? fallback : Boolean(v));

/**
 * 把任意来源（本地存储、其他标签页、导入）的数据整理成合法设置。
 *
 * v2 及更早的数据没有 followDayNight：老用户升级后保持「全天一套配色」，外观不变；
 * 只有全新安装才默认按日夜切换。旧字段的名称与含义都没有变，降级回 1.x 也能读取。
 * @param {unknown} raw
 * @returns {Settings}
 */
export function sanitize(raw) {
  const src = asObject(raw);
  const isExisting = Object.keys(src).length > 0;
  /** @type {WidthUnit} */
  const unit = src.customWidthUnit === '%' ? '%' : 'px';
  const widthMode = String(src.widthMode);
  const opacity = Number(src.thoughtLineOpacity ?? NaN);

  return {
    schemaVersion: 3,
    ...sanitizeSlot(src, DEFAULTS),
    followDayNight: asBoolean(src.followDayNight, isExisting ? false : DEFAULTS.followDayNight),
    day: sanitizeSlot(src.day, DEFAULTS.day),
    night: sanitizeSlot(src.night, DEFAULTS.night),
    buttonBlendMode: src.buttonBlendMode === 'flat' ? 'flat' : 'tinted',
    keepBookColors: asBoolean(src.keepBookColors, DEFAULTS.keepBookColors),
    widthMode:
      widthMode === CUSTOM_ID || WIDTH_PRESETS.some((p) => p.id === widthMode) ? widthMode : DEFAULTS.widthMode,
    customWidthVal: clampWidth(src.customWidthVal, unit),
    customWidthUnit: unit,
    scrollThoughtsEnabled: asBoolean(src.scrollThoughtsEnabled, DEFAULTS.scrollThoughtsEnabled),
    thoughtLineOpacity: Number.isFinite(opacity)
      ? Math.max(OPACITY_LIMITS.min, Math.min(OPACITY_LIMITS.max, Number(opacity.toFixed(2))))
      : DEFAULTS.thoughtLineOpacity,
  };
}

/** 滚动模式的目标宽度，如 1280px 或 85% @param {Settings} s */
export function widthCss(s) {
  return s.widthMode === CUSTOM_ID ? `${s.customWidthVal}${s.customWidthUnit}` : s.widthMode;
}
