// ==UserScript==
// @name         微信读书网页版样式与书友想法增强
// @namespace    https://github.com/pupu31415926-ux/weread-styler
// @version      1.1.0
// @description  调整微信读书网页版背景与文本配色（原生功能按钮同色系融合无断层）、滚动模式多档位/自定义阅读宽度、滚动模式下加载并交互书友想法
// @author       pupu31415926-ux
// @homepageURL  https://github.com/pupu31415926-ux/weread-styler
// @supportURL   https://github.com/pupu31415926-ux/weread-styler/issues
// @downloadURL  https://raw.githubusercontent.com/pupu31415926-ux/weread-styler/main/weread-style-thoughts.user.js
// @updateURL    https://raw.githubusercontent.com/pupu31415926-ux/weread-styler/main/weread-style-thoughts.user.js
// @match        https://weread.qq.com/web/*
// @icon         https://weread.qq.com/favicon.ico
// @run-at       document-start
// @grant        none
// @sandbox      raw
// @inject-into  page
// @noframes
// @license      MIT
// ==/UserScript==

(function () {
  'use strict';

  const SCRIPT_ID = 'wr-style-thoughts-enhancer';
  const SCRIPT_VERSION = '1.1.0';
  if (window.__wrStyleThoughtsEnhancer) return;

  const STORAGE_KEY = 'wr_style_thoughts_settings_v1';
  const DEBUG_KEY = 'wrp_debug';

  // ==================== 0. 诊断日志、性能打点与 SPA 路由判定 ====================
  const perfStats = {
    moduleResolveMs: 0,
    lastSyncMs: 0,
    lastUnderlineRenderMs: 0,
  };

  function nowMs() {
    return typeof performance !== 'undefined' && typeof performance.now === 'function'
      ? performance.now()
      : Date.now();
  }

  function isDebugEnabled() {
    try {
      return localStorage.getItem(DEBUG_KEY) === '1';
    } catch (_) {
      return false;
    }
  }

  function debugLog(stage, detail) {
    if (!isDebugEnabled()) return;
    console.debug(`[weread-styler] ${stage}`, detail !== undefined ? detail : '');
  }

  function isReaderRoutePath(pathname) {
    const p = typeof pathname === 'string' ? pathname : window.location.pathname;
    return /^\/web\/(?:mp\/|app\/)?reader(?:\/|$)/.test(p);
  }

  // 阅读页路径形如 /web/reader/<书籍>k<章节>，换章只改变 k 之后的部分。
  // 去掉章节段后作为书籍标识：换书才需要整体重建，换章交给控制器内的 watcher 处理。
  function getReaderBookKey(pathname) {
    const p = typeof pathname === 'string' ? pathname : window.location.pathname;
    return p.replace(/\/+$/, '').replace(/(\/[^/k]+)k[^/]*$/, '$1');
  }

  let isOnReaderRoute = isReaderRoutePath();
  let readerBookKey = isOnReaderRoute ? getReaderBookKey() : '';

  // ==================== 1. 预设主题与宽度配置 ====================
  const THEME_PRESETS = [
    {
      id: 'default',
      name: '原生默认',
      desc: '跟随微信读书日/夜开关',
      bg: null,
      text: null,
      previewBg: 'linear-gradient(135deg, #ffffff 50%, #1c1c1d 50%)',
      previewText: '#1b88ee',
    },
    {
      id: 'parchment',
      name: '羊皮暖黄',
      desc: '经典纸书温润护眼',
      bg: '#F5EFE0',
      text: '#2C241B',
    },
    {
      id: 'sage',
      name: '豆沙青绿',
      desc: '柔和低饱和草木绿',
      bg: '#DCEAD6',
      text: '#1E2D22',
    },
    {
      id: 'almond',
      name: '杏仁米白',
      desc: '轻盈暖白久读不累',
      bg: '#FAF6EC',
      text: '#262421',
    },
    {
      id: 'mist',
      name: '水墨雅灰',
      desc: '柔和低对比现代感',
      bg: '#E7EAEE',
      text: '#1F252E',
    },
    {
      id: 'lotus',
      name: '藕荷浅粉',
      desc: '柔和暖调舒缓视觉',
      bg: '#F4EAE8',
      text: '#2F2323',
    },
    {
      id: 'pine_dark',
      name: '松烟暗夜',
      desc: '墨绿深色静谧护眼',
      bg: '#19221E',
      text: '#C8D5CE',
    },
    {
      id: 'slate_dark',
      name: '深空夜读',
      desc: '蓝灰暗夜柔和对比',
      bg: '#171B22',
      text: '#C9D1DF',
    },
  ];

  const WIDTH_PRESETS = [
    { id: '800px', label: '800px', tag: '紧凑' },
    { id: '1000px', label: '1000px', tag: '官方默认' },
    { id: '1120px', label: '1120px', tag: '适中' },
    { id: '1280px', label: '1280px', tag: '宽屏推荐' },
    { id: '1440px', label: '1440px', tag: '大屏舒展' },
    { id: '85%', label: '85%', tag: '自适应' },
  ];

  const CUSTOM_WIDTH_LIMITS = {
    px: { min: 560, max: 2400, fallback: 1240 },
    '%': { min: 40, max: 96, fallback: 85 },
  };

  function clampCustomWidth(raw, unit, fallback) {
    const limits = CUSTOM_WIDTH_LIMITS[unit === '%' ? '%' : 'px'];
    // Number('') 与 Number(null) 都是 0，需先排除空值，否则清空输入框会被当成最小宽度
    const num = raw === '' || raw === null || raw === undefined ? NaN : Number(raw);
    if (!Number.isFinite(num)) return fallback !== undefined ? fallback : limits.fallback;
    return Math.max(limits.min, Math.min(limits.max, Math.round(num)));
  }

  const VALID_THEME_IDS = new Set([...THEME_PRESETS.map((t) => t.id), 'custom']);
  const VALID_WIDTH_MODES = new Set([...WIDTH_PRESETS.map((w) => w.id), 'custom']);

  const DEFAULT_SETTINGS = {
    schemaVersion: 2,
    themeId: 'parchment',
    customBg: '#F3EAD8',
    customText: '#2A231B',
    buttonBlendMode: 'tinted', // 'tinted' (同色系微层次) | 'flat' (完全一体沉浸)
    keepBookColors: false,     // 保留原书彩色文字（标题、强调等），关闭时统一为正文色
    widthMode: '1280px',       // preset id or 'custom'
    customWidthVal: 1240,
    customWidthUnit: 'px',     // 'px' | '%'
    scrollThoughtsEnabled: true,
    thoughtLineOpacity: 0.58,
  };

  function clampByte(n) {
    return Math.max(0, Math.min(255, Math.round(n)));
  }

  function normalizeHex(hex, fallback = '#F5EFE0') {
    if (typeof hex !== 'string') return fallback;
    const s = hex.trim();
    if (/^#[0-9a-fA-F]{6}$/.test(s)) return s.toUpperCase();
    if (/^#[0-9a-fA-F]{3}$/.test(s)) {
      return (
        '#' +
        s[1] + s[1] +
        s[2] + s[2] +
        s[3] + s[3]
      ).toUpperCase();
    }
    return fallback;
  }

  function sanitizeSettings(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const themeId = VALID_THEME_IDS.has(src.themeId) ? src.themeId : DEFAULT_SETTINGS.themeId;
    const customBg = normalizeHex(src.customBg, DEFAULT_SETTINGS.customBg);
    const customText = normalizeHex(src.customText, DEFAULT_SETTINGS.customText);
    const buttonBlendMode = src.buttonBlendMode === 'flat' ? 'flat' : 'tinted';
    const keepBookColors = src.keepBookColors === undefined
      ? DEFAULT_SETTINGS.keepBookColors
      : Boolean(src.keepBookColors);
    const widthMode = VALID_WIDTH_MODES.has(src.widthMode) ? src.widthMode : DEFAULT_SETTINGS.widthMode;
    const customWidthUnit = src.customWidthUnit === '%' ? '%' : 'px';
    const customWidthVal = clampCustomWidth(src.customWidthVal, customWidthUnit);
    const scrollThoughtsEnabled = src.scrollThoughtsEnabled === undefined
      ? DEFAULT_SETTINGS.scrollThoughtsEnabled
      : Boolean(src.scrollThoughtsEnabled);
    const rawOp = Number(src.thoughtLineOpacity);
    const thoughtLineOpacity = Number.isFinite(rawOp)
      ? Math.max(0.20, Math.min(0.95, Number(rawOp.toFixed(2))))
      : DEFAULT_SETTINGS.thoughtLineOpacity;

    return {
      schemaVersion: 2,
      themeId,
      customBg,
      customText,
      buttonBlendMode,
      keepBookColors,
      widthMode,
      customWidthVal,
      customWidthUnit,
      scrollThoughtsEnabled,
      thoughtLineOpacity,
    };
  }

  function loadSettings() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return { ...DEFAULT_SETTINGS };
      return sanitizeSettings(JSON.parse(raw));
    } catch (err) {
      debugLog('loadSettings:error', err);
      return { ...DEFAULT_SETTINGS };
    }
  }

  let saveTimer = 0;
  let flushPendingColorInput = null;

  function flushSaveSettings() {
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = 0;
    }
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch (err) {
      debugLog('saveSettings:error', err);
    }
  }

  function saveSettings({ immediate = false } = {}) {
    if (immediate) {
      flushSaveSettings();
      return;
    }
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saveTimer = 0;
      flushSaveSettings();
    }, 280);
  }

  window.addEventListener('pagehide', () => {
    if (typeof flushPendingColorInput === 'function') flushPendingColorInput();
    if (saveTimer) flushSaveSettings();
  });

  const settings = loadSettings();

  // ==================== 2. 色彩科学与同色系按钮融合计算 ====================
  function hexToRgb(hex) {
    const clean = normalizeHex(hex).slice(1);
    return {
      r: parseInt(clean.slice(0, 2), 16),
      g: parseInt(clean.slice(2, 4), 16),
      b: parseInt(clean.slice(4, 6), 16),
    };
  }

  function rgbToHex({ r, g, b }) {
    return (
      '#' +
      [r, g, b]
        .map((v) => clampByte(v).toString(16).padStart(2, '0'))
        .join('')
        .toUpperCase()
    );
  }

  function rgbaStr({ r, g, b }, alpha) {
    return `rgba(${clampByte(r)}, ${clampByte(g)}, ${clampByte(b)}, ${Number(alpha.toFixed(3))})`;
  }

  function mixRgb(c1, c2, weight2) {
    const w = Math.max(0, Math.min(1, weight2));
    return {
      r: c1.r * (1 - w) + c2.r * w,
      g: c1.g * (1 - w) + c2.g * w,
      b: c1.b * (1 - w) + c2.b * w,
    };
  }

  function relativeLuminance({ r, g, b }) {
    const toLinear = (c) => {
      const s = c / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
  }

  function contrastRatio(lumA, lumB) {
    return (Math.max(lumA, lumB) + 0.05) / (Math.min(lumA, lumB) + 0.05);
  }

  function rgbToHsl({ r, g, b }) {
    const max = Math.max(r, g, b) / 255;
    const min = Math.min(r, g, b) / 255;
    const d = max - min;
    const l = (max + min) / 2;
    if (d === 0) return { h: 0, s: 0, l };
    const s = d / (1 - Math.abs(2 * l - 1));
    let h;
    if (max === r / 255) h = ((g - b) / 255 / d + 6) % 6;
    else if (max === g / 255) h = (b - r) / 255 / d + 2;
    else h = (r - g) / 255 / d + 4;
    return { h: h * 60, s, l };
  }

  function hslToRgb({ h, s, l }) {
    const a = s * Math.min(l, 1 - l);
    const f = (n) => {
      const k = (n + h / 30) % 12;
      return clampByte((l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))) * 255);
    };
    return { r: f(0), g: f(8), b: f(4) };
  }

  const BOOK_COLOR_MIN_CONTRAST = 4.5; // WCAG AA 正文标准
  const BOOK_COLOR_MAX_SHIFT_SATURATION = 0.72;

  // 原书颜色是按微信读书自己的日/夜背景设计的（夜间会变成很浅的粉彩），放到自定义背景上可能看不清。
  // 对比度足够时原样返回；不足时保持色相，只把明度移动到刚好达标的位置。
  function fitColorToBackground(rgb, bgRgb) {
    const bgLum = relativeLuminance(bgRgb);
    const passes = (c) => contrastRatio(relativeLuminance(c), bgLum) >= BOOK_COLOR_MIN_CONTRAST;
    if (passes(rgb)) return { r: rgb.r, g: rgb.g, b: rgb.b };
    const hsl = rgbToHsl(rgb);
    // 粉彩色的 HSL 饱和度虚高，直接压暗会变得刺眼
    const s = Math.min(hsl.s, BOOK_COLOR_MAX_SHIFT_SATURATION);
    // 朝对比度上限更高的方向移动，中等明度的自定义背景也一定有解
    let good = contrastRatio(1, bgLum) > contrastRatio(0, bgLum) ? 1 : 0;
    let bad = hsl.l;
    for (let i = 0; i < 12; i++) {
      const mid = (good + bad) / 2;
      if (passes(hslToRgb({ h: hsl.h, s, l: mid }))) good = mid;
      else bad = mid;
    }
    return hslToRgb({ h: hsl.h, s, l: good });
  }

  function getActiveColors() {
    if (settings.themeId === 'default') return null;
    if (settings.themeId === 'custom') {
      return {
        bg: normalizeHex(settings.customBg, '#F3EAD8'),
        text: normalizeHex(settings.customText, '#2A231B'),
      };
    }
    const found = THEME_PRESETS.find((t) => t.id === settings.themeId);
    if (!found || !found.bg) return null;
    return { bg: found.bg, text: found.text };
  }

  function derivePalette(bgHex, textHex, blendMode) {
    const bg = hexToRgb(bgHex);
    const fg = hexToRgb(textHex);
    const white = { r: 255, g: 255, b: 255 };
    const black = { r: 0, g: 0, b: 0 };

    const lum = relativeLuminance(bg);
    const isDark = lum < 0.36;
    const isFlat = blendMode === 'flat';

    // 页外留白底色：保持同色相，仅做极轻微明度差，避免灰白断层
    const outerRgb = isFlat
      ? bg
      : isDark
        ? mixRgb(bg, black, 0.24)
        : mixRgb(bg, mixRgb(bg, fg, 0.16), 0.25);

    // 功能按钮表面色（右侧悬浮按钮、底栏下一章按钮、顶栏控件）：
    // 完全基于主页面背景色同色系调和，彻底消除原生纯白 #fff / 深黑 #1c1c1d 造成的视觉断层
    const btnRgb = isFlat
      ? mixRgb(bg, fg, isDark ? 0.05 : 0.035)
      : isDark
        ? mixRgb(bg, white, 0.075)
        : mixRgb(mixRgb(bg, white, 0.34), fg, 0.035);

    const btnHoverRgb = mixRgb(btnRgb, fg, isDark ? 0.12 : 0.085);
    const btnActiveRgb = mixRgb(btnRgb, fg, isDark ? 0.18 : 0.13);

    // 抽屉与浮层（目录、笔记、字号面板、书友想法弹窗、插件设置面板）
    const panelRgb = isDark
      ? mixRgb(bg, white, 0.055)
      : mixRgb(bg, white, 0.28);

    // 面板内部卡片（想法条目卡片、字体卡片、代码块背景）
    const cardRgb = isDark
      ? mixRgb(bg, white, 0.095)
      : mixRgb(bg, white, 0.52);

    const subtleFillRgb = mixRgb(bg, fg, isDark ? 0.09 : 0.055);
    const textSecRgb = mixRgb(fg, bg, 0.30);
    const textMutedRgb = mixRgb(fg, bg, 0.48);
    const accentHex = isDark ? '#38A3FF' : '#197CE6';
    const accentRgb = hexToRgb(accentHex);

    return {
      isDark,
      bgRgb: bg,
      fgRgb: fg,
      textSecRgb: {
        r: clampByte(textSecRgb.r),
        g: clampByte(textSecRgb.g),
        b: clampByte(textSecRgb.b),
      },
      accentRgb,
      bgHex: rgbToHex(bg),
      textHex: rgbToHex(fg),
      textHexLower: rgbToHex(fg).toLowerCase(),
      outerBg: rgbToHex(outerRgb),
      topbarBg: isFlat ? rgbToHex(bg) : rgbaStr(bg, 0.96),
      btnBg: rgbToHex(btnRgb),
      btnHover: rgbToHex(btnHoverRgb),
      btnActive: rgbToHex(btnActiveRgb),
      panelBg: rgbToHex(panelRgb),
      cardBg: rgbToHex(cardRgb),
      subtleFill: rgbToHex(subtleFillRgb),
      textSec: rgbToHex(textSecRgb),
      textSecLower: rgbToHex(textSecRgb).toLowerCase(),
      textMuted: rgbToHex(textMutedRgb),
      border: rgbaStr(fg, isDark ? 0.14 : 0.10),
      borderStrong: rgbaStr(fg, isDark ? 0.22 : 0.16),
      shadow: isDark
        ? '0 4px 20px rgba(0, 0, 0, 0.34)'
        : `0 4px 18px ${rgbaStr(fg, 0.07)}`,
      panelShadow: isDark
        ? '0 14px 44px rgba(0, 0, 0, 0.52)'
        : `0 12px 40px ${rgbaStr(fg, 0.13)}`,
      accent: accentHex,
      accentLower: accentHex.toLowerCase(),
      thoughtLineHover: rgbaStr(fg, 0.92),
      scrollbar: rgbaStr(fg, isDark ? 0.24 : 0.20),
      scrollbarHover: rgbaStr(fg, isDark ? 0.42 : 0.36),
    };
  }

  let activePalette = null;
  const canvasColorMap = new Map();

  // 虚线浓度独立于主题：「原生默认」没有自定义调色板，但浓度设置同样要生效
  function getThoughtLineColor() {
    const alpha = settings.thoughtLineOpacity;
    return rgbaStr(activePalette ? activePalette.fgRgb : { r: 120, g: 126, b: 136 }, alpha);
  }

  // ==================== 3. Canvas 2D 正文文本颜色渲染拦截（保留 Alpha + O(1) 缓存热路径） ====================
  function parseCanvasColorRgba(styleStr) {
    if (typeof styleStr !== 'string') return null;
    const s = styleStr.trim().toLowerCase();
    if (s.charCodeAt(0) === 35 /* '#' */) {
      if (s.length === 7 || s.length === 4 || s.length === 5) {
        const clean = s.slice(1);
        const short = clean.length === 3 || clean.length === 4;
        const component = (index) => {
          const value = clean[index];
          return parseInt(short ? value + value : clean.slice(index * 2, index * 2 + 2), 16);
        };
        const rgb = {
          r: component(0),
          g: component(1),
          b: component(2),
        };
        const alpha = clean.length === 4 ? component(3) / 255 : 1;
        if (![rgb.r, rgb.g, rgb.b, alpha].every(Number.isFinite)) return null;
        return { ...rgb, a: alpha };
      }
      if (s.length === 9) {
        const rgb = hexToRgb(s.slice(0, 7));
        const a = parseInt(s.slice(7, 9), 16) / 255;
        return { r: rgb.r, g: rgb.g, b: rgb.b, a: Number.isFinite(a) ? a : 1 };
      }
      return null;
    }
    const m = s.match(/^rgba?\(\s*(\d+)(?:\s*,\s*|\s+)(\d+)(?:\s*,\s*|\s+)(\d+)(?:\s*[,\/]\s*|\s*\/\s*)?([0-9.]+)?\s*\)?$/);
    if (m) {
      const a = m[4] !== undefined ? Math.max(0, Math.min(1, Number(m[4]))) : 1;
      return {
        r: Number(m[1]),
        g: Number(m[2]),
        b: Number(m[3]),
        a: Number.isFinite(a) ? a : 1,
      };
    }
    return null;
  }

  function isReaderHighlightBlue(styleStr, rgb) {
    if (!styleStr) return false;
    if (isNativeAccentBlue(styleStr)) return true;
    if (!rgb) return false;
    return rgb.b - rgb.r > 70 && rgb.b > 160;
  }

  function isMutedSecondaryTextColor(rgb) {
    if (!rgb) return false;
    const maxC = Math.max(rgb.r, rgb.g, rgb.b);
    const minC = Math.min(rgb.r, rgb.g, rgb.b);
    return maxC - minC < 28 && maxC >= 92 && maxC <= 175;
  }

  function isNativeAccentBlue(styleStr) {
    const s = styleStr.toLowerCase();
    return s === '#1b88ee' || s === '#0097ff';
  }

  // 彩色文字判定：普通色看通道差；夜间模式下的浅色标题通道差很小（如 #F9DBE5），再辅以饱和度识别。
  // 正文与注释的灰阶（含 #212832 这类略带色相的深灰）不会命中。
  function isChromaticBookColor(rgb) {
    if (!rgb) return false;
    const chroma = Math.max(rgb.r, rgb.g, rgb.b) - Math.min(rgb.r, rgb.g, rgb.b);
    return chroma >= 28 || (chroma >= 14 && rgbToHsl(rgb).s >= 0.5);
  }

  // O(1) 颜色映射：保留原书 rgba 半透明排版层次，同一原色只解析一次
  function mapCanvasFillStyle(curStyle) {
    if (
      curStyle === activePalette.textHexLower ||
      curStyle === activePalette.accentLower ||
      curStyle === activePalette.textSecLower
    ) {
      return curStyle;
    }
    const cached = canvasColorMap.get(curStyle);
    if (cached !== undefined) return cached;

    const rgba = parseCanvasColorRgba(curStyle);
    const hasAlpha = Boolean(rgba && rgba.a < 0.995);
    let mapped;
    if (settings.keepBookColors && !isNativeAccentBlue(curStyle) && isChromaticBookColor(rgba)) {
      const fitted = fitColorToBackground(rgba, activePalette.bgRgb);
      mapped = hasAlpha ? rgbaStr(fitted, rgba.a) : rgbToHex(fitted).toLowerCase();
    } else if (isReaderHighlightBlue(curStyle, rgba)) {
      mapped = hasAlpha ? rgbaStr(activePalette.accentRgb, rgba.a) : activePalette.accentLower;
    } else if (isMutedSecondaryTextColor(rgba)) {
      mapped = hasAlpha ? rgbaStr(activePalette.textSecRgb, rgba.a) : activePalette.textSecLower;
    } else {
      mapped = hasAlpha ? rgbaStr(activePalette.fgRgb, rgba.a) : activePalette.textHexLower;
    }
    if (canvasColorMap.size > 96) canvasColorMap.clear();
    canvasColorMap.set(curStyle, mapped);
    return mapped;
  }

  function isReaderBookCanvas(canvas) {
    if (!canvas) return false;
    // 每个字都会走到这里，先查缓存再碰 DOM。
    // 只缓存正命中：阅读器会复用 Canvas，负缓存可能让它移入阅读器后永久漏拦截。
    if (canvas.__wrpIsBookCanvas === true) return true;
    // OffscreenCanvas 没有 closest；尚未挂到文档的正文 Canvas 仍可通过祖先识别，不要求 isConnected
    if (typeof canvas.closest !== 'function') return false;
    const matched = Boolean(
      canvas.closest('.wr_canvasContainer, .renderTargetContainer, .readerChapterContent')
    );
    if (matched) canvas.__wrpIsBookCanvas = true;
    return matched;
  }

  function installCanvasTextHook() {
    const proto = window.CanvasRenderingContext2D && window.CanvasRenderingContext2D.prototype;
    if (!proto || proto.__wrpHooked) return;
    proto.__wrpHooked = true;

    const nativeFillText = proto.fillText;
    const nativeStrokeText = proto.strokeText;

    proto.fillText = function () {
      let previousStyle = null;
      let changed = false;
      if (isOnReaderRoute && activePalette && this && isReaderBookCanvas(this.canvas)) {
        const curStyle = this.fillStyle;
        if (typeof curStyle === 'string') {
          const mapped = mapCanvasFillStyle(curStyle);
          if (mapped !== curStyle) {
            previousStyle = curStyle;
            this.fillStyle = mapped;
            changed = true;
          }
        }
      }
      try {
        return nativeFillText.apply(this, arguments);
      } finally {
        if (changed) this.fillStyle = previousStyle;
      }
    };

    if (typeof nativeStrokeText === 'function') {
      proto.strokeText = function () {
        let previousStyle = null;
        let changed = false;
        if (isOnReaderRoute && activePalette && this && isReaderBookCanvas(this.canvas)) {
          const curStyle = this.strokeStyle;
          if (typeof curStyle === 'string') {
            const mapped = mapCanvasFillStyle(curStyle);
            if (mapped !== curStyle) {
              previousStyle = curStyle;
              this.strokeStyle = mapped;
              changed = true;
            }
          }
        }
        try {
          return nativeStrokeText.apply(this, arguments);
        } finally {
          if (changed) this.strokeStyle = previousStyle;
        }
      };
    }
  }

  installCanvasTextHook();

  // ==================== 4. 样式注入（配色融合 + 滚动宽度 + 想法划线 + 设置面板） ====================
  let styleEl = null;

  function buildStylesheet() {
    return `
      /* ========== A. 自定义主题色彩与功能按钮无断层融合 ========== */
      html[data-wrp-theme-active="1"],
      html[data-wrp-theme-active="1"] body,
      html[data-wrp-theme-active="1"] body.wr_whiteTheme {
        background-color: var(--wrp-outer-bg) !important;
        color: var(--wrp-text) !important;
      }

      /* 阅读主容器（滚动模式 + 双栏模式） */
      html[data-wrp-theme-active="1"] .readerContent,
      html[data-wrp-theme-active="1"] .wr_horizontalReader .readerChapterContent_container {
        background-color: var(--wrp-outer-bg) !important;
      }

      html[data-wrp-theme-active="1"] .readerContent .app_content,
      html[data-wrp-theme-active="1"] .wr_whiteTheme .readerContent .app_content,
      html[data-wrp-theme-active="1"] .wr_horizontalReader .wr_horizontalReader_app_content,
      html[data-wrp-theme-active="1"] .wr_whiteTheme .wr_horizontalReader .wr_horizontalReader_app_content,
      html[data-wrp-theme-active="1"] .wr_horizontalReader .readerChapterContent,
      html[data-wrp-theme-active="1"] .wr_whiteTheme .wr_horizontalReader .readerChapterContent {
        background-color: var(--wrp-bg) !important;
        color: var(--wrp-text) !important;
      }

      /* 章节 DOM 文本、标题、代码块、试读渐变遮罩 */
      html[data-wrp-theme-active="1"] .readerChapterContent,
      html[data-wrp-theme-active="1"] .wr_whiteTheme .readerChapterContent,
      html[data-wrp-theme-active="1"] .readerContentHeader,
      html[data-wrp-theme-active="1"] .readerHeader,
      html[data-wrp-theme-active="1"] .chapterContentError {
        color: var(--wrp-text) !important;
      }

      html[data-wrp-theme-active="1"] .renderTargetContainer .renderTargetContent pre,
      html[data-wrp-theme-active="1"] .wr_whiteTheme .renderTargetContainer .renderTargetContent pre {
        background-color: var(--wrp-card-bg) !important;
        color: var(--wrp-text) !important;
        border: 1px solid var(--wrp-border) !important;
      }

      html[data-wrp-theme-active="1"] .readerChapterContent .renderTargetContainer_needPay:after,
      html[data-wrp-theme-active="1"] .wr_horizontalReader .readerFooter_needPay:before {
        background: linear-gradient(180deg, transparent, var(--wrp-bg) 42%, var(--wrp-bg)) !important;
      }

      /* 顶部导航栏：同色系高不透明度融合，无 backdrop-filter 逐帧模糊采样开销，滚动丝滑不掉帧 */
      html[data-wrp-theme-active="1"] .readerTopBar,
      html[data-wrp-theme-active="1"] .wr_whiteTheme .readerTopBar,
      html[data-wrp-theme-active="1"] .wr_horizontalReader .wr_horizontalReader_app_content .readerTopBar,
      html[data-wrp-theme-active="1"] .wr_whiteTheme .wr_horizontalReader .wr_horizontalReader_app_content .readerTopBar {
        background-color: var(--wrp-topbar-bg) !important;
        border-bottom-color: var(--wrp-border) !important;
      }

      html[data-wrp-theme-active="1"] .readerTopBar_title .readerTopBar_title_chapter {
        color: var(--wrp-text) !important;
      }
      html[data-wrp-theme-active="1"] .readerTopBar_title .readerTopBar_title_link,
      html[data-wrp-theme-active="1"] .readerTopBar_switcher,
      html[data-wrp-theme-active="1"] .readerTopBar .readerTopBar_right .readerTopBar_link,
      html[data-wrp-theme-active="1"] .readerTopBar .readerTopBar_addToShelf_wrapper,
      html[data-wrp-theme-active="1"] .readerTopBar .readerTopBar_addToShelf_wrapper svg,
      html[data-wrp-theme-active="1"] .readerTopBar .readerTopBar_addToShelf_wrapper path,
      html[data-wrp-theme-active="1"] .readerTopBar .readerTopBar_addToShelf_wrapper span {
        color: var(--wrp-text-sec) !important;
        fill: var(--wrp-text-sec) !important;
      }
      html[data-wrp-theme-active="1"] .readerTopBar_title .readerTopBar_title_link:hover,
      html[data-wrp-theme-active="1"] .readerTopBar_switcher:hover,
      html[data-wrp-theme-active="1"] .readerTopBar .readerTopBar_right .readerTopBar_link:hover,
      html[data-wrp-theme-active="1"] .readerTopBar .readerTopBar_addToShelf_wrapper:hover,
      html[data-wrp-theme-active="1"] .readerTopBar .readerTopBar_addToShelf_wrapper:hover svg,
      html[data-wrp-theme-active="1"] .readerTopBar .readerTopBar_addToShelf_wrapper:hover path,
      html[data-wrp-theme-active="1"] .readerTopBar .readerTopBar_addToShelf_wrapper:hover span {
        color: var(--wrp-text) !important;
        fill: var(--wrp-text) !important;
      }
      html[data-wrp-theme-active="1"] .readerTopBar .readerTopBar_right .readerTopBar_link_sep {
        background-color: var(--wrp-border-strong) !important;
      }

      /* 右侧悬浮功能按钮组（目录/笔记/AI/字号/翻译/日夜切换等）：与主页同色系微层次融合 */
      html[data-wrp-theme-active="1"] .readerControls_item:not(.active),
      html[data-wrp-theme-active="1"] .wr_whiteTheme .readerControls_item:not(.active),
      html[data-wrp-theme-active="1"] .readerControls_fontSize,
      html[data-wrp-theme-active="1"] .wr_whiteTheme .readerControls_fontSize {
        background-color: var(--wrp-btn-bg) !important;
        border: 1px solid var(--wrp-border) !important;
        box-shadow: var(--wrp-shadow) !important;
        color: var(--wrp-text) !important;
        box-sizing: border-box !important;
      }

      html[data-wrp-theme-active="1"] .readerControls_item:not(.active):hover,
      html[data-wrp-theme-active="1"] .wr_whiteTheme .readerControls_item:not(.active):hover,
      html[data-wrp-theme-active="1"] .readerControls_fontSize:hover,
      html[data-wrp-theme-active="1"] .wr_whiteTheme .readerControls_fontSize:hover {
        background-color: var(--wrp-btn-hover) !important;
        border-color: var(--wrp-border-strong) !important;
      }

      html[data-wrp-theme-active="1"] .readerControls_item:not(.active):active,
      html[data-wrp-theme-active="1"] .wr_whiteTheme .readerControls_item:not(.active):active {
        background-color: var(--wrp-btn-active) !important;
      }

      /* 当自定义背景明暗与微信读书当前图标套系相反时，自动翻转单色 PNG 图标明暗，避免图标隐形或突兀 */
      html[data-wrp-theme-active="1"][data-wrp-invert-icons="1"] .readerControls_item:not(.active):not(.wrp-control-btn) .icon,
      html[data-wrp-theme-active="1"][data-wrp-invert-icons="1"] .readerControls_fontSize .icon,
      html[data-wrp-theme-active="1"][data-wrp-invert-icons="1"] .readerControls_fontSize .iconLeft,
      html[data-wrp-theme-active="1"][data-wrp-invert-icons="1"] .readerControls_fontSize .iconRight,
      html[data-wrp-theme-active="1"][data-wrp-invert-icons="1"] .readerChapterContent .reader_footer_note {
        filter: invert(0.86) hue-rotate(180deg) !important;
      }

      /* 底部「下一章」等大功能按钮及结尾卡片 */
      html[data-wrp-theme-active="1"] .readerFooter,
      html[data-wrp-theme-active="1"] .readerFooter_desc {
        color: var(--wrp-text-sec) !important;
      }
      html[data-wrp-theme-active="1"] .readerFooter_last_page {
        background-color: var(--wrp-subtle-fill) !important;
      }
      html[data-wrp-theme-active="1"] .readerFooter_button:not(.blue),
      html[data-wrp-theme-active="1"] .wr_whiteTheme .readerFooter_button:not(.blue),
      html[data-wrp-theme-active="1"] .wr_horizontalReader .readerFooter_button:not(.blue),
      html[data-wrp-theme-active="1"] .wr_whiteTheme .wr_horizontalReader .readerFooter_button:not(.blue) {
        background-color: var(--wrp-btn-bg) !important;
        color: var(--wrp-accent) !important;
        border: 1px solid var(--wrp-border) !important;
        box-shadow: var(--wrp-shadow) !important;
      }
      html[data-wrp-theme-active="1"] .readerFooter_button:not(.blue):hover,
      html[data-wrp-theme-active="1"] .wr_whiteTheme .readerFooter_button:not(.blue):hover {
        background-color: var(--wrp-btn-hover) !important;
      }
      html[data-wrp-theme-active="1"] .readerFooter_ending .readerFooter_ending_recommend,
      html[data-wrp-theme-active="1"] .readerContent .readerMemberCardTipsNew,
      html[data-wrp-theme-active="1"] .readerLoginGuide {
        background-color: var(--wrp-card-bg) !important;
        border: 1px solid var(--wrp-border) !important;
      }
      html[data-wrp-theme-active="1"] .readerFooter_ending_title {
        color: var(--wrp-text) !important;
      }
      html[data-wrp-theme-active="1"] .readerFooter_ending_time {
        color: var(--wrp-text-muted) !important;
      }

      /* 目录抽屉、笔记抽屉、字号字体面板、书友想法浮层同步同色系融合 */
      html[data-wrp-theme-active="1"] .readerCatalog,
      html[data-wrp-theme-active="1"] .wr_whiteTheme .readerCatalog,
      html[data-wrp-theme-active="1"] .readerNotePanel,
      html[data-wrp-theme-active="1"] .wr_whiteTheme .readerNotePanel,
      html[data-wrp-theme-active="1"] .reader-font-control-panel-wrapper .font-panel-content,
      html[data-wrp-theme-active="1"] .reader-font-control-panel-wrapper .font-panel-content_sticky,
      html[data-wrp-theme-active="1"] .reader_float_panel_container[data-v-1358ac80],
      html[data-wrp-theme-active="1"] .reviews_panel .reader_float_panel_container,
      html[data-wrp-theme-active="1"] .readerBottomSettingPanel,
      html[data-wrp-theme-active="1"] .readerBottomBar_content {
        background-color: var(--wrp-panel-bg) !important;
        color: var(--wrp-text) !important;
        box-shadow: var(--wrp-panel-shadow) !important;
      }

      html[data-wrp-theme-active="1"] .reader-font-control-panel-wrapper .font-panel-content-arrow {
        border-left-color: var(--wrp-panel-bg) !important;
      }

      html[data-wrp-theme-active="1"] .reader-font-control-panel-wrapper .font-panel-content-fonts .font-panel-content-fonts-item:not(.selected),
      html[data-wrp-theme-active="1"] .reader-font-control-panel-wrapper .font-panel-content-fonts-tab-selected,
      html[data-wrp-theme-active="1"] .reader_float_reviews_panel_item .reader_float_reviews_panel_item_top_container,
      html[data-wrp-theme-active="1"] .reader_float_reviews_panel_item .reader_float_reviews_panel_item_bottom_container {
        background-color: var(--wrp-card-bg) !important;
        color: var(--wrp-text) !important;
      }

      html[data-wrp-theme-active="1"] .readerCatalog_bookInfo_title,
      html[data-wrp-theme-active="1"] .readerCatalog_list_item:not(.readerCatalog_list_item_selected):not(.readerCatalog_list_item_disabled),
      html[data-wrp-theme-active="1"] .sectionListItem_title,
      html[data-wrp-theme-active="1"] .reader-font-control-panel-wrapper .font-panel-content-title,
      html[data-wrp-theme-active="1"] .reader-font-control-panel-wrapper .font-panel-content-fonts-tab-item.selected,
      html[data-wrp-theme-active="1"] .reader_float_panel_header_title,
      html[data-wrp-theme-active="1"] .reader_float_reviews_panel_item .reader_float_reviews_panel_item_content,
      html[data-wrp-theme-active="1"] .reader_float_panel_reviewDetail .reader_float_panel_reviewDetail_operator_textarea {
        color: var(--wrp-text) !important;
      }

      html[data-wrp-theme-active="1"] .readerCatalog_bookInfo_author,
      html[data-wrp-theme-active="1"] .readerCatalog_searchBar_cancel,
      html[data-wrp-theme-active="1"] .reader-font-control-panel-wrapper .font-panel-content-fonts-tab-item,
      html[data-wrp-theme-active="1"] .reader_float_reviews_panel_item .reader_float_reviews_panel_item_header_name,
      html[data-wrp-theme-active="1"] .reader_float_panel_reviewDetail .ck.ck-content {
        color: var(--wrp-text-sec) !important;
      }

      html[data-wrp-theme-active="1"] .readerCatalog_bookInfo_updateTime,
      html[data-wrp-theme-active="1"] .readerCatalog_list_item .readerCatalog_list_item_meta,
      html[data-wrp-theme-active="1"] .reader_float_reviews_panel_item .reader_float_reviews_panel_item_bottom_item {
        color: var(--wrp-text-muted) !important;
      }

      html[data-wrp-theme-active="1"] .readerCatalog_list_item .readerCatalog_list_item_inner:after,
      html[data-wrp-theme-active="1"] .readerCatalog_actions .readerCatalog_actions_inner:after,
      html[data-wrp-theme-active="1"] .sectionListItem_divider {
        border-color: var(--wrp-border) !important;
      }

      html[data-wrp-theme-active="1"] .readerCatalog_searchBar_inner,
      html[data-wrp-theme-active="1"] .readerCatalog_searchBar_left,
      html[data-wrp-theme-active="1"] .reader_float_panel_reviewDetail .reader_float_panel_reviewDetail_operator_textarea_container {
        background-color: var(--wrp-subtle-fill) !important;
      }

      /* 低干扰同色系滚动条 */
      html[data-wrp-theme-active="1"] ::-webkit-scrollbar {
        width: 8px;
        height: 8px;
      }
      html[data-wrp-theme-active="1"] ::-webkit-scrollbar-track {
        background: transparent;
      }
      html[data-wrp-theme-active="1"] ::-webkit-scrollbar-thumb {
        background: var(--wrp-scrollbar);
        border-radius: 99px;
      }
      html[data-wrp-theme-active="1"] ::-webkit-scrollbar-thumb:hover {
        background: var(--wrp-scrollbar-hover);
      }

      /* ========== B. 滚动模式自定义阅读宽度（不影响双栏翻页模式） ========== */
      @media (min-width: 768px) {
        html[data-wrp-mode="scroll"] {
          --wrp-effective-width: min(var(--wrp-scroll-width, 1000px), calc(100vw - 104px));
          overflow-y: scroll;
        }

        html[data-wrp-mode="scroll"] .readerContent .app_content,
        html[data-wrp-mode="scroll"] .readerTopBar,
        html[data-wrp-mode="scroll"] .navBar_inner,
        html[data-wrp-mode="scroll"] .readerContent .readerMemberCardTips,
        html[data-wrp-mode="scroll"] .readerContent .readerMemberCardTipsNew,
        html[data-wrp-mode="scroll"] .readerReviewDetailPanel {
          max-width: var(--wrp-effective-width) !important;
          width: var(--wrp-effective-width) !important;
        }

        /* 右侧悬浮控制栏及目录/笔记抽屉跟随阅读宽度自适应定位，永不遮挡正文或溢出屏幕 */
        html[data-wrp-mode="scroll"] .readerControls {
          left: auto !important;
          margin-left: 0 !important;
          right: max(14px, calc((100vw - var(--wrp-effective-width)) / 2 - 68px)) !important;
        }

        html[data-wrp-mode="scroll"] .readerCatalog,
        html[data-wrp-mode="scroll"] .readerNotePanel {
          left: auto !important;
          margin-left: 0 !important;
          right: max(70px, calc((100vw - var(--wrp-effective-width)) / 2)) !important;
        }
      }

      /* ========== C. 滚动模式「书友想法」虚线标注与交互层 ========== */
      .wrp-public-underlines-layer {
        position: absolute;
        inset: 0;
        pointer-events: none;
        z-index: 3;
        contain: layout style;
      }

      .wrp-public-thought-item {
        position: absolute;
        pointer-events: auto;
        cursor: pointer;
        box-sizing: border-box;
        border-bottom: 1.5px dashed var(--wrp-thought-line, rgba(120, 126, 136, 0.58));
        transition: border-color 0.16s ease, background-color 0.16s ease;
      }

      .wrp-public-thought-item:hover,
      .wrp-public-thought-item.wrp-thought-group-hover {
        border-bottom-color: var(--wrp-thought-line-hover, #1b88ee) !important;
        background-color: rgba(27, 136, 238, 0.06);
        border-radius: 2px;
      }

      /* ========== D. 插件原生融合入口按钮与设置面板 ========== */
      .wrp-control-btn {
        position: relative;
        cursor: pointer;
        user-select: none;
      }

      .wrp-control-btn svg {
        width: 21px;
        height: 21px;
        stroke: var(--wrp-text-sec, #6b7280);
        transition: transform 0.2s ease, stroke 0.2s ease;
      }

      body:not(.wr_whiteTheme) .wrp-control-btn svg {
        stroke: var(--wrp-text-sec, #b2b4b8);
      }

      .wrp-control-btn:hover svg,
      .wrp-control-btn.wrp-open svg {
        stroke: var(--wrp-accent, #1b88ee);
        transform: rotate(18deg);
      }

      .wrp-thought-badge {
        position: absolute;
        top: -2px;
        right: -2px;
        min-width: 16px;
        height: 16px;
        padding: 0 4px;
        border-radius: 99px;
        background: var(--wrp-accent, #1b88ee);
        color: #ffffff;
        font-size: 10px;
        font-weight: 600;
        line-height: 16px;
        text-align: center;
        box-sizing: border-box;
        pointer-events: none;
        box-shadow: 0 2px 6px rgba(0, 0, 0, 0.18);
      }

      .wrp-settings-backdrop {
        position: fixed;
        inset: 0;
        z-index: 999990;
        background: transparent;
        display: none;
      }

      .wrp-settings-backdrop.wrp-visible {
        display: block;
      }

      .wrp-settings-panel {
        position: fixed;
        right: 80px;
        bottom: 48px;
        width: 356px;
        max-width: calc(100vw - 28px);
        max-height: calc(100vh - 88px);
        overflow-y: auto;
        overscroll-behavior: contain;
        z-index: 999991;
        box-sizing: border-box;
        padding: 18px 18px 16px;
        border-radius: 16px;
        background: var(--wrp-panel-bg, #f7f8fa);
        color: var(--wrp-text, #1f252e);
        border: 1px solid var(--wrp-border, rgba(0, 0, 0, 0.09));
        box-shadow: var(--wrp-panel-shadow, 0 14px 44px rgba(0, 0, 0, 0.16));
        font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif;
        font-size: 13px;
        line-height: 1.45;
        display: none;
        user-select: none;
      }

      body:not(.wr_whiteTheme) .wrp-settings-panel {
        background: var(--wrp-panel-bg, #262628);
        color: var(--wrp-text, #eef0f4);
        border-color: var(--wrp-border, rgba(255, 255, 255, 0.1));
      }

      .wrp-settings-panel.wrp-visible {
        display: block;
        animation: wrpFadeUp 0.16s ease-out;
      }

      @keyframes wrpFadeUp {
        from { opacity: 0; transform: translateY(8px) scale(0.98); }
        to { opacity: 1; transform: translateY(0) scale(1); }
      }

      .wrp-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        margin-bottom: 14px;
        padding-bottom: 10px;
        border-bottom: 1px solid var(--wrp-border, rgba(128, 128, 128, 0.15));
      }

      .wrp-title {
        font-size: 15px;
        font-weight: 600;
        display: flex;
        align-items: center;
        gap: 7px;
      }

      .wrp-close-btn {
        width: 26px;
        height: 26px;
        border-radius: 50%;
        border: none;
        background: transparent;
        color: var(--wrp-text-sec, #717882);
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
        font-size: 17px;
        line-height: 1;
      }
      .wrp-close-btn:hover {
        background: var(--wrp-subtle-fill, rgba(128, 128, 128, 0.12));
        color: var(--wrp-text, inherit);
      }

      .wrp-section {
        margin-bottom: 15px;
      }
      .wrp-section:last-child {
        margin-bottom: 2px;
      }

      .wrp-section-label {
        font-size: 12px;
        font-weight: 600;
        color: var(--wrp-text-sec, #6b7280);
        margin-bottom: 8px;
        display: flex;
        align-items: center;
        justify-content: space-between;
      }

      .wrp-theme-grid {
        display: grid;
        grid-template-columns: repeat(4, 1fr);
        gap: 7px;
      }

      .wrp-theme-chip {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 5px;
        padding: 7px 4px;
        border-radius: 10px;
        border: 1.5px solid var(--wrp-border, rgba(128, 128, 128, 0.16));
        background: var(--wrp-card-bg, rgba(255, 255, 255, 0.65));
        cursor: pointer;
        transition: all 0.15s ease;
        color: inherit;
      }

      body:not(.wr_whiteTheme) .wrp-theme-chip {
        background: var(--wrp-card-bg, rgba(255, 255, 255, 0.06));
      }

      .wrp-theme-chip:hover {
        border-color: var(--wrp-accent, #1b88ee);
      }

      .wrp-theme-chip.wrp-active {
        border-color: var(--wrp-accent, #1b88ee);
        box-shadow: 0 0 0 2px rgba(27, 136, 238, 0.18);
      }

      .wrp-swatch {
        width: 26px;
        height: 26px;
        border-radius: 50%;
        border: 1px solid rgba(128, 128, 128, 0.25);
        display: flex;
        align-items: center;
        justify-content: center;
        font-size: 11px;
        font-weight: 700;
      }

      .wrp-chip-name {
        font-size: 11px;
        white-space: nowrap;
      }

      .wrp-custom-colors {
        margin-top: 9px;
        padding: 9px 10px;
        border-radius: 10px;
        background: var(--wrp-card-bg, rgba(128, 128, 128, 0.06));
        border: 1px solid var(--wrp-border, rgba(128, 128, 128, 0.12));
        display: flex;
        flex-direction: column;
        gap: 8px;
      }

      .wrp-color-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
      }

      .wrp-color-pair {
        display: flex;
        align-items: center;
        gap: 5px;
      }

      .wrp-color-picker {
        width: 26px;
        height: 26px;
        padding: 0;
        border: 1px solid var(--wrp-border-strong, rgba(128, 128, 128, 0.25));
        border-radius: 6px;
        background: none;
        cursor: pointer;
      }

      .wrp-hex-input {
        width: 68px;
        height: 26px;
        padding: 0 6px;
        border-radius: 6px;
        border: 1px solid var(--wrp-border-strong, rgba(128, 128, 128, 0.22));
        background: var(--wrp-subtle-fill, rgba(128, 128, 128, 0.08));
        color: inherit;
        font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
        font-size: 11.5px;
        box-sizing: border-box;
      }

      .wrp-seg-row {
        display: flex;
        gap: 6px;
      }

      .wrp-seg-btn {
        flex: 1;
        padding: 5px 8px;
        border-radius: 8px;
        border: 1px solid var(--wrp-border, rgba(128, 128, 128, 0.16));
        background: var(--wrp-card-bg, rgba(128, 128, 128, 0.06));
        color: inherit;
        font-size: 11.5px;
        cursor: pointer;
        text-align: center;
        transition: all 0.15s ease;
      }

      .wrp-seg-btn.wrp-active {
        border-color: var(--wrp-accent, #1b88ee);
        color: var(--wrp-accent, #1b88ee);
        font-weight: 600;
        background: rgba(27, 136, 238, 0.08);
      }

      .wrp-width-grid {
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        gap: 6px;
        margin-bottom: 8px;
      }

      .wrp-width-btn {
        padding: 6px 4px;
        border-radius: 8px;
        border: 1px solid var(--wrp-border, rgba(128, 128, 128, 0.16));
        background: var(--wrp-card-bg, rgba(128, 128, 128, 0.06));
        color: inherit;
        cursor: pointer;
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 1px;
        transition: all 0.15s ease;
      }

      .wrp-width-btn:hover {
        border-color: var(--wrp-accent, #1b88ee);
      }

      .wrp-width-btn.wrp-active {
        border-color: var(--wrp-accent, #1b88ee);
        color: var(--wrp-accent, #1b88ee);
        background: rgba(27, 136, 238, 0.08);
        font-weight: 600;
      }

      .wrp-width-sub {
        font-size: 10px;
        opacity: 0.68;
      }

      .wrp-custom-width-row {
        display: flex;
        align-items: center;
        gap: 6px;
      }

      .wrp-num-input {
        width: 72px;
        height: 28px;
        padding: 0 8px;
        border-radius: 7px;
        border: 1px solid var(--wrp-border-strong, rgba(128, 128, 128, 0.22));
        background: var(--wrp-subtle-fill, rgba(128, 128, 128, 0.08));
        color: inherit;
        font-size: 12px;
        box-sizing: border-box;
      }

      .wrp-unit-select {
        height: 28px;
        padding: 0 6px;
        border-radius: 7px;
        border: 1px solid var(--wrp-border-strong, rgba(128, 128, 128, 0.22));
        background: var(--wrp-subtle-fill, rgba(128, 128, 128, 0.08));
        color: inherit;
        font-size: 12px;
      }

      .wrp-apply-btn {
        height: 28px;
        padding: 0 11px;
        border-radius: 7px;
        border: none;
        background: var(--wrp-accent, #1b88ee);
        color: #ffffff;
        font-size: 12px;
        font-weight: 500;
        cursor: pointer;
      }
      .wrp-apply-btn:hover {
        opacity: 0.9;
      }

      .wrp-width-slider {
        flex: 1;
        accent-color: var(--wrp-accent, #1b88ee);
        cursor: pointer;
      }

      .wrp-switch-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 8px 10px;
        border-radius: 10px;
        background: var(--wrp-card-bg, rgba(128, 128, 128, 0.06));
        border: 1px solid var(--wrp-border, rgba(128, 128, 128, 0.12));
      }

      .wrp-toggle {
        position: relative;
        width: 38px;
        height: 21px;
        flex-shrink: 0;
      }
      .wrp-toggle input {
        opacity: 0;
        width: 0;
        height: 0;
      }
      .wrp-toggle-track {
        position: absolute;
        inset: 0;
        border-radius: 99px;
        background: rgba(128, 128, 128, 0.35);
        cursor: pointer;
        transition: background 0.2s ease;
      }
      .wrp-toggle-track:before {
        content: "";
        position: absolute;
        left: 2px;
        top: 2px;
        width: 17px;
        height: 17px;
        border-radius: 50%;
        background: #ffffff;
        transition: transform 0.2s ease;
        box-shadow: 0 1px 3px rgba(0, 0, 0, 0.25);
      }
      .wrp-toggle input:checked + .wrp-toggle-track {
        background: var(--wrp-accent, #1b88ee);
      }
      .wrp-toggle input:checked + .wrp-toggle-track:before {
        transform: translateX(17px);
      }

      .wrp-hint {
        font-size: 11px;
        color: var(--wrp-text-muted, #858c96);
        margin-top: 6px;
      }

      .wrp-status-pill {
        font-size: 11px;
        font-weight: 500;
        padding: 1px 7px;
        border-radius: 99px;
        background: rgba(27, 136, 238, 0.12);
        color: var(--wrp-accent, #1b88ee);
      }

      .wrp-control-btn:focus-visible,
      .wrp-settings-panel button:focus-visible,
      .wrp-settings-panel input:focus-visible,
      .wrp-settings-panel select:focus-visible,
      .wrp-toggle input:focus-visible + .wrp-toggle-track,
      .wrp-fallback-drawer button:focus-visible {
        outline: 2px solid var(--wrp-accent, #1b88ee);
        outline-offset: 2px;
      }

      .wrp-disabled-box {
        opacity: 0.52;
        pointer-events: none;
      }

      /* 兜底书友想法浮层（当脚本被晚于页面加载手动注入时自动启用） */
      .wrp-fallback-drawer {
        position: fixed;
        top: 80px;
        right: 82px;
        width: 400px;
        max-width: calc(100vw - 28px);
        max-height: calc(100vh - 128px);
        display: flex;
        flex-direction: column;
        z-index: 999995;
        border-radius: 16px;
        background: var(--wrp-panel-bg, #f4f5f7);
        color: var(--wrp-text, #1f252e);
        border: 1px solid var(--wrp-border, rgba(0, 0, 0, 0.1));
        box-shadow: var(--wrp-panel-shadow, 0 14px 44px rgba(0, 0, 0, 0.2));
        overflow: hidden;
        animation: wrpFadeUp 0.16s ease-out;
      }
      body:not(.wr_whiteTheme) .wrp-fallback-drawer {
        background: var(--wrp-panel-bg, #262628);
        color: var(--wrp-text, #eef0f4);
      }
      .wrp-fb-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 13px 16px;
        border-bottom: 1px solid var(--wrp-border, rgba(128, 128, 128, 0.14));
        font-weight: 600;
        font-size: 14.5px;
      }
      .wrp-fb-list {
        flex: 1;
        overflow-y: auto;
        overscroll-behavior: contain;
        padding: 12px 14px 16px;
        display: flex;
        flex-direction: column;
        gap: 10px;
      }
      .wrp-fb-card {
        padding: 12px 14px;
        border-radius: 11px;
        background: var(--wrp-card-bg, #ffffff);
        border: 1px solid var(--wrp-border, rgba(128, 128, 128, 0.1));
      }
      body:not(.wr_whiteTheme) .wrp-fb-card {
        background: var(--wrp-card-bg, rgba(255, 255, 255, 0.08));
      }
      .wrp-fb-meta {
        display: flex;
        align-items: center;
        justify-content: space-between;
        font-size: 12px;
        color: var(--wrp-text-sec, #717882);
        margin-bottom: 7px;
      }
      .wrp-fb-content {
        font-size: 14.5px;
        line-height: 1.62;
        white-space: pre-wrap;
        word-break: break-word;
        user-select: text;
      }

      @media (prefers-reduced-motion: reduce) {
        .wrp-settings-panel.wrp-visible,
        .wrp-fallback-drawer {
          animation: none !important;
        }
        .wrp-public-thought-item,
        .wrp-control-btn svg,
        .wrp-theme-chip,
        .wrp-seg-btn,
        .wrp-width-btn,
        .wrp-toggle-track,
        .wrp-toggle-track:before {
          transition: none !important;
        }
      }
    `;
  }

  function ensureStyleElement() {
    if (styleEl && styleEl.isConnected) return styleEl;
    styleEl = document.getElementById(`${SCRIPT_ID}-style`);
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = `${SCRIPT_ID}-style`;
      styleEl.textContent = buildStylesheet();
      (document.head || document.documentElement).appendChild(styleEl);
    }
    return styleEl;
  }

  function getTargetScrollWidthCss() {
    if (settings.widthMode && settings.widthMode !== 'custom') {
      return settings.widthMode;
    }
    const unit = settings.customWidthUnit === '%' ? '%' : 'px';
    return `${clampCustomWidth(settings.customWidthVal, unit)}${unit}`;
  }

  const horizontalReaderLive = document.getElementsByClassName('wr_horizontalReader');

  const THEME_CSS_VARS = [
    '--wrp-bg', '--wrp-outer-bg', '--wrp-topbar-bg', '--wrp-btn-bg',
    '--wrp-btn-hover', '--wrp-btn-active', '--wrp-panel-bg', '--wrp-card-bg',
    '--wrp-subtle-fill', '--wrp-text', '--wrp-text-sec', '--wrp-text-muted',
    '--wrp-border', '--wrp-border-strong', '--wrp-shadow', '--wrp-panel-shadow',
    '--wrp-accent', '--wrp-thought-line-hover',
    '--wrp-scrollbar', '--wrp-scrollbar-hover',
  ];
  const appliedCssVars = new Map();

  function setRootCssVar(prop, val) {
    if (appliedCssVars.get(prop) === val) return;
    appliedCssVars.set(prop, val);
    document.documentElement.style.setProperty(prop, val);
  }

  function removeRootCssVar(prop) {
    if (!appliedCssVars.has(prop)) return;
    appliedCssVars.delete(prop);
    document.documentElement.style.removeProperty(prop);
  }

  function syncIconPolarity() {
    const root = document.documentElement;
    if (!isOnReaderRoute || !activePalette || !document.body) {
      if (root.hasAttribute('data-wrp-invert-icons')) {
        root.removeAttribute('data-wrp-invert-icons');
      }
      return;
    }
    const nativeIsWhite = document.body.classList.contains('wr_whiteTheme');
    const customIsWhite = !activePalette.isDark;
    const shouldInvert = nativeIsWhite !== customIsWhite;
    if (shouldInvert) {
      if (root.getAttribute('data-wrp-invert-icons') !== '1') {
        root.setAttribute('data-wrp-invert-icons', '1');
      }
    } else if (root.hasAttribute('data-wrp-invert-icons')) {
      root.removeAttribute('data-wrp-invert-icons');
    }
  }

  function syncReadingModeAttr() {
    const root = document.documentElement;
    if (!isOnReaderRoute) {
      if (root.hasAttribute('data-wrp-mode')) {
        root.removeAttribute('data-wrp-mode');
      }
      return;
    }
    const nextMode = horizontalReaderLive.length > 0 ? 'horizontal' : 'scroll';
    if (root.getAttribute('data-wrp-mode') !== nextMode) {
      root.setAttribute('data-wrp-mode', nextMode);
    }
  }

  function clearReaderRootAttrsAndVars() {
    const root = document.documentElement;
    activePalette = null;
    canvasColorMap.clear();
    for (const attr of ['data-wrp-route', 'data-wrp-theme-active', 'data-wrp-invert-icons', 'data-wrp-mode']) {
      if (root.hasAttribute(attr)) root.removeAttribute(attr);
    }
    for (const p of THEME_CSS_VARS) removeRootCssVar(p);
    removeRootCssVar('--wrp-thought-line');
    removeRootCssVar('--wrp-scroll-width');
  }

  function applyThemeAndWidthVars({ redrawCanvas = true, relayoutWidth = false } = {}) {
    if (!isOnReaderRoute) {
      clearReaderRootAttrsAndVars();
      return;
    }
    ensureStyleElement();
    const root = document.documentElement;
    if (root.getAttribute('data-wrp-route') !== 'reader') {
      root.setAttribute('data-wrp-route', 'reader');
    }

    // 1. 主题颜色变量差量应用（值未变则跳过 setProperty，避免整页样式失效）
    const colors = getActiveColors();
    canvasColorMap.clear();
    if (!colors) {
      activePalette = null;
      if (root.hasAttribute('data-wrp-theme-active')) root.removeAttribute('data-wrp-theme-active');
      if (root.hasAttribute('data-wrp-invert-icons')) root.removeAttribute('data-wrp-invert-icons');
      for (const p of THEME_CSS_VARS) removeRootCssVar(p);
    } else {
      activePalette = derivePalette(colors.bg, colors.text, settings.buttonBlendMode);
      if (root.getAttribute('data-wrp-theme-active') !== '1') {
        root.setAttribute('data-wrp-theme-active', '1');
      }
      setRootCssVar('--wrp-bg', activePalette.bgHex);
      setRootCssVar('--wrp-outer-bg', activePalette.outerBg);
      setRootCssVar('--wrp-topbar-bg', activePalette.topbarBg);
      setRootCssVar('--wrp-btn-bg', activePalette.btnBg);
      setRootCssVar('--wrp-btn-hover', activePalette.btnHover);
      setRootCssVar('--wrp-btn-active', activePalette.btnActive);
      setRootCssVar('--wrp-panel-bg', activePalette.panelBg);
      setRootCssVar('--wrp-card-bg', activePalette.cardBg);
      setRootCssVar('--wrp-subtle-fill', activePalette.subtleFill);
      setRootCssVar('--wrp-text', activePalette.textHex);
      setRootCssVar('--wrp-text-sec', activePalette.textSec);
      setRootCssVar('--wrp-text-muted', activePalette.textMuted);
      setRootCssVar('--wrp-border', activePalette.border);
      setRootCssVar('--wrp-border-strong', activePalette.borderStrong);
      setRootCssVar('--wrp-shadow', activePalette.shadow);
      setRootCssVar('--wrp-panel-shadow', activePalette.panelShadow);
      setRootCssVar('--wrp-accent', activePalette.accent);
      setRootCssVar('--wrp-thought-line-hover', activePalette.thoughtLineHover);
      setRootCssVar('--wrp-scrollbar', activePalette.scrollbar);
      setRootCssVar('--wrp-scrollbar-hover', activePalette.scrollbarHover);
      syncIconPolarity();
    }

    // 2. 与主题无关的变量：想法虚线颜色、滚动模式目标宽度
    setRootCssVar('--wrp-thought-line', getThoughtLineColor());
    setRootCssVar('--wrp-scroll-width', getTargetScrollWidthCss());
    syncReadingModeAttr();

    if (redrawCanvas) {
      scheduleCanvasRepaint();
    }
    if (relayoutWidth) {
      triggerScrollReaderRelayout();
    }
  }

  // 若首屏即处于阅读页，在文档最早期立即注入基础样式变量，避免白屏闪烁 (FOUC)
  function applyInitialReaderStyles() {
    if (isOnReaderRoute) {
      applyThemeAndWidthVars({ redrawCanvas: false, relayoutWidth: false });
    }
  }

  if (document.documentElement) {
    applyInitialReaderStyles();
  } else {
    // document-start 可能早于 <html> 创建。只等待根节点，不推迟 Canvas 和 Webpack 拦截。
    const rootObserver = new MutationObserver(() => {
      if (!document.documentElement) return;
      rootObserver.disconnect();
      applyInitialReaderStyles();
    });
    rootObserver.observe(document, { childList: true });
  }

  // ==================== 5. Webpack 运行时轻量单次捕获与空闲懒解析 ====================
  const seenRuntimes = new WeakSet();
  const seenVueCtors = new WeakSet();
  let hasVueCtor = false;
  let scannedRuntime = null;
  let scannedFactoryIds = new Set();
  let factorySourceCache = new Map();
  const scrollControllers = new Map(); // vm -> ScrollThoughtsController
  const readerVms = new Set();

  let runtimeCount = 0;
  let capturedRequire = null;
  let reviewModuleFactory = null;
  let nativePanelOptions = null;
  // 作用域哈希会同时出现在面板组件与它的样式模块里，全部记下逐个尝试，避免只记住错误的那个
  const panelModuleIds = new Set();
  let rawPanelScriptIdCache = null;
  let panelWarmupTried = false;
  // 结构化兜底只会用到短小的包装模块，长源码不必驻留内存
  const MAX_CACHED_FACTORY_SRC = 1200;

  function scheduleIdle(task, timeout = 500) {
    if (typeof window.requestIdleCallback === 'function') {
      return { type: 'ric', id: window.requestIdleCallback(task, { timeout }) };
    }
    return { type: 'timer', id: setTimeout(task, 48) };
  }

  function cancelIdle(handle) {
    if (!handle) return;
    if (handle.type === 'ric' && typeof window.cancelIdleCallback === 'function') {
      window.cancelIdleCallback(handle.id);
    } else {
      clearTimeout(handle.id);
    }
  }

  function isNativeReviewPanelComponent(opt) {
    return Boolean(
      opt &&
      typeof opt === 'object' &&
      opt.name === 'ReaderFloatReviewWithRange' &&
      typeof opt.render === 'function'
    );
  }

  function isVueConstructorCandidate(fn) {
    return Boolean(
      typeof fn === 'function' &&
      typeof fn.mixin === 'function' &&
      typeof fn.extend === 'function' &&
      fn.config &&
      fn.util
    );
  }

  function hookVueConstructor(VueCtor) {
    if (!isVueConstructorCandidate(VueCtor) || seenVueCtors.has(VueCtor)) {
      return;
    }
    seenVueCtors.add(VueCtor);
    hasVueCtor = true;
    VueCtor.mixin({
      mounted() {
        // 首行快速短路：跳过目录项、图标、划线等上千个普通子组件，仅处理阅读器根组件
        const opts = this && this.$options;
        if (!opts || (opts.name !== 'reader' && typeof this.handleClickRange !== 'function')) {
          return;
        }
        try {
          onVueComponentMounted(this);
        } catch (_) {
          /* keep native lifecycle safe */
        }
      },
      beforeDestroy() {
        if (!readerVms.has(this)) return;
        try {
          onVueComponentDestroy(this);
        } catch (_) {
          /* keep native lifecycle safe */
        }
      },
    });
  }

  // 仅做零字符串序列化的轻量属性检查，绝不在启动关键路径调用 Function.prototype.toString
  function findVueInRuntimeCache(req) {
    if (!req || !req.c || hasVueCtor) return;
    const cached = Object.values(req.c);
    for (let i = 0; i < cached.length; i++) {
      const mod = cached[i];
      if (!mod || mod.l === false) continue;
      const exp = mod.exports;
      if (!exp) continue;
      if (isVueConstructorCandidate(exp)) {
        hookVueConstructor(exp);
        return;
      }
      if (typeof exp === 'object' && isVueConstructorCandidate(exp.default)) {
        hookVueConstructor(exp.default);
        return;
      }
    }
  }

  function extractReviewModuleFromExport(exp) {
    if (!exp) return null;
    const candidates = typeof exp === 'function' ? [exp] : [exp.default, exp];
    for (const fn of candidates) {
      if (typeof fn !== 'function') continue;
      try {
        const probe = fn();
        if (
          probe &&
          probe.state &&
          probe.state.bookUnderline &&
          probe.actions &&
          typeof probe.actions.ACTION_SYNC_BOOK_UNDERLINE === 'function' &&
          typeof probe.actions.ACTION_SYNC_BOOK_UNDERLINE_REVIEWS === 'function'
        ) {
          return fn;
        }
      } catch (_) {
        /* ignore */
      }
    }
    return null;
  }

  function extractNativePanelFromExport(exp) {
    if (!exp || typeof exp !== 'object') return null;
    if (isNativeReviewPanelComponent(exp)) return exp;
    if (isNativeReviewPanelComponent(exp.default)) return exp.default;
    return null;
  }

  /**
   * 按需增量扫描 req.m（每个模块 ID 全生命周期最多扫描一次，且推迟到首屏渲染完成后空闲执行）
   * @param {{ needReviewModule?: boolean, needPanel?: boolean }} opts
   */
  function resolveLazyModulesOnDemand({ needReviewModule = false, needPanel = false } = {}) {
    const req = capturedRequire;
    if (!req || !req.m) return;
    if (scannedRuntime !== req) {
      scannedRuntime = req;
      scannedFactoryIds = new Set();
      factorySourceCache = new Map();
      panelModuleIds.clear();
      rawPanelScriptIdCache = null;
    }
    if (!needReviewModule && !needPanel) return;
    if ((!needReviewModule || reviewModuleFactory) && (!needPanel || nativePanelOptions)) {
      return;
    }

    const t0 = nowMs();
    if (needPanel && !nativePanelOptions && t0 - (resolveLazyModulesOnDemand.lastPanelAttempt || -Infinity) < 1500) {
      return;
    }
    if (needPanel && !nativePanelOptions) {
      resolveLazyModulesOnDemand.lastPanelAttempt = t0;
    }
    try {
      // 若此前增量扫描已记录候选面板模块 ID，直接加载，无需再次遍历
      if (needPanel && !nativePanelOptions) {
        for (const id of panelModuleIds) {
          try {
            nativePanelOptions = extractNativePanelFromExport(req(id));
          } catch (err) {
            debugLog('resolvePanelFromIdCache:error', err);
          }
          if (nativePanelOptions) break;
        }
      }

      // 先快速检查已加载缓存 req.c（无 toString 开销）
      if (needPanel && !nativePanelOptions && req.c) {
        const cached = Object.values(req.c);
        for (let i = 0; i < cached.length; i++) {
          const found = extractNativePanelFromExport(cached[i] && cached[i].exports);
          if (found) {
            nativePanelOptions = found;
            break;
          }
        }
      }
      if ((!needReviewModule || reviewModuleFactory) && (!needPanel || nativePanelOptions)) {
        return;
      }

      const ids = Object.keys(req.m);
      for (let i = 0; i < ids.length; i++) {
        const id = ids[i];
        if (scannedFactoryIds.has(id)) continue;
        const factory = req.m[id];
        if (typeof factory !== 'function') continue;
        const origFactory = factory.__wrpOrig || factory;
        let src = '';
        try {
          src = Function.prototype.toString.call(origFactory);
        } catch (_) {
          continue;
        }
        scannedFactoryIds.add(id);
        if (src.length < MAX_CACHED_FACTORY_SRC) factorySourceCache.set(id, src);

        if (
          !reviewModuleFactory &&
          src.includes('/web/book/underlines') &&
          src.includes('/web/book/readReviews')
        ) {
          try {
            const found = extractReviewModuleFromExport(req(id));
            if (found) reviewModuleFactory = found;
          } catch (err) {
            debugLog('extractReviewModule:error', err);
          }
        }

        if (src.includes('8ba546d8')) {
          panelModuleIds.add(id);
          if (needPanel && !nativePanelOptions) {
            try {
              const found = extractNativePanelFromExport(req(id));
              if (found) nativePanelOptions = found;
            } catch (err) {
              debugLog('extractNativePanel:error', err);
            }
          }
        }

        if (!rawPanelScriptIdCache && src.includes("'ReaderFloatReviewWithRange'")) {
          rawPanelScriptIdCache = id;
        }

        if ((!needReviewModule || reviewModuleFactory) && (!needPanel || nativePanelOptions)) {
          break;
        }
      }

      // 结构化兜底：仅在确实需要打开面板且 scope hash 变更时执行一次
      if (needPanel && !nativePanelOptions && rawPanelScriptIdCache !== null) {
        const idHex = '0x' + Number(rawPanelScriptIdCache).toString(16);
        const idDec = String(rawPanelScriptIdCache);
        const wrapperIds = [];
        for (let i = 0; i < ids.length; i++) {
          const id = ids[i];
          const s = factorySourceCache.get(id) || '';
          if (s.length < 900 && (s.includes(`(${idHex})`) || s.includes(`(${idDec})`))) {
            wrapperIds.push(id);
          }
        }
        for (const wid of wrapperIds) {
          const wHex = '0x' + Number(wid).toString(16);
          const wDec = String(wid);
          for (let i = 0; i < ids.length; i++) {
            const id = ids[i];
            const s = factorySourceCache.get(id) || '';
            if ((s.includes(`(${wHex})`) || s.includes(`(${wDec})`)) && s.includes('Object(')) {
              try {
                const found = extractNativePanelFromExport(req(id));
                if (found) {
                  nativePanelOptions = found;
                  break;
                }
              } catch (err) {
                debugLog('extractNativePanelFallback:error', err);
              }
            }
          }
          if (nativePanelOptions) break;
        }
      }
    } finally {
      if (nativePanelOptions) factorySourceCache.clear();
      perfStats.moduleResolveMs = Number((perfStats.moduleResolveMs + (nowMs() - t0)).toFixed(2));
    }
  }

  function inspectWebpackRuntime(req) {
    if (typeof req !== 'function' || (!req.c && !req.m)) return;
    capturedRequire = req;
    // 关键性能优化：每个 Webpack runtime 仅执行一次轻量捕获，彻底杜绝重复遍历
    if (seenRuntimes.has(req)) return;
    seenRuntimes.add(req);
    runtimeCount++;
    findVueInRuntimeCache(req);
  }

  function wrapWebpackChunk(chunk) {
    // 一旦已捕获到主 runtime 与 Vue 构造器，后续加载的异步 chunk 无需再包装任何模块工厂
    if (capturedRequire && hasVueCtor) return chunk;
    const modules = chunk && chunk[1];
    if (!modules || typeof modules !== 'object') return chunk;
    const keys = Object.keys(modules);
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      const factory = modules[key];
      if (typeof factory !== 'function' || factory.__wrpOrig) continue;
      const wrapped = function (module, _exports, webpackRequire) {
        if (!capturedRequire) {
          try {
            inspectWebpackRuntime(webpackRequire);
          } catch (_) {
            /* preserve native execution */
          }
        }
        const result = factory.apply(this, arguments);
        // 仅在尚未捕获 Vue 构造器前对当前模块导出做 O(1) 指针判断（总耗时 < 0.05ms，无 toString）
        if (!hasVueCtor && module && module.exports) {
          const exp = module.exports;
          if (isVueConstructorCandidate(exp)) {
            hookVueConstructor(exp);
          } else if (typeof exp === 'object' && isVueConstructorCandidate(exp.default)) {
            hookVueConstructor(exp.default);
          }
        }
        return result;
      };
      wrapped.__wrpOrig = factory;
      modules[key] = wrapped;
    }
    return chunk;
  }

  function hookChunkArray(chunkArr) {
    if (!Array.isArray(chunkArr) || chunkArr.__wrpHooked) return;
    chunkArr.__wrpHooked = true;
    for (let i = 0; i < chunkArr.length; i++) {
      wrapWebpackChunk(chunkArr[i]);
    }
    let activePush = Array.prototype.push;
    if (typeof chunkArr.push === 'function' && chunkArr.push !== Array.prototype.push) {
      activePush = chunkArr.push;
    }
    try {
      Object.defineProperty(chunkArr, 'push', {
        configurable: true,
        enumerable: false,
        get() {
          const targetPush = activePush;
          return function (...chunks) {
            if (!capturedRequire || !hasVueCtor) {
              for (let i = 0; i < chunks.length; i++) {
                wrapWebpackChunk(chunks[i]);
              }
            }
            return targetPush.apply(this, chunks);
          };
        },
        set(newPush) {
          if (typeof newPush === 'function') {
            activePush = newPush;
          }
        },
      });
    } catch (err) {
      debugLog('hookChunkArray:error', err);
    }
  }

  function installWebpackHook() {
    window.webpackJsonp = window.webpackJsonp || [];
    hookChunkArray(window.webpackJsonp);
    // 前向兼容 Webpack 5 webpackChunk* 全局队列
    const winKeys = Object.keys(window);
    for (let i = 0; i < winKeys.length; i++) {
      const k = winKeys[i];
      if (k.startsWith('webpackChunk') && Array.isArray(window[k])) {
        hookChunkArray(window[k]);
      }
    }
  }

  function probeWebpackIfLate(opts) {
    if (capturedRequire) {
      findVueInRuntimeCache(capturedRequire);
      resolveLazyModulesOnDemand(opts);
      return;
    }
    const probeId = '__wrp_probe_' + Math.random().toString(36).slice(2, 8);
    // 1) Webpack 4 webpackJsonp 探测
    if (Array.isArray(window.webpackJsonp) && typeof window.webpackJsonp.push === 'function') {
      try {
        window.webpackJsonp.push([
          [probeId],
          {
            [probeId]: function (_m, _e, req) {
              inspectWebpackRuntime(req);
            },
          },
          [[probeId]],
        ]);
      } catch (err) {
        debugLog('probeWebpack4:error', err);
      }
    }
    // 2) Webpack 5 webpackChunk* 前向兼容探测（第 3 项为 runtime 函数回调）
    if (!capturedRequire) {
      const winKeys = Object.keys(window);
      for (let i = 0; i < winKeys.length; i++) {
        const k = winKeys[i];
        if (!k.startsWith('webpackChunk') || !Array.isArray(window[k])) continue;
        hookChunkArray(window[k]);
        try {
          window[k].push([
            [probeId],
            {},
            function (req) {
              inspectWebpackRuntime(req);
            },
          ]);
        } catch (err) {
          debugLog('probeWebpack5:error', err);
        }
        if (capturedRequire) break;
      }
    }
    if (capturedRequire) {
      findVueInRuntimeCache(capturedRequire);
      resolveLazyModulesOnDemand(opts);
    }
  }

  installWebpackHook();

  // ==================== 6. 阅读器 Vue 实例管理与重绘/重排桥接 ====================
  function isScrollReaderVm(vm) {
    return Boolean(
      vm &&
      !vm._isDestroyed &&
      vm.$options &&
      vm.$options.name === 'reader' &&
      typeof vm.drawSomeTexts === 'function' &&
      typeof vm.findObjsInOffsetRange === 'function'
    );
  }

  function isHorizontalReaderVm(vm) {
    return Boolean(
      vm &&
      !vm._isDestroyed &&
      typeof vm.draw === 'function' &&
      typeof vm.handleClickRange === 'function'
    );
  }

  function onVueComponentMounted(vm) {
    if (!vm) return;
    if (vm.$options && vm.$options._base) {
      hookVueConstructor(vm.$options._base);
    }
    if (isScrollReaderVm(vm)) {
      readerVms.add(vm);
      syncReadingModeAttr();
      if (!vm.isPDFBookType && !vm.isPrivateUploadBook && !scrollControllers.has(vm)) {
        const ctrl = new ScrollThoughtsController(vm);
        scrollControllers.set(vm, ctrl);
        ctrl.init();
      }
    } else if (isHorizontalReaderVm(vm)) {
      readerVms.add(vm);
      syncReadingModeAttr();
    }
  }

  function onVueComponentDestroy(vm) {
    readerVms.delete(vm);
    const ctrl = scrollControllers.get(vm);
    if (ctrl) {
      ctrl.dispose();
      scrollControllers.delete(vm);
    }
  }

  function scanExistingDomForVueInstances() {
    const candidates = document.querySelectorAll(
      '.readerContent, .app_content, .wr_horizontalReader, .renderTargetContainer'
    );
    candidates.forEach((el) => {
      let cur = el;
      let depth = 0;
      while (cur && cur !== document.documentElement && depth < 8) {
        const vm = cur.__vue__;
        if (vm) {
          onVueComponentMounted(vm);
          if (vm.$parent) onVueComponentMounted(vm.$parent);
        }
        cur = cur.parentElement;
        depth++;
      }
    });
  }

  let canvasRepaintRaf = 0;

  function scheduleCanvasRepaint() {
    if (canvasRepaintRaf || !isOnReaderRoute) return;
    canvasRepaintRaf = requestAnimationFrame(() => {
      canvasRepaintRaf = 0;
      if (isOnReaderRoute) repaintAllReaderCanvases();
    });
  }

  function cancelCanvasRepaint() {
    if (!canvasRepaintRaf) return;
    cancelAnimationFrame(canvasRepaintRaf);
    canvasRepaintRaf = 0;
  }

  function repaintAllReaderCanvases() {
    scanExistingDomForVueInstances();
    const repaintSet = new Set(readerVms);
    for (const vm of repaintSet) {
      if (!vm || vm._isDestroyed) continue;
      try {
        if (typeof vm.clearDrawTexts === 'function' && typeof vm.drawSomeTexts === 'function') {
          vm.clearDrawTexts();
          vm.drawSomeTexts();
        } else if (typeof vm.draw === 'function') {
          vm.draw();
        }
      } catch (_) {
        /* ignore */
      }
    }
  }

  const RELAYOUT_RETRY_MS = 150;
  const RELAYOUT_MAX_RETRY = 60;
  let relayoutTimer = null;
  const relayoutPendingVms = new Set();
  const relayoutRestores = new WeakMap(); // vm -> { offset, stop }

  function cancelRelayout() {
    if (relayoutTimer) {
      clearTimeout(relayoutTimer);
      relayoutTimer = null;
    }
    relayoutPendingVms.clear();
  }

  function triggerScrollReaderRelayout() {
    clearTimeout(relayoutTimer);
    relayoutTimer = setTimeout(() => {
      scanExistingDomForVueInstances();
      for (const vm of readerVms) {
        if (isScrollReaderVm(vm)) relayoutPendingVms.add(vm);
      }
      flushPendingRelayouts(0);
    }, 80);
  }

  // 上一次重排尚未结束（非 DONE）时不能丢弃本次请求，否则画布会停留在旧宽度；等它完成后再补一次
  function flushPendingRelayouts(attempt) {
    relayoutTimer = null;
    if (!isOnReaderRoute) {
      relayoutPendingVms.clear();
      return;
    }
    for (const vm of [...relayoutPendingVms]) {
      if (!isScrollReaderVm(vm)) {
        relayoutPendingVms.delete(vm);
      } else if (vm.chapterContentState === 'DONE') {
        relayoutPendingVms.delete(vm);
        relayoutScrollReader(vm);
      }
    }
    if (relayoutPendingVms.size && attempt < RELAYOUT_MAX_RETRY) {
      relayoutTimer = setTimeout(() => flushPendingRelayouts(attempt + 1), RELAYOUT_RETRY_MS);
    } else {
      relayoutPendingVms.clear();
    }
  }

  function readChapterOffset(vm) {
    try {
      const prog = vm.computeProgressData &&
        vm.computeProgressData({ computeSummary: false, computeProgress: false });
      if (prog && typeof prog.offset === 'number' && prog.offset > 0) return prog.offset;
    } catch (_) {
      /* ignore */
    }
    return null;
  }

  function relayoutScrollReader(vm) {
    if (typeof vm.resizeToReCollect !== 'function') return;
    const ctrl = scrollControllers.get(vm);
    if (ctrl) ctrl.invalidateGeometryCache();

    // 上一次的位置还没恢复完就再次重排时，沿用最初的阅读位置，避免逐次漂移
    const prevRestore = relayoutRestores.get(vm);
    const savedOffset = prevRestore ? prevRestore.offset : readChapterOffset(vm);
    if (prevRestore) prevRestore.stop();

    requestAnimationFrame(() => {
      if (!isOnReaderRoute || vm._isDestroyed) return;
      const sibling = vm.$refs && vm.$refs.renderTargetContainerSibling;
      const newWidth = sibling ? sibling.offsetWidth : 0;
      if (!newWidth) return;
      vm.resizeToReCollect(newWidth);
      if (ctrl) ctrl.invalidateGeometryCache();
      if (savedOffset !== null && typeof vm.scrollTo === 'function') {
        restoreOffsetWhenDone(vm, savedOffset);
      }
    });
  }

  function restoreOffsetWhenDone(vm, offset) {
    let unwatch = null;
    let timeoutId = 0;
    const restore = {
      offset,
      stop() {
        clearTimeout(timeoutId);
        if (unwatch) unwatch();
        if (relayoutRestores.get(vm) === restore) relayoutRestores.delete(vm);
      },
    };
    relayoutRestores.set(vm, restore);
    unwatch = vm.$watch('chapterContentState', (state) => {
      if (state !== 'DONE') return;
      restore.stop();
      vm.$nextTick(() => {
        try {
          vm.scrollTo({ chapterOffset: offset, ignoreWhenScrollToTop: true });
        } catch (_) {
          /* ignore */
        }
      });
    });
    timeoutId = setTimeout(restore.stop, 4000);
  }

  // ==================== 7. 滚动模式「书友想法」核心控制器 ====================
  /**
   * 从 ScrollReader 实例无副作用提取当前章节排版后的 ContentObj 数组
   * 利用 ScrollReader.findNearestObjByOffset 内部会将闭包变量 _contentObjs 传给 this.binaryFindObjIndex 的特性
   */
  function extractScrollContentObjs(vm) {
    if (!vm || typeof vm.findNearestObjByOffset !== 'function' || typeof vm.binaryFindObjIndex !== 'function') {
      return [];
    }
    let captured = null;
    const origBinaryFind = vm.binaryFindObjIndex;
    vm.binaryFindObjIndex = function (objs) {
      captured = objs;
      return origBinaryFind.apply(this, arguments);
    };
    try {
      vm.findNearestObjByOffset(0);
    } catch (_) {
      /* ignore */
    } finally {
      vm.binaryFindObjIndex = origBinaryFind;
    }
    return Array.isArray(captured) ? captured : [];
  }

  function parseRangeStr(rangeVal) {
    if (!rangeVal) return null;
    if (typeof rangeVal === 'object' && typeof rangeVal.start === 'number' && typeof rangeVal.end === 'number') {
      return { start: rangeVal.start, end: rangeVal.end };
    }
    const m = String(rangeVal).match(/^(\d+)-(\d+)$/);
    if (!m) return null;
    const start = Number(m[1]);
    const end = Number(m[2]);
    return end >= start ? { start, end } : null;
  }

  function rangesOverlap(a, b) {
    return a.start < b.end && b.start < a.end;
  }

  function rangeContains(outer, inner) {
    return inner.start >= outer.start && inner.end <= outer.end;
  }

  const SYNC_TIMEOUT_MS = 12000;
  const CLICK_TIMEOUT_MS = 15000;
  const SYNC_RETRY_DELAYS_MS = [2000, 6000];

  // 站内 Vuex action 不接受 AbortSignal，单靠 abort() 无法让它超时，因此用竞速保证等待一定会结束
  function withTimeout(promise, ms, controller) {
    let timer = 0;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => {
        const err = new Error(`timeout after ${ms}ms`);
        err.name = 'TimeoutError';
        reject(err);
        if (controller) controller.abort();
      }, ms);
    });
    return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
  }

  // 接口可能以 HTTP 200 携带 errCode 返回失败，不能当作「没有想法」处理
  async function readApiPayload(resp, name) {
    if (!resp.ok) throw new Error(`${name} HTTP ${resp.status}`);
    const json = await resp.json();
    const code = json && (json.errCode || json.errcode);
    if (code) throw new Error(`${name} errCode ${code}`);
    return (json && json.data) || json || {};
  }

  const globalPointerDownPos = { x: 0, y: 0 };
  document.addEventListener('mousedown', (e) => {
    globalPointerDownPos.x = e.clientX;
    globalPointerDownPos.y = e.clientY;
  }, true);

  class ScrollThoughtsController {
    constructor(vm) {
      this.vm = vm;
      this.unwatchers = [];
      this.layerEl = null;
      this.nativePanel = null;
      this.currentRanges = [];
      this.groupNodesMap = new Map();
      this.hoveredGroupId = null;
      this.syncedKey = null; // 已同步的 bookId|chapterUid。不同书的 chapterUid 会重复，不能只看章节号
      this.syncToken = 0;
      this.syncRetryCount = 0;
      this.syncRetryTimer = 0;
      this.clickToken = 0;
      this.toastTimer = 0;
      this.toastVisible = false;
      this.syncIdleHandle = null;
      this.panelWarmupHandle = null;
      this.renderRafId = 0;
      this.syncAbortController = null;
      this.clickAbortController = null;
      this.syncRequestKey = null;
      this.disposed = false;
      this.contentObjsCacheKey = null;
      this.contentObjsCache = [];
      this.rangeRectsCache = new Map();
    }

    init() {
      const vm = this.vm;

      // 首屏优先：绝不在 init() 中同步解析 Webpack 模块或抢占网络，全部推迟到正文 DONE 后的空闲切片
      this.unwatchers.push(
        vm.$watch(
          () => this.getRequestKey(),
          () => {
            this.resetChapterState();
            this.scheduleSyncChapterThoughts();
          },
          { immediate: true }
        ),
        vm.$watch(
          () => vm.renderContentsVersion,
          () => {
            this.invalidateGeometryCache();
            if (this.currentRanges.length > 0) {
              this.scheduleRenderUnderlines();
            }
          }
        ),
        vm.$watch(
          () => vm.chapterContentState,
          (state) => {
            if (state === 'DONE') {
              // 进入 DONE 意味着刚完成一次排版，之前提取的几何信息一律作废
              this.invalidateGeometryCache();
              if (this.syncedKey !== this.getRequestKey()) {
                this.scheduleSyncChapterThoughts();
              }
              if (this.currentRanges.length > 0) {
                this.scheduleRenderUnderlines();
              }
            }
          }
        ),
        vm.$watch(
          () => vm.notesListInCurrentChapter,
          () => {
            this.syncPanelUserUnderlines();
          }
        )
      );
    }

    // 换章或换书：丢弃上一章的在途请求、面板与划线，控制器本身继续复用
    resetChapterState() {
      this.cancelPendingSync();
      this.cancelPendingClick();
      this.destroyNativePanel();
      closeFallbackThoughtsDrawer();
      this.syncedKey = null;
      this.syncRetryCount = 0;
      this.currentRanges = [];
      this.invalidateGeometryCache();
      this.clearUnderlinesDom();
      updateThoughtCountBadge(0);
    }

    cancelPendingSync() {
      this.syncToken++;
      this.syncAbortController?.abort();
      this.syncAbortController = null;
      this.syncRequestKey = null;
      clearTimeout(this.syncRetryTimer);
      this.syncRetryTimer = 0;
    }

    cancelPendingClick() {
      this.clickToken++;
      this.clickAbortController?.abort();
      this.clickAbortController = null;
      this.clearLoadingToast();
    }

    clearLoadingToast() {
      clearTimeout(this.toastTimer);
      this.toastTimer = 0;
      if (!this.toastVisible) return;
      this.toastVisible = false;
      if (typeof this.vm.$hideToast === 'function') this.vm.$hideToast();
    }

    clearNativeHighlight() {
      const vm = this.vm;
      if (!vm || vm._isDestroyed) return;
      if (typeof vm.clearHighLight === 'function') vm.clearHighLight();
      if (typeof vm.clearHighLightDom === 'function') vm.clearHighLightDom();
    }

    destroyNativePanel() {
      const panel = this.nativePanel;
      this.nativePanel = null;
      if (!panel) return;
      try {
        panel.$destroy();
        if (panel.$el && panel.$el.isConnected) panel.$el.remove();
      } catch (_) {
        /* ignore */
      }
    }

    scheduleSyncRetry() {
      if (this.disposed || this.syncRetryCount >= SYNC_RETRY_DELAYS_MS.length) return;
      const delay = SYNC_RETRY_DELAYS_MS[this.syncRetryCount++];
      clearTimeout(this.syncRetryTimer);
      this.syncRetryTimer = setTimeout(() => {
        this.syncRetryTimer = 0;
        this.trySyncChapterThoughts();
      }, delay);
    }

    scheduleSyncChapterThoughts() {
      cancelIdle(this.syncIdleHandle);
      this.syncIdleHandle = null;

      const vm = this.vm;
      if (this.disposed || !vm || vm._isDestroyed) return;
      if (!settings.scrollThoughtsEnabled) {
        this.clearUnderlinesDom();
        updateThoughtCountBadge(0);
        return;
      }
      // 等待正文排版与首屏 Canvas 绘制彻底完成（DONE），再于浏览器空闲期拉取并渲染书友想法
      if (vm.chapterContentState !== 'DONE' || this.getChapterUid() == null) {
        return;
      }

      this.syncIdleHandle = scheduleIdle(() => {
        this.syncIdleHandle = null;
        this.trySyncChapterThoughts();
      }, 360);
    }

    scheduleRenderUnderlines() {
      if (this.disposed || this.renderRafId) return;
      this.renderRafId = requestAnimationFrame(() => {
        this.renderRafId = 0;
        this.renderUnderlines();
      });
    }

    ensureStoreModule() {
      const store = this.vm && this.vm.$store;
      if (!store) return false;
      if (store._actions && store._actions.ACTION_SYNC_BOOK_UNDERLINE) {
        return true;
      }
      if (!reviewModuleFactory) {
        probeWebpackIfLate({ needReviewModule: true, needPanel: false });
      }
      if (!reviewModuleFactory) return false;

      try {
        const mod = reviewModuleFactory();
        const hasInitialState = Boolean(
          store.state &&
          store.state.bookReviewNew &&
          store.state.bookReviewNew.bookUnderline &&
          store.state.bookReviewNew.bookUnderline.listByChapter
        );
        store.registerModule('bookReviewNew', mod, { preserveState: hasInitialState });
        return true;
      } catch (_) {
        return false;
      }
    }

    getChapterUid() {
      return (
        (this.vm && this.vm.currentChapter && this.vm.currentChapter.chapterUid) ||
        this.vm.currentChapterUid ||
        null
      );
    }

    getRequestKey() {
      const vm = this.vm;
      const chapterUid = this.getChapterUid();
      return vm && vm.bookId && chapterUid != null ? `${vm.bookId}|${chapterUid}` : null;
    }

    invalidateGeometryCache() {
      this.contentObjsCacheKey = null;
      this.contentObjsCache = [];
      this.rangeRectsCache.clear();
    }

    getContentObjsCached() {
      const vm = this.vm;
      const key = `${this.getRequestKey() || ''}|${vm && vm.renderContentsVersion || ''}`;
      if (this.contentObjsCacheKey !== key) {
        this.invalidateGeometryCache();
        const objs = extractScrollContentObjs(vm);
        // 排版尚未就绪时取到的是空数组，不写入缓存，下次仍可重新提取
        if (!objs.length) return objs;
        this.contentObjsCacheKey = key;
        this.contentObjsCache = objs;
      }
      return this.contentObjsCache;
    }

    async fetchUnderlinesFallback(bookId, chapterUid, signal) {
      const url = `/web/book/underlines?bookId=${encodeURIComponent(bookId)}&chapterUid=${encodeURIComponent(chapterUid)}`;
      const resp = await fetch(url, { credentials: 'same-origin', signal });
      const payload = await readApiPayload(resp, 'underlines');
      return Array.isArray(payload.underlines) ? payload.underlines : [];
    }

    async fetchReviewsFallback(bookId, chapterUid, range, signal) {
      const resp = await fetch('/web/book/readReviews', {
        method: 'POST',
        credentials: 'same-origin',
        signal,
        headers: { 'Content-Type': 'application/json;charset=UTF-8' },
        body: JSON.stringify({
          bookId,
          chapterUid,
          reviews: [{ range, maxIdx: 0, count: 30, synckey: 0 }],
        }),
      });
      const payload = await readApiPayload(resp, 'readReviews');
      return (payload.reviews && payload.reviews[0]) || {};
    }

    // 「我的想法」只在点开面板时用于合并，后台同步即可，失败也不影响书友划线
    syncUserThoughts() {
      const vm = this.vm;
      const store = vm.$store;
      if (!vm.hasLogin || !store || !store._actions || !store._actions.ACTION_SYNC_USER_THOUGHTS) return;
      const onError = (err) => debugLog('syncUserThoughts:error', err);
      try {
        Promise.resolve(store.dispatch('ACTION_SYNC_USER_THOUGHTS', { bookId: vm.bookId })).catch(onError);
      } catch (err) {
        onError(err);
      }
    }

    async trySyncChapterThoughts() {
      if (this.disposed || !settings.scrollThoughtsEnabled) {
        this.clearUnderlinesDom();
        updateThoughtCountBadge(0);
        return;
      }

      const vm = this.vm;
      if (!vm || vm._isDestroyed) return;
      const requestKey = this.getRequestKey();
      if (!requestKey || this.syncRequestKey === requestKey) return;
      if (this.syncedKey === requestKey) {
        // 数据已在手（例如关闭后重新打开开关），只需重新绘制
        this.scheduleRenderUnderlines();
        return;
      }

      this.cancelPendingSync();
      const bookId = vm.bookId;
      const chapterUid = this.getChapterUid();
      const token = this.syncToken;
      const controller = new AbortController();
      this.syncAbortController = controller;
      this.syncRequestKey = requestKey;

      const t0 = nowMs();
      try {
        let list = [];
        if (this.ensureStoreModule()) {
          this.syncUserThoughts();
          await withTimeout(
            vm.$store.dispatch('ACTION_SYNC_BOOK_UNDERLINE', { bookId, chapterUid }),
            SYNC_TIMEOUT_MS,
            controller
          );
          list =
            (vm.$store.state.bookReviewNew &&
              vm.$store.state.bookReviewNew.bookUnderline &&
              vm.$store.state.bookReviewNew.bookUnderline.listByChapter &&
              vm.$store.state.bookReviewNew.bookUnderline.listByChapter[chapterUid]) ||
            [];
        } else {
          list = await withTimeout(
            this.fetchUnderlinesFallback(bookId, chapterUid, controller.signal),
            SYNC_TIMEOUT_MS,
            controller
          );
        }

        if (token !== this.syncToken || vm._isDestroyed || this.disposed || this.getRequestKey() !== requestKey) return;
        this.syncedKey = requestKey;
        this.syncRetryCount = 0;
        this.currentRanges = Array.isArray(list) ? list : [];
        this.scheduleRenderUnderlines();
      } catch (err) {
        if (token === this.syncToken) {
          debugLog('trySyncChapterThoughts:error', err);
          this.scheduleSyncRetry();
        }
      } finally {
        if (token === this.syncToken) {
          this.syncRequestKey = null;
          this.syncAbortController = null;
        }
        perfStats.lastSyncMs = Number((nowMs() - t0).toFixed(2));
      }
    }

    setHoveredGroup(nextGroupId) {
      if (this.hoveredGroupId === nextGroupId) return;
      if (this.hoveredGroupId) {
        const prevNodes = this.groupNodesMap.get(this.hoveredGroupId);
        if (prevNodes) {
          for (let i = 0; i < prevNodes.length; i++) {
            prevNodes[i].classList.remove('wrp-thought-group-hover');
          }
        }
      }
      this.hoveredGroupId = nextGroupId;
      if (nextGroupId) {
        const nextNodes = this.groupNodesMap.get(nextGroupId);
        if (nextNodes) {
          for (let i = 0; i < nextNodes.length; i++) {
            nextNodes[i].classList.add('wrp-thought-group-hover');
          }
        }
      }
    }

    clearUnderlinesDom() {
      this.hoveredGroupId = null;
      this.groupNodesMap.clear();
      if (this.layerEl) {
        this.layerEl.textContent = '';
      }
    }

    ensureLayerElement() {
      const container = this.vm && this.vm.$refs && this.vm.$refs.renderTargetContainer;
      if (!container) return null;
      if (this.layerEl && this.layerEl.parentElement === container) {
        return this.layerEl;
      }
      if (this.layerEl && this.layerEl.isConnected) {
        this.layerEl.remove();
      }
      this.invalidateGeometryCache();
      const layer = document.createElement('div');
      layer.className = 'wrp-public-underlines-layer';

      // 事件委托：整章数百条划线共享 3 个父层监听器，零单节点闭包分配
      layer.addEventListener('mouseover', (ev) => {
        const target = ev.target;
        const item = target && target.closest ? target.closest('.wrp-public-thought-item') : null;
        this.setHoveredGroup(item ? item.dataset.group || null : null);
      });
      layer.addEventListener('mouseout', (ev) => {
        const rel = ev.relatedTarget;
        const nextItem = rel && rel.closest ? rel.closest('.wrp-public-thought-item') : null;
        if (!nextItem || !layer.contains(nextItem)) {
          this.setHoveredGroup(null);
        }
      });
      layer.addEventListener('click', (ev) => {
        const target = ev.target;
        const item = target && target.closest ? target.closest('.wrp-public-thought-item') : null;
        if (!item) return;
        const vm = this.vm;
        if (!vm || vm._isDestroyed) return;
        // 若用户刚刚拖拽划选了文字，保留原生划词工具栏行为，不误触弹窗
        const dragDist = Math.hypot(
          ev.clientX - globalPointerDownPos.x,
          ev.clientY - globalPointerDownPos.y
        );
        if (dragDist > 6 || (typeof vm.hasSelection === 'function' && vm.hasSelection())) {
          return;
        }
        const start = Number(item.dataset.start);
        const end = Number(item.dataset.end);
        if (!Number.isFinite(start) || !Number.isFinite(end)) return;
        ev.stopPropagation();
        this.openThoughtsForRange(start, end, ev);
      });

      container.appendChild(layer);
      this.layerEl = layer;
      return layer;
    }

    renderUnderlines() {
      if (!settings.scrollThoughtsEnabled) {
        this.clearUnderlinesDom();
        updateThoughtCountBadge(0);
        return;
      }

      const vm = this.vm;
      if (!vm || vm._isDestroyed || vm.chapterContentState !== 'DONE') return;
      const layer = this.ensureLayerElement();
      if (!layer) return;

      this.clearUnderlinesDom();
      if (!this.currentRanges.length) {
        updateThoughtCountBadge(0);
        return;
      }

      const t0 = nowMs();
      const contentObjs = this.getContentObjsCached();
      if (!contentObjs.length) {
        updateThoughtCountBadge(0);
        return;
      }

      const frag = document.createDocumentFragment();
      let renderedThoughtGroups = 0;
      const seenRangeKeys = new Set();

      for (let i = 0; i < this.currentRanges.length; i++) {
        const item = this.currentRanges[i];
        const parsed = parseRangeStr(item && item.range);
        if (!parsed) continue;
        const rangeKey = `${parsed.start}-${parsed.end}`;
        if (seenRangeKeys.has(rangeKey)) continue;
        seenRangeKeys.add(rangeKey);

        let rects = this.rangeRectsCache.get(rangeKey);
        if (!rects) {
          const subObjs = vm.findObjsInOffsetRange(contentObjs, parsed.start, parsed.end);
          const computed = subObjs && subObjs.length ? vm.getRectsByContentObjs(subObjs) : null;
          rects = Array.isArray(computed) ? computed : [];
          this.rangeRectsCache.set(rangeKey, rects);
        }
        if (!rects.length) continue;

        const groupId = `g_${parsed.start}_${parsed.end}_${i}`;
        const groupNodes = [];
        const startStr = String(parsed.start);
        const endStr = String(parsed.end);

        for (let rIdx = 0; rIdx < rects.length; rIdx++) {
          const rect = rects[rIdx];
          if (!rect) continue;
          const x = Number(rect.x);
          const y = Number(rect.y);
          const w = Number(rect.w);
          const h = Number(rect.h);
          if (![x, y, w, h].every(Number.isFinite) || w <= 0 || h <= 0) continue;

          const node = document.createElement('div');
          node.className = 'wrp-public-thought-item';
          node.dataset.group = groupId;
          node.dataset.start = startStr;
          node.dataset.end = endStr;
          node.style.left = `${x}px`;
          node.style.top = `${y}px`;
          node.style.width = `${w}px`;
          node.style.height = `${h}px`;

          groupNodes.push(node);
          frag.appendChild(node);
        }

        if (groupNodes.length > 0) {
          renderedThoughtGroups++;
          this.groupNodesMap.set(groupId, groupNodes);
        }
      }

      layer.appendChild(frag);
      perfStats.lastUnderlineRenderMs = Number((nowMs() - t0).toFixed(2));
      updateThoughtCountBadge(renderedThoughtGroups);

      // 首章划线渲染完成后利用深空闲时间静默预热原生想法面板组件，确保首次点击秒开
      if (!nativePanelOptions && !panelWarmupTried && !this.panelWarmupHandle) {
        this.panelWarmupHandle = scheduleIdle(() => {
          this.panelWarmupHandle = null;
          panelWarmupTried = true;
          resolveLazyModulesOnDemand({ needReviewModule: false, needPanel: true });
        }, 1800);
      }
    }

    syncPanelUserUnderlines() {
      if (!this.nativePanel) return;
      const notes = (this.vm && this.vm.notesListInCurrentChapter) || [];
      this.nativePanel.underlines = notes.map((note) => ({
        ...note,
        id: note.id || note.bookmarkId,
      }));
    }

    ensureNativeReviewPanel() {
      if (this.nativePanel && !this.nativePanel._isDestroyed) {
        this.nativePanel.isSingleSectionMode = window.innerWidth < 980;
        this.syncPanelUserUnderlines();
        return this.nativePanel;
      }

      if (!nativePanelOptions) {
        probeWebpackIfLate({ needReviewModule: false, needPanel: true });
      }
      if (!nativePanelOptions) {
        return null;
      }

      const vm = this.vm;
      const VueCtor = vm.$options && vm.$options._base;
      if (!VueCtor || typeof VueCtor.extend !== 'function') return null;

      const PanelCtor = VueCtor.extend(nativePanelOptions);
      const panel = new PanelCtor({
        parent: vm,
        store: vm.$store,
        router: vm.$router,
        propsData: {
          isSingleSectionMode: window.innerWidth < 980,
          underlines: ((vm.notesListInCurrentChapter) || []).map((note) => ({
            ...note,
            id: note.id || note.bookmarkId,
          })),
        },
      });

      // 对齐双栏模式 HorizontalReader 上的全部原生事件绑定
      panel.$on('delUnderline', (ids, objs) => {
        if (typeof vm.removeBookmark === 'function') vm.removeBookmark(ids);
        if (objs && objs.length && typeof vm.highLightObjs === 'function') {
          vm.highLightObjs(objs);
        }
      });
      panel.$on('hide', () => this.clearNativeHighlight());
      panel.$on('aiChat', (text) => {
        if (typeof vm.showAiChatPanel === 'function') vm.showAiChatPanel(text);
      });
      panel.$on('underline', (objs, style, colorStyle) => {
        if (typeof vm.underlineObjs === 'function') {
          vm.underlineObjs(objs, style, colorStyle);
          setTimeout(() => {
            if (typeof vm.clearHighLight === 'function') vm.clearHighLight();
            this.syncPanelUserUnderlines();
          }, 220);
        }
      });
      panel.$on('search', (payload) => {
        const objs = payload && payload.contentObjs;
        if (objs && objs.length && typeof vm.dictQuery === 'function') {
          vm.dictQuery(objs);
        }
      });
      panel.$on('updateBookmark', (bookmark, style, colorStyle) => {
        if (typeof vm.updateBookmark === 'function') {
          vm.updateBookmark(bookmark, style, colorStyle);
        }
      });
      panel.$on('deleteReview', () => {
        if (typeof vm.syncMyNote === 'function') {
          vm.syncMyNote({ bookmark: 'sync', review: 'sync' });
        }
      });
      panel.$on('sendReview', () => {
        if (typeof vm.syncMyNote === 'function') {
          vm.syncMyNote({ bookmark: '', review: 'append' });
        }
      });

      panel.$mount();
      const host = document.querySelector('.wr_float_panel_container') || document.body;
      host.appendChild(panel.$el);
      this.nativePanel = panel;
      return panel;
    }

    async openThoughtsForRange(start, end, clickEvent) {
      const vm = this.vm;
      if (this.disposed || !vm || vm._isDestroyed) return;
      const chapterUid = this.getChapterUid();
      if (chapterUid == null) return;

      const panel = this.ensureNativeReviewPanel();

      const contentObjs = this.getContentObjsCached();
      const subObjs = vm.findObjsInOffsetRange(contentObjs, start, end);
      if (!subObjs || !subObjs.length) return;

      // ScrollReader 的 ContentObj 默认未携带 chapterUid，补齐后原生加载更多/写想法/删除均可无缝工作
      for (let i = 0; i < subObjs.length; i++) {
        if (subObjs[i] && subObjs[i].chapterUid == null) {
          subObjs[i].chapterUid = chapterUid;
        }
      }

      if (typeof vm.clearSelection === 'function') vm.clearSelection();
      if (typeof vm.highLightObjs === 'function') vm.highLightObjs(subObjs);

      // 计算相对于视口 (100vw x 100vh fixed container) 的锚点坐标 beaconRect
      const containerEl = vm.$refs && vm.$refs.renderTargetContainer;
      const containerBox = containerEl
        ? containerEl.getBoundingClientRect()
        : { left: 0, top: 0 };
      const rawRects = vm.getRectsByContentObjs(subObjs) || [];

      let chosenRect = rawRects[0];
      if (clickEvent && rawRects.length > 1) {
        const localY = clickEvent.clientY - containerBox.top;
        let bestDist = Infinity;
        for (const r of rawRects) {
          const centerY = r.y + r.h / 2;
          const d = Math.abs(centerY - localY);
          if (d < bestDist) {
            bestDist = d;
            chosenRect = r;
          }
        }
      }

      const vpX = chosenRect
        ? containerBox.left + chosenRect.x
        : (clickEvent ? clickEvent.clientX - 20 : window.innerWidth / 2 - 20);
      const vpY = chosenRect
        ? Math.max(36, Math.min(window.innerHeight - 56, containerBox.top + chosenRect.y))
        : (clickEvent ? clickEvent.clientY - 12 : window.innerHeight / 2 - 12);
      const vpW = chosenRect ? chosenRect.w : 40;
      const vpH = chosenRect ? chosenRect.h : 24;
      const viewportRect = {
        x: vpX,
        y: vpY,
        w: vpW,
        h: vpH,
        left: vpX,
        top: vpY,
        width: vpW,
        height: vpH,
        right: vpX + vpW,
        bottom: vpY + vpH,
      };

      this.cancelPendingClick();
      const reqToken = this.clickToken;
      const controller = new AbortController();
      this.clickAbortController = controller;
      const rangeStr = `${start}-${end}`;
      this.toastTimer = setTimeout(() => {
        if (typeof vm.$toast !== 'function') return;
        this.toastVisible = true;
        vm.$toast('加载想法中...', CLICK_TIMEOUT_MS);
      }, 450);

      try {
        let data = null;
        if (this.ensureStoreModule()) {
          data = await withTimeout(
            vm.$store.dispatch('ACTION_SYNC_BOOK_UNDERLINE_REVIEWS', {
              bookId: vm.bookId,
              chapterUid,
              range: rangeStr,
            }),
            CLICK_TIMEOUT_MS,
            controller
          );
        } else {
          data = await withTimeout(
            this.fetchReviewsFallback(vm.bookId, chapterUid, rangeStr, controller.signal),
            CLICK_TIMEOUT_MS,
            controller
          );
        }

        if (reqToken !== this.clickToken) return;
        this.clearLoadingToast();

        // 合并当前用户自己在该划线区间内的想法
        const clickedRange = { start, end };
        const userThoughtsList =
          (vm.$store.state.bookReviewNew &&
            vm.$store.state.bookReviewNew.userThoughts &&
            vm.$store.state.bookReviewNew.userThoughts.list) ||
          [];
        const myMatched = userThoughtsList.filter((entry) => {
          const rev = entry && entry.review;
          if (!rev || Number(rev.chapterUid) !== Number(chapterUid)) return false;
          const r = parseRangeStr(rev.range);
          return r && (rangeContains(clickedRange, r) || rangesOverlap(clickedRange, r));
        });

        const publicReviews = Array.isArray(data && data.pageReviews) ? data.pageReviews : [];
        const seenIds = new Set();
        const merged = [];
        for (const item of [...myMatched, ...publicReviews]) {
          const rid = (item && item.reviewId) || (item && item.review && item.review.reviewId);
          if (rid && seenIds.has(rid)) continue;
          if (rid) seenIds.add(rid);
          merged.push(item);
        }

        if (panel) {
          panel.show({
            reviewList: merged,
            objs: subObjs,
            rects: [viewportRect],
            maxIdx: (data && data.maxIdx) || publicReviews.length,
            hasMore: (data && data.hasMore) || 0,
            range: (data && data.range) || rangeStr,
            totalCount: (data && data.totalCount) || merged.length,
            onSendReviewSucc: () => {
              if (typeof vm.syncMyNote === 'function') {
                vm.syncMyNote({ bookmark: '', review: 'append' });
              }
              this.syncUserThoughts();
            },
          });
        } else {
          showFallbackThoughtsDrawer({
            reviews: merged,
            totalCount: (data && data.totalCount) || merged.length,
            excerpt: subObjs.map((o) => (o && o.text) || '').join(''),
            onClose: () => this.clearNativeHighlight(),
          });
        }
      } catch (err) {
        // 已被新的点击或换章取代，界面状态由后者负责
        if (reqToken !== this.clickToken) return;
        debugLog('openThoughtsForRange:error', err);
        this.clearLoadingToast();
        this.clearNativeHighlight();
        if (typeof vm.$toast === 'function') {
          vm.$toast(err && err.name === 'TimeoutError'
            ? '加载书友想法超时，请稍后重试'
            : '加载书友想法失败，请稍后重试');
        }
      } finally {
        if (reqToken === this.clickToken) this.clickAbortController = null;
      }
    }

    dispose() {
      this.disposed = true;
      this.cancelPendingSync();
      this.cancelPendingClick();
      cancelIdle(this.syncIdleHandle);
      cancelIdle(this.panelWarmupHandle);
      this.syncIdleHandle = null;
      this.panelWarmupHandle = null;
      if (this.renderRafId) {
        cancelAnimationFrame(this.renderRafId);
        this.renderRafId = 0;
      }
      this.groupNodesMap.clear();
      this.hoveredGroupId = null;
      this.invalidateGeometryCache();
      for (const stop of this.unwatchers) {
        try { stop(); } catch (_) { /* ignore */ }
      }
      this.unwatchers = [];
      if (this.layerEl && this.layerEl.isConnected) {
        this.layerEl.remove();
      }
      this.destroyNativePanel();
    }
  }

  // 兜底轻量想法面板（仅当未在 document-start 捕获到原生组件时自动启用）
  let fallbackDrawerEl = null;
  let fallbackBackdropEl = null;
  let activeFallbackClose = null;

  function closeFallbackThoughtsDrawer() {
    if (typeof activeFallbackClose === 'function') {
      activeFallbackClose();
      return;
    }
    if (fallbackDrawerEl) fallbackDrawerEl.remove();
    if (fallbackBackdropEl) fallbackBackdropEl.remove();
    fallbackDrawerEl = null;
    fallbackBackdropEl = null;
  }

  function showFallbackThoughtsDrawer({ reviews, totalCount, excerpt, onClose }) {
    closeFallbackThoughtsDrawer();

    const closeAll = () => {
      if (fallbackDrawerEl) fallbackDrawerEl.remove();
      if (fallbackBackdropEl) fallbackBackdropEl.remove();
      fallbackDrawerEl = null;
      fallbackBackdropEl = null;
      activeFallbackClose = null;
      if (typeof onClose === 'function') onClose();
    };
    activeFallbackClose = closeAll;

    fallbackBackdropEl = document.createElement('div');
    fallbackBackdropEl.className = 'wrp-settings-backdrop wrp-visible';
    fallbackBackdropEl.addEventListener('click', closeAll);

    const drawer = document.createElement('div');
    drawer.className = 'wrp-fallback-drawer';
    drawer.setAttribute('role', 'dialog');
    drawer.setAttribute('aria-label', '热门想法');
    drawer.setAttribute('data-wr-ignore', '1');
    ['mousedown', 'mouseup', 'click', 'wheel'].forEach((evt) =>
      drawer.addEventListener(evt, (e) => e.stopPropagation())
    );

    const head = document.createElement('div');
    head.className = 'wrp-fb-head';
    const titleSpan = document.createElement('span');
    titleSpan.textContent = `热门想法 (${totalCount || reviews.length})`;
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'wrp-close-btn';
    closeBtn.setAttribute('aria-label', '关闭');
    closeBtn.textContent = '×';
    closeBtn.addEventListener('click', closeAll);
    head.appendChild(titleSpan);
    head.appendChild(closeBtn);

    const list = document.createElement('div');
    list.className = 'wrp-fb-list';

    if (excerpt) {
      const quote = document.createElement('div');
      quote.style.cssText =
        'font-size:12px;opacity:0.72;padding:6px 10px;border-left:3px solid var(--wrp-accent,#1b88ee);margin-bottom:2px;';
      quote.textContent = excerpt.length > 90 ? excerpt.slice(0, 90) + '…' : excerpt;
      list.appendChild(quote);
    }

    if (!reviews || !reviews.length) {
      const empty = document.createElement('div');
      empty.style.cssText = 'padding:28px 0;text-align:center;opacity:0.65;';
      empty.textContent = '暂无公开书友想法';
      list.appendChild(empty);
    } else {
      for (const entry of reviews) {
        const rev = (entry && entry.review) || entry || {};
        const authorName = (rev.author && rev.author.name) || '微信读书书友';
        const likes = (entry && entry.likesCount) || rev.likesCount || 0;

        const card = document.createElement('div');
        card.className = 'wrp-fb-card';

        const meta = document.createElement('div');
        meta.className = 'wrp-fb-meta';
        const nameEl = document.createElement('span');
        nameEl.style.fontWeight = '600';
        nameEl.textContent = authorName;
        const likeEl = document.createElement('span');
        likeEl.textContent = likes > 0 ? `♥ ${likes}` : '';
        meta.appendChild(nameEl);
        meta.appendChild(likeEl);

        const body = document.createElement('div');
        body.className = 'wrp-fb-content';
        body.textContent = rev.content || '';

        card.appendChild(meta);
        card.appendChild(body);
        list.appendChild(card);
      }
    }

    drawer.appendChild(head);
    drawer.appendChild(list);
    document.body.appendChild(fallbackBackdropEl);
    document.body.appendChild(drawer);
    fallbackDrawerEl = drawer;
  }

  // ==================== 8. 原生风格控制按钮与可视化设置面板 UI ====================
  let controlBtnEl = null;
  let badgeEl = null;
  let panelEl = null;
  let backdropEl = null;
  let currentThoughtCount = 0;

  function updateThoughtCountBadge(count) {
    currentThoughtCount = count || 0;
    const isHorizontal = horizontalReaderLive.length > 0;
    if (badgeEl) {
      if (settings.scrollThoughtsEnabled && currentThoughtCount > 0 && !isHorizontal) {
        badgeEl.textContent = currentThoughtCount > 99 ? '99+' : String(currentThoughtCount);
        badgeEl.style.display = 'block';
      } else {
        badgeEl.style.display = 'none';
      }
    }
    const statusPill = panelEl && panelEl.querySelector('#wrp-thought-status-pill');
    if (statusPill) {
      if (!settings.scrollThoughtsEnabled) {
        statusPill.textContent = '已关闭';
      } else if (isHorizontal) {
        statusPill.textContent = '双栏原生生效中';
      } else {
        const modeTag = nativePanelOptions
          ? '原生面板'
          : (scannedFactoryIds.size > 0 && !panelModuleIds.size && !rawPanelScriptIdCache ? '兼容面板' : '');
        statusPill.textContent = modeTag
          ? `${modeTag} · 本章 ${currentThoughtCount} 处想法`
          : `本章 ${currentThoughtCount} 处想法`;
      }
    }
  }

  function positionPanelNearButton() {
    if (!panelEl || !controlBtnEl) return;
    const rect = controlBtnEl.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) return;
    let panelWidth = panelEl.offsetWidth;
    let panelHeight = panelEl.offsetHeight;
    if (!panelWidth || !panelHeight) {
      const previousVisibility = panelEl.style.visibility;
      const previousDisplay = panelEl.style.display;
      panelEl.style.visibility = 'hidden';
      panelEl.style.display = 'block';
      panelWidth = panelEl.offsetWidth;
      panelHeight = panelEl.offsetHeight;
      panelEl.style.display = previousDisplay;
      panelEl.style.visibility = previousVisibility;
    }
    panelWidth = panelWidth || Math.min(356, Math.max(0, window.innerWidth - 28));
    panelHeight = panelHeight || Math.max(0, window.innerHeight - 88);
    const rightSpace = window.innerWidth - rect.left + 14;
    const bottomSpace = Math.max(14, window.innerHeight - rect.bottom);
    const maxRight = Math.max(14, window.innerWidth - panelWidth - 14);
    const maxBottom = Math.max(14, window.innerHeight - panelHeight - 14);
    panelEl.style.right = `${Math.min(maxRight, Math.max(14, rightSpace))}px`;
    panelEl.style.bottom = `${Math.min(maxBottom, Math.max(14, bottomSpace))}px`;
  }

  function toggleSettingsPanel(forceState) {
    if (!isOnReaderRoute && forceState !== false) return;
    if (forceState === false && !panelEl) return;
    ensureSettingsPanelDom();
    const open = typeof forceState === 'boolean'
      ? forceState
      : !panelEl.classList.contains('wrp-visible');
    if (open) {
      syncPanelControlsState();
      positionPanelNearButton();
      panelEl.classList.add('wrp-visible');
      backdropEl.classList.add('wrp-visible');
      if (controlBtnEl) {
        controlBtnEl.classList.add('wrp-open');
        controlBtnEl.setAttribute('aria-expanded', 'true');
      }
      const closeBtn = panelEl.querySelector('#wrp-close-btn');
      if (closeBtn && typeof closeBtn.focus === 'function') {
        try { closeBtn.focus({ preventScroll: true }); } catch (_) { /* ignore */ }
      }
    } else {
      const hadFocusInside = Boolean(panelEl && panelEl.contains(document.activeElement));
      panelEl.classList.remove('wrp-visible');
      backdropEl.classList.remove('wrp-visible');
      if (controlBtnEl) {
        controlBtnEl.classList.remove('wrp-open');
        controlBtnEl.setAttribute('aria-expanded', 'false');
        if (hadFocusInside && controlBtnEl.isConnected && typeof controlBtnEl.focus === 'function') {
          try { controlBtnEl.focus({ preventScroll: true }); } catch (_) { /* ignore */ }
        }
      }
    }
  }

  function syncPanelControlsState() {
    if (!panelEl) return;
    const isHorizontal = horizontalReaderLive.length > 0;

    // 主题卡片激活态与无障碍状态
    panelEl.querySelectorAll('[data-theme-id]').forEach((btn) => {
      const active = btn.dataset.themeId === settings.themeId;
      btn.classList.toggle('wrp-active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });

    // 自定义颜色值同步
    const active = getActiveColors() || { bg: settings.customBg, text: settings.customText };
    const bgHex = settings.themeId === 'custom' ? settings.customBg : active.bg;
    const fgHex = settings.themeId === 'custom' ? settings.customText : active.text;

    const bgPicker = panelEl.querySelector('#wrp-bg-picker');
    const bgInput = panelEl.querySelector('#wrp-bg-hex');
    const fgPicker = panelEl.querySelector('#wrp-fg-picker');
    const fgInput = panelEl.querySelector('#wrp-fg-hex');
    if (bgPicker && bgHex) bgPicker.value = normalizeHex(bgHex, '#F3EAD8');
    if (bgInput && bgHex) bgInput.value = normalizeHex(bgHex, '#F3EAD8');
    if (fgPicker && fgHex) fgPicker.value = normalizeHex(fgHex, '#2A231B');
    if (fgInput && fgHex) fgInput.value = normalizeHex(fgHex, '#2A231B');

    // 按钮融合层次模式
    panelEl.querySelectorAll('[data-blend-mode]').forEach((btn) => {
      const activeBlend = btn.dataset.blendMode === settings.buttonBlendMode;
      btn.classList.toggle('wrp-active', activeBlend);
      btn.setAttribute('aria-pressed', activeBlend ? 'true' : 'false');
    });

    // 保留原书彩色：「原生默认」不改写文字颜色，本来就是原书配色，此时开关不起作用
    const bookColorsToggle = panelEl.querySelector('#wrp-book-colors-toggle');
    const bookColorsHint = panelEl.querySelector('#wrp-book-colors-hint');
    const isNativeTheme = settings.themeId === 'default';
    if (bookColorsToggle) {
      bookColorsToggle.checked = settings.keepBookColors;
      bookColorsToggle.disabled = isNativeTheme;
      bookColorsToggle.parentElement.classList.toggle('wrp-disabled-box', isNativeTheme);
    }
    if (bookColorsHint) {
      bookColorsHint.textContent = isNativeTheme
        ? '「原生默认」主题下始终显示原书颜色'
        : '保留标题等彩色文字，看不清时自动调整明暗';
    }

    // 宽度预设与自定义输入
    const widthSection = panelEl.querySelector('#wrp-width-box');
    const widthModeHint = panelEl.querySelector('#wrp-width-mode-hint');
    if (widthSection) {
      widthSection.classList.toggle('wrp-disabled-box', isHorizontal);
    }
    if (widthModeHint) {
      widthModeHint.textContent = isHorizontal ? '双栏翻页模式下不生效' : `当前: ${getTargetScrollWidthCss()}`;
    }

    panelEl.querySelectorAll('[data-width-preset]').forEach((btn) => {
      const activeWidth = btn.dataset.widthPreset === settings.widthMode;
      btn.classList.toggle('wrp-active', activeWidth);
      btn.setAttribute('aria-pressed', activeWidth ? 'true' : 'false');
    });

    const numInput = panelEl.querySelector('#wrp-width-num');
    const unitSelect = panelEl.querySelector('#wrp-width-unit');
    const slider = panelEl.querySelector('#wrp-width-slider');
    if (unitSelect) unitSelect.value = settings.customWidthUnit;
    if (numInput) numInput.value = settings.customWidthVal;
    if (slider) {
      if (settings.customWidthUnit === '%') {
        slider.min = '45';
        slider.max = '96';
        slider.step = '1';
      } else {
        slider.min = '680';
        slider.max = '1800';
        slider.step = '20';
      }
      slider.value = String(settings.customWidthVal);
    }

    // 书友想法开关与虚线浓度
    const thoughtToggle = panelEl.querySelector('#wrp-thoughts-toggle');
    if (thoughtToggle) thoughtToggle.checked = Boolean(settings.scrollThoughtsEnabled);
    const opacitySlider = panelEl.querySelector('#wrp-thought-opacity');
    const opacityVal = panelEl.querySelector('#wrp-thought-opacity-val');
    if (opacitySlider) opacitySlider.value = String(Math.round((settings.thoughtLineOpacity || 0.58) * 100));
    if (opacityVal) opacityVal.textContent = `${Math.round((settings.thoughtLineOpacity || 0.58) * 100)}%`;

    updateThoughtCountBadge(currentThoughtCount);
  }

  function ensureSettingsPanelDom() {
    if (panelEl && panelEl.isConnected) return;

    backdropEl = document.createElement('div');
    backdropEl.className = 'wrp-settings-backdrop';
    backdropEl.addEventListener('click', () => toggleSettingsPanel(false));

    panelEl = document.createElement('div');
    panelEl.className = 'wrp-settings-panel';
    panelEl.setAttribute('role', 'dialog');
    panelEl.setAttribute('aria-modal', 'false');
    panelEl.setAttribute('aria-label', '阅读样式与书友想法设置');
    panelEl.setAttribute('data-wr-ignore', '1');

    const themeChipsHtml = [
      ...THEME_PRESETS.map((t) => {
        const bgStyle = t.previewBg ? `background:${t.previewBg}` : `background:${t.bg}`;
        const fgColor = t.previewText || t.text;
        return `
          <button type="button" class="wrp-theme-chip" data-theme-id="${t.id}" title="${t.desc}">
            <span class="wrp-swatch" style="${bgStyle};color:${fgColor}">文</span>
            <span class="wrp-chip-name">${t.name}</span>
          </button>
        `;
      }),
      `
        <button type="button" class="wrp-theme-chip" data-theme-id="custom" title="自由设置背景色与文字色">
          <span class="wrp-swatch" style="background:conic-gradient(#f5efe0,#dcead6,#d8e6f3,#23272e,#f5efe0);color:#222">自</span>
          <span class="wrp-chip-name">自定义</span>
        </button>
      `,
    ].join('');

    const widthBtnsHtml = WIDTH_PRESETS.map(
      (w) => `
        <button type="button" class="wrp-width-btn" data-width-preset="${w.id}">
          <span>${w.label}</span>
          <span class="wrp-width-sub">${w.tag}</span>
        </button>
      `
    ).join('');

    panelEl.innerHTML = `
      <div class="wrp-header">
        <div class="wrp-title">
          <span>阅读样式与书友想法设置</span>
        </div>
        <button type="button" class="wrp-close-btn" id="wrp-close-btn" title="关闭 (Esc)" aria-label="关闭">×</button>
      </div>

      <div class="wrp-section">
        <div class="wrp-section-label">
          <span>背景与文本配色</span>
          <span style="font-weight:400;font-size:11px;opacity:0.75">功能按钮自动同色系融合</span>
        </div>
        <div class="wrp-theme-grid">${themeChipsHtml}</div>

        <div class="wrp-custom-colors">
          <div class="wrp-color-row">
            <span>自定义背景 / 文本</span>
            <div class="wrp-color-pair">
              <input type="color" class="wrp-color-picker" id="wrp-bg-picker" title="选择背景色" aria-label="选择背景色">
              <input type="text" class="wrp-hex-input" id="wrp-bg-hex" maxlength="7" placeholder="#F3EAD8" aria-label="背景色 HEX 值">
              <input type="color" class="wrp-color-picker" id="wrp-fg-picker" title="选择文本色" aria-label="选择文本色">
              <input type="text" class="wrp-hex-input" id="wrp-fg-hex" maxlength="7" placeholder="#2A231B" aria-label="文本色 HEX 值">
            </div>
          </div>
          <div class="wrp-color-row">
            <span>功能按钮融合风格</span>
            <div class="wrp-seg-row" style="width:184px">
              <button type="button" class="wrp-seg-btn" data-blend-mode="tinted">同色微浮雕</button>
              <button type="button" class="wrp-seg-btn" data-blend-mode="flat">一体无边界</button>
            </div>
          </div>
          <div class="wrp-color-row" id="wrp-book-colors-row">
            <div>
              <div>保留原书彩色</div>
              <div class="wrp-hint" id="wrp-book-colors-hint" style="margin-top:2px"></div>
            </div>
            <label class="wrp-toggle">
              <input type="checkbox" id="wrp-book-colors-toggle" aria-label="保留原书彩色" aria-describedby="wrp-book-colors-hint">
              <span class="wrp-toggle-track"></span>
            </label>
          </div>
        </div>
      </div>

      <div class="wrp-section">
        <div class="wrp-section-label">
          <span>滚动模式显示宽度</span>
          <span id="wrp-width-mode-hint" style="font-weight:500;color:var(--wrp-accent,#1b88ee)"></span>
        </div>
        <div id="wrp-width-box">
          <div class="wrp-width-grid">${widthBtnsHtml}</div>
          <div class="wrp-custom-width-row" style="margin-bottom:6px">
            <input type="range" class="wrp-width-slider" id="wrp-width-slider" min="680" max="1800" step="20" aria-label="滚动模式宽度滑块">
          </div>
          <div class="wrp-custom-width-row">
            <span style="font-size:12px;opacity:0.85">自定义:</span>
            <input type="number" class="wrp-num-input" id="wrp-width-num" min="40" max="2400" aria-label="自定义宽度数值">
            <select class="wrp-unit-select" id="wrp-width-unit" aria-label="宽度单位">
              <option value="px">px</option>
              <option value="%">%</option>
            </select>
            <button type="button" class="wrp-apply-btn" id="wrp-width-apply">应用宽度</button>
          </div>
        </div>
      </div>

      <div class="wrp-section">
        <div class="wrp-section-label">
          <span>滚动模式书友想法</span>
          <span class="wrp-status-pill" id="wrp-thought-status-pill">检测中</span>
        </div>
        <div class="wrp-switch-row">
          <div>
            <div style="font-weight:500">加载并显示书友想法划线</div>
            <div class="wrp-hint" style="margin-top:2px">点击正文虚线即可弹出原生想法面板查看/点赞/评论</div>
          </div>
          <label class="wrp-toggle">
            <input type="checkbox" id="wrp-thoughts-toggle" aria-label="加载并显示书友想法划线">
            <span class="wrp-toggle-track"></span>
          </label>
        </div>
        <div class="wrp-custom-width-row" style="margin-top:8px;padding:0 4px">
          <span style="font-size:12px;opacity:0.82">想法虚线浓度</span>
          <input type="range" class="wrp-width-slider" id="wrp-thought-opacity" min="20" max="95" step="5" aria-label="想法虚线浓度">
          <span id="wrp-thought-opacity-val" style="font-size:11.5px;width:34px;text-align:right">58%</span>
        </div>
      </div>
    `;

    document.body.appendChild(backdropEl);
    document.body.appendChild(panelEl);

    // 阻止面板内事件冒泡触发微信读书全局点击收起或快捷键翻页，但保留 Esc 快捷关闭
    ['mousedown', 'mouseup', 'click'].forEach((evtName) => {
      panelEl.addEventListener(evtName, (e) => e.stopPropagation());
    });
    panelEl.addEventListener('keydown', (e) => {
      e.stopPropagation();
      // 打开面板后焦点就在面板内，事件又不再冒泡到 window，因此快捷键关闭要在这里处理
      if (e.key === 'Escape' || (isToggleShortcut(e) && !isEditableTarget(e.target))) {
        e.preventDefault();
        toggleSettingsPanel(false);
      }
    });

    panelEl.querySelector('#wrp-close-btn').addEventListener('click', () => toggleSettingsPanel(false));

    const themeButtons = Array.from(panelEl.querySelectorAll('[data-theme-id]'));

    // 1) 主题切换事件
    themeButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        // 只切换主题，不改动用户保存的自定义配色
        settings.themeId = btn.dataset.themeId;
        saveSettings({ immediate: true });
        applyThemeAndWidthVars({ redrawCanvas: true, relayoutWidth: false });
        syncPanelControlsState();
      });
    });

    const bgPicker = panelEl.querySelector('#wrp-bg-picker');
    const bgHexInput = panelEl.querySelector('#wrp-bg-hex');
    const fgPicker = panelEl.querySelector('#wrp-fg-picker');
    const fgHexInput = panelEl.querySelector('#wrp-fg-hex');

    // 自定义颜色选择器按帧合并（rAF 节流）+ 防抖落盘，消除 60Hz 拖拽卡顿
    let colorRafId = 0;
    let pendingBg = null;
    let pendingFg = null;

    const flushCustomColorPair = (immediateSave) => {
      // 以当前正在显示的配色为起点：在预设上只改其中一色时，另一色沿用该预设
      const base = getActiveColors() || { bg: settings.customBg, text: settings.customText };
      settings.customBg = normalizeHex(pendingBg || base.bg, base.bg);
      settings.customText = normalizeHex(pendingFg || base.text, base.text);
      pendingBg = null;
      pendingFg = null;
      const leavingNativeTheme = settings.themeId === 'default';
      settings.themeId = 'custom';
      bgHexInput.value = settings.customBg;
      fgHexInput.value = settings.customText;
      bgPicker.value = settings.customBg;
      fgPicker.value = settings.customText;
      for (let i = 0; i < themeButtons.length; i++) {
        const isCustom = themeButtons[i].dataset.themeId === 'custom';
        themeButtons[i].classList.toggle('wrp-active', isCustom);
        themeButtons[i].setAttribute('aria-pressed', isCustom ? 'true' : 'false');
      }
      saveSettings({ immediate: Boolean(immediateSave) });
      applyThemeAndWidthVars({ redrawCanvas: true, relayoutWidth: false });
      if (leavingNativeTheme) syncPanelControlsState();
    };

    flushPendingColorInput = () => {
      if (colorRafId) {
        cancelAnimationFrame(colorRafId);
        colorRafId = 0;
      }
      if (pendingBg || pendingFg) flushCustomColorPair(true);
    };

    const scheduleCustomColorPair = (newBg, newFg) => {
      if (newBg) pendingBg = newBg;
      if (newFg) pendingFg = newFg;
      if (colorRafId) return;
      colorRafId = requestAnimationFrame(() => {
        colorRafId = 0;
        flushCustomColorPair(false);
      });
    };

    bgPicker.addEventListener('input', () => scheduleCustomColorPair(bgPicker.value, null));
    fgPicker.addEventListener('input', () => scheduleCustomColorPair(null, fgPicker.value));
    bgPicker.addEventListener('change', () => {
      if (flushPendingColorInput) flushPendingColorInput();
      else saveSettings({ immediate: true });
    });
    fgPicker.addEventListener('change', () => {
      if (flushPendingColorInput) flushPendingColorInput();
      else saveSettings({ immediate: true });
    });
    bgHexInput.addEventListener('change', () => {
      if (/^#[0-9a-fA-F]{3}([0-9a-fA-F]{3})?$/.test(bgHexInput.value.trim())) {
        pendingBg = bgHexInput.value.trim();
        flushCustomColorPair(true);
      } else {
        syncPanelControlsState();
      }
    });
    fgHexInput.addEventListener('change', () => {
      if (/^#[0-9a-fA-F]{3}([0-9a-fA-F]{3})?$/.test(fgHexInput.value.trim())) {
        pendingFg = fgHexInput.value.trim();
        flushCustomColorPair(true);
      } else {
        syncPanelControlsState();
      }
    });

    // 按钮融合模式切换
    panelEl.querySelectorAll('[data-blend-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        settings.buttonBlendMode = btn.dataset.blendMode;
        // 融合风格依赖自定义主题；从「原生默认」切入时文字色也会变，需要一并重绘画布
        const themeChanged = settings.themeId === 'default';
        if (themeChanged) settings.themeId = 'parchment';
        saveSettings({ immediate: true });
        applyThemeAndWidthVars({ redrawCanvas: themeChanged, relayoutWidth: false });
        syncPanelControlsState();
      });
    });

    const bookColorsToggle = panelEl.querySelector('#wrp-book-colors-toggle');
    bookColorsToggle.addEventListener('change', () => {
      settings.keepBookColors = bookColorsToggle.checked;
      saveSettings({ immediate: true });
      applyThemeAndWidthVars({ redrawCanvas: true, relayoutWidth: false });
    });

    // 2) 滚动宽度档位与自定义事件
    panelEl.querySelectorAll('[data-width-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const val = btn.dataset.widthPreset;
        settings.widthMode = val;
        if (val.endsWith('%')) {
          settings.customWidthUnit = '%';
          settings.customWidthVal = parseInt(val, 10);
        } else {
          settings.customWidthUnit = 'px';
          settings.customWidthVal = parseInt(val, 10);
        }
        saveSettings({ immediate: true });
        applyThemeAndWidthVars({ redrawCanvas: false, relayoutWidth: true });
        syncPanelControlsState();
      });
    });

    const widthNum = panelEl.querySelector('#wrp-width-num');
    const widthUnit = panelEl.querySelector('#wrp-width-unit');
    const widthSlider = panelEl.querySelector('#wrp-width-slider');
    const widthApply = panelEl.querySelector('#wrp-width-apply');

    const commitCustomWidth = () => {
      const unit = widthUnit.value === '%' ? '%' : 'px';
      // 输入为空或无效时沿用当前值，而不是跳到最小宽度
      const current = unit === settings.customWidthUnit ? settings.customWidthVal : undefined;
      settings.customWidthVal = clampCustomWidth(widthNum.value, unit, current);
      settings.customWidthUnit = unit;
      settings.widthMode = 'custom';
      saveSettings({ immediate: true });
      applyThemeAndWidthVars({ redrawCanvas: false, relayoutWidth: true });
      syncPanelControlsState();
    };

    widthUnit.addEventListener('change', () => {
      if (widthUnit.value === '%' && Number(widthNum.value) > 96) {
        widthNum.value = '82';
      } else if (widthUnit.value === 'px' && Number(widthNum.value) < 400) {
        widthNum.value = '1240';
      }
      commitCustomWidth();
    });

    widthSlider.addEventListener('input', () => {
      widthNum.value = widthSlider.value;
    });
    widthSlider.addEventListener('change', () => {
      widthNum.value = widthSlider.value;
      commitCustomWidth();
    });
    widthApply.addEventListener('click', commitCustomWidth);
    widthNum.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') commitCustomWidth();
    });

    // 3) 滚动模式书友想法开关与虚线浓度（单变量按帧更新，零全量配色重算）
    const thoughtToggle = panelEl.querySelector('#wrp-thoughts-toggle');
    thoughtToggle.addEventListener('change', () => {
      settings.scrollThoughtsEnabled = thoughtToggle.checked;
      saveSettings({ immediate: true });
      scanExistingDomForVueInstances();
      for (const ctrl of scrollControllers.values()) {
        ctrl.trySyncChapterThoughts();
      }
      syncPanelControlsState();
    });

    const opacitySlider = panelEl.querySelector('#wrp-thought-opacity');
    const opacityVal = panelEl.querySelector('#wrp-thought-opacity-val');
    let opacityRafId = 0;
    opacitySlider.addEventListener('input', () => {
      const pct = Math.max(20, Math.min(95, Number(opacitySlider.value) || 58));
      opacityVal.textContent = `${pct}%`;
      settings.thoughtLineOpacity = Number((pct / 100).toFixed(2));
      saveSettings();
      if (opacityRafId) return;
      opacityRafId = requestAnimationFrame(() => {
        opacityRafId = 0;
        if (isOnReaderRoute) setRootCssVar('--wrp-thought-line', getThoughtLineColor());
      });
    });
    opacitySlider.addEventListener('change', () => saveSettings({ immediate: true }));
  }

  function mountReaderControlButton() {
    if (!isOnReaderRoute) return;
    const controlsBar = document.querySelector('.readerControls');
    if (!controlsBar) return;
    if (controlBtnEl && controlBtnEl.parentElement === controlsBar) return;

    if (controlBtnEl && controlBtnEl.isConnected) {
      controlBtnEl.remove();
    }

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'readerControls_item wrp-control-btn';
    btn.title = '阅读样式与书友想法设置 (Alt+W / Option+W)';
    btn.setAttribute('aria-label', '阅读样式与书友想法设置');
    btn.setAttribute('aria-haspopup', 'dialog');
    btn.setAttribute('aria-expanded', 'false');
    btn.setAttribute('data-wr-ignore', '1');
    btn.innerHTML = `
      <svg viewBox="0 0 24 24" fill="none" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <circle cx="13.5" cy="6.5" r=".6" fill="currentColor"/>
        <circle cx="17.5" cy="10.5" r=".6" fill="currentColor"/>
        <circle cx="8.5" cy="7.5" r=".6" fill="currentColor"/>
        <circle cx="6.5" cy="12.5" r=".6" fill="currentColor"/>
        <path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.93 0 1.65-.75 1.65-1.69 0-.44-.18-.84-.44-1.13-.29-.29-.44-.65-.44-1.12a1.64 1.64 0 0 1 1.67-1.67h1.99c3.05 0 5.56-2.5 5.56-5.55C21.97 5.95 17.46 2 12 2z"/>
      </svg>
      <span class="wrp-thought-badge" style="display:none">0</span>
    `;
    badgeEl = btn.querySelector('.wrp-thought-badge');
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      toggleSettingsPanel();
    });

    // 插入在悬浮按钮栏末尾（日/夜切换按钮旁），与微信读书原生控制项完全融为一体
    controlsBar.appendChild(btn);
    controlBtnEl = btn;
    updateThoughtCountBadge(currentThoughtCount);
  }

  // ==================== 9. SPA 路由监听、DOM 生命周期、跨平台快捷键与多标签页同步 ====================
  let bodyClassObserver = null;
  let treeObserver = null;
  let observersConnected = false;
  let domCheckRaf = 0;
  let domReadyDone = false;

  // 兼容 Windows/Linux Alt+W 与 macOS Option+W（后者 e.key 为特殊字符，需看 e.code）
  function isToggleShortcut(e) {
    return e.altKey && !e.ctrlKey && !e.metaKey && !e.isComposing &&
      (e.code === 'KeyW' || e.key === 'w' || e.key === 'W');
  }

  const NON_TEXT_INPUT_TYPES = new Set(['range', 'checkbox', 'radio', 'color', 'button', 'submit', 'reset']);

  function isEditableTarget(target) {
    if (!target || typeof target !== 'object') return false;
    const tag = target.tagName;
    if (tag === 'INPUT') return !NON_TEXT_INPUT_TYPES.has(target.type);
    if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
    if (target.isContentEditable) return true;
    if (typeof target.closest === 'function' && target.closest('[contenteditable="true"], .ck-content')) {
      return true;
    }
    return false;
  }

  function scheduleReaderDomCheck() {
    if (!isOnReaderRoute || domCheckRaf) return;
    domCheckRaf = requestAnimationFrame(() => {
      domCheckRaf = 0;
      if (!isOnReaderRoute) return;
      syncReadingModeAttr();
      if (!controlBtnEl || !controlBtnEl.isConnected) {
        mountReaderControlButton();
      }
      for (const vm of [...readerVms]) {
        if (vm._isDestroyed) onVueComponentDestroy(vm);
      }
      if (readerVms.size === 0) {
        scanExistingDomForVueInstances();
      }
    });
  }

  const readerShellSelectors = '.readerControls, .readerContent, .app_content, .wr_horizontalReader, .renderTargetContainer';

  function isOwnNode(node) {
    return node.nodeType === 1 && /(?:^|\s)wrp-/.test(node.getAttribute('class') || '');
  }

  function isReaderShellNode(node) {
    if (node.nodeType !== 1 || isOwnNode(node)) return false;
    if (node.matches(readerShellSelectors)) return true;
    return node.firstElementChild !== null && node.querySelector(readerShellSelectors) !== null;
  }

  function hasReaderShellNode(nodes) {
    for (let i = 0; i < nodes.length; i++) {
      if (isReaderShellNode(nodes[i])) return true;
    }
    return false;
  }

  function shouldCheckReaderMutations(records) {
    if (!controlBtnEl || !controlBtnEl.isConnected) return true;
    const waitingForVm = readerVms.size === 0;
    for (let i = 0; i < records.length; i++) {
      const record = records[i];
      // 划线层一次会插入数百个节点，都是脚本自己的变更，直接跳过
      if (isOwnNode(record.target)) continue;
      if (hasReaderShellNode(record.addedNodes) || hasReaderShellNode(record.removedNodes)) return true;
      if (waitingForVm && isReaderShellNode(record.target)) return true;
    }
    return false;
  }

  function connectReaderObservers() {
    if (observersConnected || !isOnReaderRoute) return;
    if (!bodyClassObserver) {
      bodyClassObserver = new MutationObserver(() => {
        syncIconPolarity();
      });
    }
    if (!treeObserver) {
      treeObserver = new MutationObserver((records) => {
        if (!domCheckRaf && shouldCheckReaderMutations(records)) scheduleReaderDomCheck();
      });
    }
    if (document.body) {
      bodyClassObserver.observe(document.body, {
        attributes: true,
        attributeFilter: ['class'],
      });
    }
    treeObserver.observe(document.body || document.documentElement, {
      childList: true,
      subtree: true,
    });
    observersConnected = true;
  }

  function disconnectReaderObservers() {
    if (domCheckRaf) {
      cancelAnimationFrame(domCheckRaf);
      domCheckRaf = 0;
    }
    if (!observersConnected) return;
    if (bodyClassObserver) bodyClassObserver.disconnect();
    if (treeObserver) treeObserver.disconnect();
    observersConnected = false;
  }

  function activateReaderRouteLifecycle() {
    applyThemeAndWidthVars({ redrawCanvas: true, relayoutWidth: false });
    if (!domReadyDone) return;
    if (!capturedRequire || !hasVueCtor) {
      probeWebpackIfLate({ needReviewModule: false, needPanel: false });
    }
    connectReaderObservers();
    scanExistingDomForVueInstances();
    mountReaderControlButton();
    scheduleReaderDomCheck();
  }

  function deactivateReaderRouteLifecycle() {
    toggleSettingsPanel(false);
    closeFallbackThoughtsDrawer();
    if (typeof flushPendingColorInput === 'function') flushPendingColorInput();
    flushPendingColorInput = null;
    disconnectReaderObservers();
    cancelCanvasRepaint();
    cancelRelayout();
    for (const ctrl of scrollControllers.values()) {
      try { ctrl.dispose(); } catch (err) { debugLog('controllerDispose:error', err); }
    }
    scrollControllers.clear();
    readerVms.clear();
    if (controlBtnEl && controlBtnEl.isConnected) controlBtnEl.remove();
    controlBtnEl = null;
    badgeEl = null;
    currentThoughtCount = 0;
    if (panelEl && panelEl.isConnected) panelEl.remove();
    if (backdropEl && backdropEl.isConnected) backdropEl.remove();
    panelEl = null;
    backdropEl = null;
    clearReaderRootAttrsAndVars();
  }

  function handleSpaRouteCheck() {
    const nextIsReader = isReaderRoutePath();
    const nextBookKey = nextIsReader ? getReaderBookKey() : '';
    const routeChanged = nextIsReader !== isOnReaderRoute ||
      (nextIsReader && nextBookKey !== readerBookKey);
    if (!routeChanged) {
      if (isOnReaderRoute && domReadyDone) {
        scheduleReaderDomCheck();
      }
      return;
    }
    if (isOnReaderRoute) deactivateReaderRouteLifecycle();
    isOnReaderRoute = nextIsReader;
    readerBookKey = nextBookKey;
    debugLog('routeChanged', { isOnReaderRoute, pathname: window.location.pathname });
    if (isOnReaderRoute) {
      activateReaderRouteLifecycle();
    }
  }

  function installSpaHistoryHooks() {
    const historyObj = window.history;
    if (!historyObj || historyObj.__wrpHooked) return;
    historyObj.__wrpHooked = true;

    for (const method of ['pushState', 'replaceState']) {
      const orig = historyObj[method];
      if (typeof orig !== 'function') continue;
      historyObj[method] = function () {
        const ret = orig.apply(this, arguments);
        try {
          handleSpaRouteCheck();
        } catch (err) {
          debugLog(`history.${method}:error`, err);
        }
        return ret;
      };
    }
    window.addEventListener('popstate', handleSpaRouteCheck);
    window.addEventListener('hashchange', handleSpaRouteCheck);
  }

  installSpaHistoryHooks();

  function bootstrapDomObservers() {
    domReadyDone = true;
    // 即使当前在书架页，也仅做零 toString 的轻量 runtime 捕获以便后续站内进书无缝挂载
    if (!capturedRequire || !hasVueCtor) {
      probeWebpackIfLate({ needReviewModule: false, needPanel: false });
    }
    if (isOnReaderRoute) {
      activateReaderRouteLifecycle();
    }

    window.addEventListener('keydown', (e) => {
      if (!isOnReaderRoute || e.isComposing) return;
      if (e.key === 'Escape') {
        if (panelEl && panelEl.classList.contains('wrp-visible')) {
          e.preventDefault();
          toggleSettingsPanel(false);
        } else if (fallbackDrawerEl && fallbackDrawerEl.isConnected) {
          e.preventDefault();
          closeFallbackThoughtsDrawer();
        }
        return;
      }
      if (isToggleShortcut(e) && !isEditableTarget(e.target)) {
        e.preventDefault();
        toggleSettingsPanel();
      }
    });

    let resizeTimer = 0;
    window.addEventListener('resize', () => {
      if (panelEl && panelEl.classList.contains('wrp-visible')) {
        positionPanelNearButton();
      }
      // 拖拽窗口时 resize 每帧触发，整章划线的几何重算等尺寸稳定后再做
      clearTimeout(resizeTimer);
      if (!scrollControllers.size) return;
      resizeTimer = setTimeout(() => {
        for (const ctrl of scrollControllers.values()) {
          ctrl.invalidateGeometryCache();
          if (ctrl.currentRanges.length > 0) ctrl.scheduleRenderUnderlines();
        }
      }, 160);
    });

    // 多标签页设置实时同步
    window.addEventListener('storage', (e) => {
      if (!e || e.key !== STORAGE_KEY || !e.newValue) return;
      try {
        const incoming = sanitizeSettings(JSON.parse(e.newValue));
        const prevWidth = getTargetScrollWidthCss();
        const prevThemeSig = `${settings.themeId}|${settings.customBg}|${settings.customText}|${settings.buttonBlendMode}|${settings.keepBookColors}`;
        const prevThoughts = settings.scrollThoughtsEnabled;

        Object.assign(settings, incoming);
        const nextWidth = getTargetScrollWidthCss();
        const nextThemeSig = `${settings.themeId}|${settings.customBg}|${settings.customText}|${settings.buttonBlendMode}|${settings.keepBookColors}`;

        if (isOnReaderRoute) {
          applyThemeAndWidthVars({
            redrawCanvas: prevThemeSig !== nextThemeSig,
            relayoutWidth: prevWidth !== nextWidth,
          });
          if (prevThoughts !== settings.scrollThoughtsEnabled) {
            for (const ctrl of scrollControllers.values()) {
              ctrl.trySyncChapterThoughts();
            }
          }
          syncPanelControlsState();
        }
      } catch (err) {
        debugLog('storageSync:error', err);
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootstrapDomObservers, { once: true });
  } else {
    bootstrapDomObservers();
  }

  // 公开轻量诊断接口，便于控制台验证运行状态与耗时指标
  window.__wrStyleThoughtsEnhancer = {
    version: SCRIPT_VERSION,
    get status() {
      return {
        route: isOnReaderRoute ? 'reader' : 'non-reader',
        runtimes: runtimeCount,
        hasReviewModule: Boolean(reviewModuleFactory),
        hasNativePanel: Boolean(nativePanelOptions),
        panelMode: nativePanelOptions
          ? 'native'
          : (reviewModuleFactory ? 'store+fallback-ui' : 'fetch+fallback-ui'),
        scrollControllers: scrollControllers.size,
        activeTheme: settings.themeId,
        keepBookColors: settings.keepBookColors,
        scrollWidth: getTargetScrollWidthCss(),
        scrollThoughtsEnabled: settings.scrollThoughtsEnabled,
        perf: { ...perfStats },
      };
    },
    openSettings: () => toggleSettingsPanel(true),
  };
})();
