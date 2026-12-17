// ==UserScript==
// @name         微信读书网页版样式与书友想法增强
// @namespace    https://github.com/pupu31415926-ux/weread-styler
// @version      1.0.0

// @description  调整微信读书网页版背景与文本配色（原生功能按钮同色系融合无断层）、滚动模式多档位/自定义阅读宽度、滚动模式下加载并交互书友想法
// @author       pupu31415926-ux
// @homepageURL  https://github.com/pupu31415926-ux/weread-styler
// @supportURL   https://github.com/pupu31415926-ux/weread-styler/issues
// @downloadURL  https://raw.githubusercontent.com/pupu31415926-ux/weread-styler/main/weread-style-thoughts.user.js
// @updateURL    https://raw.githubusercontent.com/pupu31415926-ux/weread-styler/main/weread-style-thoughts.user.js
// @match        https://weread.qq.com/web/reader/*
// @icon         https://weread.qq.com/favicon.ico
// @run-at       document-start
// @grant        none
// @sandbox      raw
// @noframes
// @license      MIT
// ==/UserScript==

(function () {
  'use strict';

  const SCRIPT_ID = 'wr-style-thoughts-enhancer';
  if (window.__wrStyleThoughtsEnhancer) return;

  const STORAGE_KEY = 'wr_style_thoughts_settings_v1';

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

  const DEFAULT_SETTINGS = {
    themeId: 'parchment',
    customBg: '#F3EAD8',
    customText: '#2A231B',
    buttonBlendMode: 'tinted', // 'tinted' (同色系微层次) | 'flat' (完全一体沉浸)
    widthMode: '1280px',       // preset id or 'custom'
    customWidthVal: 1240,
    customWidthUnit: 'px',     // 'px' | '%'
    scrollThoughtsEnabled: true,
    thoughtLineOpacity: 0.58,
  };

  function loadSettings() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return { ...DEFAULT_SETTINGS };
      const parsed = JSON.parse(raw);
      return { ...DEFAULT_SETTINGS, ...(parsed && typeof parsed === 'object' ? parsed : {}) };
    } catch (_) {
      return { ...DEFAULT_SETTINGS };
    }
  }

  function saveSettings() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch (_) {
      /* ignore storage quota errors */
    }
  }

  const settings = loadSettings();

  // ==================== 2. 色彩科学与同色系按钮融合计算 ====================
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

    return {
      isDark,
      bgHex: rgbToHex(bg),
      textHex: rgbToHex(fg),
      outerBg: rgbToHex(outerRgb),
      topbarBg: rgbaStr(bg, isFlat ? 0.96 : 0.91),
      btnBg: rgbToHex(btnRgb),
      btnHover: rgbToHex(btnHoverRgb),
      btnActive: rgbToHex(btnActiveRgb),
      panelBg: rgbToHex(panelRgb),
      cardBg: rgbToHex(cardRgb),
      subtleFill: rgbToHex(subtleFillRgb),
      textSec: rgbToHex(textSecRgb),
      textMuted: rgbToHex(textMutedRgb),
      border: rgbaStr(fg, isDark ? 0.14 : 0.10),
      borderStrong: rgbaStr(fg, isDark ? 0.22 : 0.16),
      shadow: isDark
        ? '0 4px 20px rgba(0, 0, 0, 0.34)'
        : `0 4px 18px ${rgbaStr(fg, 0.07)}`,
      panelShadow: isDark
        ? '0 14px 44px rgba(0, 0, 0, 0.52)'
        : `0 12px 40px ${rgbaStr(fg, 0.13)}`,
      accent: isDark ? '#38A3FF' : '#197CE6',
      thoughtLine: rgbaStr(fg, Math.max(0.18, Math.min(1, Number(settings.thoughtLineOpacity) || 0.58))),
      thoughtLineHover: rgbaStr(fg, 0.92),
      scrollbar: rgbaStr(fg, isDark ? 0.24 : 0.20),
      scrollbarHover: rgbaStr(fg, isDark ? 0.42 : 0.36),
    };
  }

  let activePalette = null;

  // ==================== 3. Canvas 2D 正文文本颜色渲染拦截 ====================
  // 微信读书正文由 Canvas 2D 的 fillText 绘制，仅靠 CSS color 无法改变画布内文字颜色
  function parseCanvasColorRgb(styleStr) {
    if (typeof styleStr !== 'string') return null;
    const s = styleStr.trim().toLowerCase();
    if (s.startsWith('#')) {
      if (s.length === 7 || s.length === 4) return hexToRgb(s);
      return null;
    }
    const m = s.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/);
    if (m) {
      return { r: Number(m[1]), g: Number(m[2]), b: Number(m[3]) };
    }
    return null;
  }

  function isReaderHighlightBlue(styleStr, rgb) {
    if (!styleStr) return false;
    const s = String(styleStr).toLowerCase();
    if (s === '#1b88ee' || s === '#0097ff') return true;
    if (!rgb) return false;
    // 蓝色高亮（蓝通道显著高于红通道）
    return rgb.b - rgb.r > 70 && rgb.b > 160;
  }

  function isMutedSecondaryTextColor(rgb) {
    if (!rgb) return false;
    const maxC = Math.max(rgb.r, rgb.g, rgb.b);
    const minC = Math.min(rgb.r, rgb.g, rgb.b);
    // 微信读书图注/引文次级灰字（低饱和且处于中间灰度区间）
    return maxC - minC < 28 && maxC >= 92 && maxC <= 175;
  }

  function isReaderBookCanvas(canvas) {
    if (!canvas || typeof canvas.closest !== 'function') return false;
    if (canvas.__wrpIsBookCanvas !== undefined) {
      if (canvas.isConnected) return canvas.__wrpIsBookCanvas;
    }
    const matched = Boolean(
      canvas.closest('.wr_canvasContainer, .renderTargetContainer, .readerChapterContent')
    );
    if (canvas.isConnected) {
      canvas.__wrpIsBookCanvas = matched;
    }
    return matched;
  }

  function installCanvasTextHook() {
    const proto = window.CanvasRenderingContext2D && window.CanvasRenderingContext2D.prototype;
    if (!proto || proto.__wrpHooked) return;
    proto.__wrpHooked = true;

    const nativeFillText = proto.fillText;
    const nativeStrokeText = proto.strokeText;

    proto.fillText = function (text, x, y, maxWidth) {
      if (!activePalette || !this || !isReaderBookCanvas(this.canvas)) {
        return nativeFillText.apply(this, arguments);
      }
      const prevStyle = this.fillStyle;
      if (typeof prevStyle === 'string') {
        const rgb = parseCanvasColorRgb(prevStyle);
        if (isReaderHighlightBlue(prevStyle, rgb)) {
          this.fillStyle = activePalette.accent;
        } else if (isMutedSecondaryTextColor(rgb)) {
          this.fillStyle = activePalette.textSec;
        } else {
          this.fillStyle = activePalette.textHex;
        }
      }
      try {
        return nativeFillText.apply(this, arguments);
      } finally {
        this.fillStyle = prevStyle;
      }
    };

    if (typeof nativeStrokeText === 'function') {
      proto.strokeText = function () {
        if (!activePalette || !this || !isReaderBookCanvas(this.canvas)) {
          return nativeStrokeText.apply(this, arguments);
        }
        const prevStyle = this.strokeStyle;
        this.strokeStyle = activePalette.textHex;
        try {
          return nativeStrokeText.apply(this, arguments);
        } finally {
          this.strokeStyle = prevStyle;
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

      /* 顶部导航栏：同色系半透明毛玻璃融合，告别生硬纯白/纯黑顶栏 */
      html[data-wrp-theme-active="1"] .readerTopBar,
      html[data-wrp-theme-active="1"] .wr_whiteTheme .readerTopBar,
      html[data-wrp-theme-active="1"] .wr_horizontalReader .wr_horizontalReader_app_content .readerTopBar,
      html[data-wrp-theme-active="1"] .wr_whiteTheme .wr_horizontalReader .wr_horizontalReader_app_content .readerTopBar {
        background-color: var(--wrp-topbar-bg) !important;
        backdrop-filter: blur(12px) !important;
        -webkit-backdrop-filter: blur(12px) !important;
        border-bottom-color: var(--wrp-border) !important;
      }

      html[data-wrp-theme-active="1"] .readerTopBar_title .readerTopBar_title_chapter {
        color: var(--wrp-text) !important;
      }
      html[data-wrp-theme-active="1"] .readerTopBar_title .readerTopBar_title_link,
      html[data-wrp-theme-active="1"] .readerTopBar_switcher,
      html[data-wrp-theme-active="1"] .readerTopBar .readerTopBar_right .readerTopBar_link,
      html[data-wrp-theme-active="1"] .readerTopBar .readerTopBar_addToShelf_wrapper * {
        color: var(--wrp-text-sec) !important;
        fill: var(--wrp-text-sec) !important;
      }
      html[data-wrp-theme-active="1"] .readerTopBar_title .readerTopBar_title_link:hover,
      html[data-wrp-theme-active="1"] .readerTopBar_switcher:hover,
      html[data-wrp-theme-active="1"] .readerTopBar .readerTopBar_right .readerTopBar_link:hover,
      html[data-wrp-theme-active="1"] .readerTopBar .readerTopBar_addToShelf_wrapper:hover * {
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
    const raw = Number(settings.customWidthVal);
    if (unit === '%') {
      const pct = Number.isFinite(raw) ? Math.max(40, Math.min(96, raw)) : 80;
      return `${pct}%`;
    }
    const px = Number.isFinite(raw) ? Math.max(560, Math.min(2400, Math.round(raw))) : 1240;
    return `${px}px`;
  }

  function syncIconPolarity() {
    const root = document.documentElement;
    if (!activePalette || !document.body) {
      root.removeAttribute('data-wrp-invert-icons');
      return;
    }
    const nativeIsWhite = document.body.classList.contains('wr_whiteTheme');
    const customIsWhite = !activePalette.isDark;
    if (nativeIsWhite !== customIsWhite) {
      root.setAttribute('data-wrp-invert-icons', '1');
    } else {
      root.removeAttribute('data-wrp-invert-icons');
    }
  }

  function syncReadingModeAttr() {
    const root = document.documentElement;
    const isHorizontal = Boolean(document.querySelector('.wr_horizontalReader'));
    root.setAttribute('data-wrp-mode', isHorizontal ? 'horizontal' : 'scroll');
  }

  function applyThemeAndWidthVars({ redrawCanvas = true, relayoutWidth = false } = {}) {
    ensureStyleElement();
    const root = document.documentElement;

    // 1. 主题颜色变量应用
    const colors = getActiveColors();
    if (!colors) {
      activePalette = null;
      root.removeAttribute('data-wrp-theme-active');
      root.removeAttribute('data-wrp-invert-icons');
      const props = [
        '--wrp-bg', '--wrp-outer-bg', '--wrp-topbar-bg', '--wrp-btn-bg',
        '--wrp-btn-hover', '--wrp-btn-active', '--wrp-panel-bg', '--wrp-card-bg',
        '--wrp-subtle-fill', '--wrp-text', '--wrp-text-sec', '--wrp-text-muted',
        '--wrp-border', '--wrp-border-strong', '--wrp-shadow', '--wrp-panel-shadow',
        '--wrp-accent', '--wrp-thought-line', '--wrp-thought-line-hover',
        '--wrp-scrollbar', '--wrp-scrollbar-hover',
      ];
      for (const p of props) root.style.removeProperty(p);
    } else {
      activePalette = derivePalette(colors.bg, colors.text, settings.buttonBlendMode);
      root.setAttribute('data-wrp-theme-active', '1');
      root.style.setProperty('--wrp-bg', activePalette.bgHex);
      root.style.setProperty('--wrp-outer-bg', activePalette.outerBg);
      root.style.setProperty('--wrp-topbar-bg', activePalette.topbarBg);
      root.style.setProperty('--wrp-btn-bg', activePalette.btnBg);
      root.style.setProperty('--wrp-btn-hover', activePalette.btnHover);
      root.style.setProperty('--wrp-btn-active', activePalette.btnActive);
      root.style.setProperty('--wrp-panel-bg', activePalette.panelBg);
      root.style.setProperty('--wrp-card-bg', activePalette.cardBg);
      root.style.setProperty('--wrp-subtle-fill', activePalette.subtleFill);
      root.style.setProperty('--wrp-text', activePalette.textHex);
      root.style.setProperty('--wrp-text-sec', activePalette.textSec);
      root.style.setProperty('--wrp-text-muted', activePalette.textMuted);
      root.style.setProperty('--wrp-border', activePalette.border);
      root.style.setProperty('--wrp-border-strong', activePalette.borderStrong);
      root.style.setProperty('--wrp-shadow', activePalette.shadow);
      root.style.setProperty('--wrp-panel-shadow', activePalette.panelShadow);
      root.style.setProperty('--wrp-accent', activePalette.accent);
      root.style.setProperty('--wrp-thought-line', activePalette.thoughtLine);
      root.style.setProperty('--wrp-thought-line-hover', activePalette.thoughtLineHover);
      root.style.setProperty('--wrp-scrollbar', activePalette.scrollbar);
      root.style.setProperty('--wrp-scrollbar-hover', activePalette.scrollbarHover);
      syncIconPolarity();
    }

    // 2. 滚动模式目标宽度变量
    root.style.setProperty('--wrp-scroll-width', getTargetScrollWidthCss());
    syncReadingModeAttr();

    if (redrawCanvas) {
      repaintAllReaderCanvases();
    }
    if (relayoutWidth) {
      triggerScrollReaderRelayout();
    }
  }

  // 文档最早期立即注入基础样式变量，避免白屏闪烁 (FOUC)
  applyThemeAndWidthVars({ redrawCanvas: false, relayoutWidth: false });

  // ==================== 5. Webpack 运行时与原生想法模块捕获 ====================
  const seenRuntimes = new WeakSet();
  const wrappedFactories = new WeakSet();
  const seenVueCtors = new WeakSet();
  const scrollControllers = new Map(); // vm -> ScrollThoughtsController
  const readerVms = new Set();

  let runtimeCount = 0;
  let reviewModuleFactory = null;
  let nativePanelOptions = null;

  function isNativeReviewPanelComponent(opt) {
    return Boolean(
      opt &&
      typeof opt === 'object' &&
      opt.name === 'ReaderFloatReviewWithRange' &&
      typeof opt.render === 'function'
    );
  }

  function isReviewModuleFactoryFn(fn) {
    if (typeof fn !== 'function') return false;
    let src = '';
    try {
      src = Function.prototype.toString.call(fn);
    } catch (_) {
      return false;
    }
    if (
      !src.includes('ACTION_SYNC_BOOK_UNDERLINE') &&
      !(src.includes('/web/book/underlines') && src.includes('/web/book/readReviews'))
    ) {
      return false;
    }
    try {
      const probe = fn();
      return Boolean(
        probe &&
        probe.state &&
        probe.state.bookUnderline &&
        probe.actions &&
        typeof probe.actions.ACTION_SYNC_BOOK_UNDERLINE === 'function' &&
        typeof probe.actions.ACTION_SYNC_BOOK_UNDERLINE_REVIEWS === 'function'
      );
    } catch (_) {
      return false;
    }
  }

  function hookVueConstructor(VueCtor) {
    if (
      typeof VueCtor !== 'function' ||
      typeof VueCtor.mixin !== 'function' ||
      typeof VueCtor.extend !== 'function' ||
      seenVueCtors.has(VueCtor)
    ) {
      return;
    }
    seenVueCtors.add(VueCtor);
    VueCtor.mixin({
      mounted() {
        try {
          onVueComponentMounted(this);
        } catch (_) {
          /* keep native lifecycle safe */
        }
      },
      beforeDestroy() {
        try {
          onVueComponentDestroy(this);
        } catch (_) {
          /* keep native lifecycle safe */
        }
      },
    });
  }

  function inspectModuleExport(exp) {
    if (!exp || (typeof exp !== 'object' && typeof exp !== 'function')) return;

    if (typeof exp === 'function') {
      hookVueConstructor(exp);
      if (!reviewModuleFactory && isReviewModuleFactoryFn(exp)) {
        reviewModuleFactory = exp;
        notifyModulesUpdated();
      }
      return;
    }

    if (isNativeReviewPanelComponent(exp)) {
      nativePanelOptions = exp;
      notifyModulesUpdated();
    }

    const keys = Object.keys(exp);
    for (let i = 0; i < keys.length; i++) {
      let val;
      try {
        val = exp[keys[i]];
      } catch (_) {
        continue;
      }
      if (!val) continue;
      if (typeof val === 'function') {
        hookVueConstructor(val);
        if (!reviewModuleFactory && isReviewModuleFactoryFn(val)) {
          reviewModuleFactory = val;
          notifyModulesUpdated();
        }
      } else if (typeof val === 'object' && !nativePanelOptions && isNativeReviewPanelComponent(val)) {
        nativePanelOptions = val;
        notifyModulesUpdated();
      }
    }
  }

  function resolveLazyModulesFromFactories(req) {
    if (!req || !req.m || (reviewModuleFactory && nativePanelOptions)) return;
    const ids = Object.keys(req.m);
    let rawPanelScriptId = null;

    for (let i = 0; i < ids.length; i++) {
      const id = ids[i];
      const factory = req.m[id];
      if (typeof factory !== 'function') continue;
      const origFactory = factory.__wrpOrig || factory;
      let src = '';
      try {
        src = Function.prototype.toString.call(origFactory);
      } catch (_) {
        continue;
      }

      // 1) 定位 bookReviewNew Vuex 模块工厂（滚动模式下原生未主动 require 该模块）
      if (
        !reviewModuleFactory &&
        src.includes('/web/book/underlines') &&
        src.includes('/web/book/readReviews')
      ) {
        try {
          const mod = req(id);
          inspectModuleExport(mod);
        } catch (_) {
          /* ignore */
        }
      }

      // 2) 定位原生热门想法浮层 SFC 组件 (ReaderFloatReviewWithRange, scopeId 8ba546d8)
      if (!nativePanelOptions && src.includes('8ba546d8')) {
        try {
          const mod = req(id);
          inspectModuleExport(mod);
        } catch (_) {
          /* ignore */
        }
      }

      if (!rawPanelScriptId && src.includes("'ReaderFloatReviewWithRange'")) {
        rawPanelScriptId = id;
      }
    }

    // 3) 结构化兜底：即便未来版本重新编译改变了 scoped hash (8ba546d8)，也能通过依赖链自动定位编译后的 SFC
    if (!nativePanelOptions && rawPanelScriptId !== null) {
      const idHex = '0x' + Number(rawPanelScriptId).toString(16);
      const idDec = String(rawPanelScriptId);
      const wrapperIds = [];
      for (let i = 0; i < ids.length; i++) {
        const id = ids[i];
        const f = req.m[id];
        if (typeof f !== 'function') continue;
        const s = Function.prototype.toString.call(f.__wrpOrig || f);
        if (s.length < 900 && (s.includes(`(${idHex})`) || s.includes(`(${idDec})`))) {
          wrapperIds.push(id);
        }
      }
      for (const wid of wrapperIds) {
        const wHex = '0x' + Number(wid).toString(16);
        const wDec = String(wid);
        for (let i = 0; i < ids.length; i++) {
          const id = ids[i];
          const f = req.m[id];
          if (typeof f !== 'function') continue;
          const s = Function.prototype.toString.call(f.__wrpOrig || f);
          if (s.length < 1200 && (s.includes(`(${wHex})`) || s.includes(`(${wDec})`)) && s.includes('Object(')) {
            try {
              const mod = req(id);
              inspectModuleExport(mod);
              if (nativePanelOptions) break;
            } catch (_) {
              /* ignore */
            }
          }
        }
        if (nativePanelOptions) break;
      }
    }
  }

  let capturedRequire = null;

  function inspectWebpackRuntime(req) {
    if (typeof req !== 'function' || !req.c) return;
    capturedRequire = req;
    if (!seenRuntimes.has(req)) {
      seenRuntimes.add(req);
      runtimeCount++;
    }
    const cached = Object.values(req.c);
    for (let i = 0; i < cached.length; i++) {
      const mod = cached[i];
      if (!mod || mod.l === false) continue;
      try {
        inspectModuleExport(mod.exports);
      } catch (_) {
        /* ignore */
      }
    }
    resolveLazyModulesFromFactories(req);
  }

  function wrapWebpackChunk(chunk) {
    const modules = chunk && chunk[1];
    if (!modules || typeof modules !== 'object') return chunk;
    const keys = Object.keys(modules);
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      const factory = modules[key];
      if (typeof factory !== 'function' || wrappedFactories.has(factory)) continue;
      const wrapped = function (module, exports, webpackRequire) {
        try {
          inspectWebpackRuntime(webpackRequire);
        } catch (_) {
          /* preserve native execution */
        }
        const res = factory.apply(this, arguments);
        try {
          inspectModuleExport(module && module.exports);
        } catch (_) {
          /* preserve native execution */
        }
        return res;
      };
      wrapped.__wrpOrig = factory;
      wrappedFactories.add(factory);
      wrappedFactories.add(wrapped);
      modules[key] = wrapped;
    }
    return chunk;
  }

  function installWebpackHook() {
    const jsonp = (window.webpackJsonp = window.webpackJsonp || []);
    for (let i = 0; i < jsonp.length; i++) {
      wrapWebpackChunk(jsonp[i]);
    }
    let activePush = Array.prototype.push;
    if (typeof jsonp.push === 'function' && jsonp.push !== Array.prototype.push) {
      activePush = jsonp.push;
    }
    try {
      Object.defineProperty(jsonp, 'push', {
        configurable: true,
        enumerable: false,
        get() {
          // 快照当前 push 实现：避免 Webpack 初始化时缓存 jsonp.push.bind(jsonp) 后再覆盖 jsonp.push 引发递归
          const targetPush = activePush;
          return function (...chunks) {
            for (let i = 0; i < chunks.length; i++) {
              wrapWebpackChunk(chunks[i]);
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
    } catch (_) {
      /* fallback on DOM ready */
    }
  }

  function probeWebpackIfLate() {
    if (capturedRequire) {
      resolveLazyModulesFromFactories(capturedRequire);
      return;
    }
    if (Array.isArray(window.webpackJsonp) && typeof window.webpackJsonp.push === 'function') {
      const probeId = '__wrp_probe_' + Math.random().toString(36).slice(2, 8);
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
      } catch (_) {
        /* ignore */
      }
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
      // 确保初次进入页面时 Canvas 排版宽度与自定义 CSS 宽度完全一致
      const checkInitialCanvasWidth = () => {
        if (vm._isDestroyed || vm.chapterContentState !== 'DONE') return;
        const sibling = vm.$refs && vm.$refs.renderTargetContainerSibling;
        const canvasWrap = vm.$refs && vm.$refs.renderTargetCanvasContainer;
        if (
          sibling &&
          canvasWrap &&
          sibling.offsetWidth > 0 &&
          canvasWrap.offsetWidth > 0 &&
          Math.abs(sibling.offsetWidth - canvasWrap.offsetWidth) > 6 &&
          typeof vm.resizeToReCollect === 'function'
        ) {
          vm.resizeToReCollect(sibling.offsetWidth);
        }
      };
      if (vm.chapterContentState === 'DONE') {
        setTimeout(checkInitialCanvasWidth, 60);
      } else {
        const stopInitWatch = vm.$watch('chapterContentState', (st) => {
          if (st === 'DONE') {
            stopInitWatch();
            setTimeout(checkInitialCanvasWidth, 60);
          }
        });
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

  function repaintAllReaderCanvases() {
    scanExistingDomForVueInstances();
    for (const vm of readerVms) {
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

  let relayoutTimer = null;
  function triggerScrollReaderRelayout() {
    clearTimeout(relayoutTimer);
    relayoutTimer = setTimeout(() => {
      scanExistingDomForVueInstances();
      for (const vm of readerVms) {
        if (!isScrollReaderVm(vm) || vm.chapterContentState !== 'DONE') continue;
        const sibling = vm.$refs && vm.$refs.renderTargetContainerSibling;
        if (!sibling || typeof vm.resizeToReCollect !== 'function') continue;

        let savedOffset = null;
        try {
          const prog = vm.computeProgressData &&
            vm.computeProgressData({ computeSummary: false, computeProgress: false });
          if (prog && typeof prog.offset === 'number' && prog.offset > 0) {
            savedOffset = prog.offset;
          }
        } catch (_) {
          /* ignore */
        }

        requestAnimationFrame(() => {
          const newWidth = sibling.offsetWidth;
          if (!newWidth) return;
          vm.resizeToReCollect(newWidth);
          if (savedOffset !== null && typeof vm.scrollTo === 'function') {
            const unwatch = vm.$watch(
              'chapterContentState',
              (state) => {
                if (state === 'DONE') {
                  unwatch();
                  vm.$nextTick(() => {
                    try {
                      vm.scrollTo({ chapterOffset: savedOffset, ignoreWhenScrollToTop: true });
                    } catch (_) {
                      /* ignore */
                    }
                  });
                }
              }
            );
            setTimeout(() => {
              try { unwatch(); } catch (_) { /* ignore */ }
            }, 4000);
          }
        });
      }
    }, 80);
  }

  function notifyModulesUpdated() {
    for (const ctrl of scrollControllers.values()) {
      ctrl.trySyncChapterThoughts();
    }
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

  class ScrollThoughtsController {
    constructor(vm) {
      this.vm = vm;
      this.unwatchers = [];
      this.layerEl = null;
      this.nativePanel = null;
      this.currentRanges = [];
      this.syncToken = 0;
      this.clickToken = 0;
      this.pointerDownPos = { x: 0, y: 0 };
      this.onDocMouseDown = (e) => {
        this.pointerDownPos = { x: e.clientX, y: e.clientY };
      };
    }

    init() {
      document.addEventListener('mousedown', this.onDocMouseDown, true);
      const vm = this.vm;

      this.ensureStoreModule();

      this.unwatchers.push(
        vm.$watch(
          () => vm.currentChapter && vm.currentChapter.chapterUid,
          () => {
            this.trySyncChapterThoughts();
          },
          { immediate: true }
        ),
        vm.$watch(
          () => vm.renderContentsVersion,
          () => {
            this.renderUnderlines();
          }
        ),
        vm.$watch(
          () => vm.chapterContentState,
          (state) => {
            if (state === 'DONE') {
              vm.$nextTick(() => this.renderUnderlines());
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

    ensureStoreModule() {
      const store = this.vm && this.vm.$store;
      if (!store) return false;
      if (store._actions && store._actions.ACTION_SYNC_BOOK_UNDERLINE) {
        return true;
      }
      if (!reviewModuleFactory) {
        probeWebpackIfLate();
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

    async fetchUnderlinesFallback(bookId, chapterUid) {
      const url = `/web/book/underlines?bookId=${encodeURIComponent(bookId)}&chapterUid=${encodeURIComponent(chapterUid)}`;
      const resp = await fetch(url, { credentials: 'same-origin' });
      const json = await resp.json();
      return (json && json.data && Array.isArray(json.data.underlines)) ? json.data.underlines : [];
    }

    async trySyncChapterThoughts() {
      if (!settings.scrollThoughtsEnabled) {
        this.clearUnderlinesDom();
        updateThoughtCountBadge(0);
        return;
      }

      const vm = this.vm;
      if (!vm || vm._isDestroyed) return;
      const bookId = vm.bookId;
      const chapterUid = this.getChapterUid();
      if (!bookId || chapterUid == null) return;

      const token = ++this.syncToken;
      const hasStoreMod = this.ensureStoreModule();

      try {
        let list = [];
        if (hasStoreMod) {
          const tasks = [
            vm.$store.dispatch('ACTION_SYNC_BOOK_UNDERLINE', { bookId, chapterUid }),
          ];
          if (vm.hasLogin && vm.$store._actions && vm.$store._actions.ACTION_SYNC_USER_THOUGHTS) {
            tasks.push(vm.$store.dispatch('ACTION_SYNC_USER_THOUGHTS', { bookId }));
          }
          await Promise.all(tasks);
          list =
            (vm.$store.state.bookReviewNew &&
              vm.$store.state.bookReviewNew.bookUnderline &&
              vm.$store.state.bookReviewNew.bookUnderline.listByChapter &&
              vm.$store.state.bookReviewNew.bookUnderline.listByChapter[chapterUid]) ||
            [];
        } else {
          list = await this.fetchUnderlinesFallback(bookId, chapterUid);
        }

        if (token !== this.syncToken || vm._isDestroyed) return;
        this.currentRanges = Array.isArray(list) ? list : [];
        this.renderUnderlines();
      } catch (_) {
        /* non-fatal */
      }
    }

    clearUnderlinesDom() {
      if (this.layerEl) {
        this.layerEl.innerHTML = '';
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
      const layer = document.createElement('div');
      layer.className = 'wrp-public-underlines-layer';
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

      layer.innerHTML = '';
      if (!this.currentRanges.length) {
        updateThoughtCountBadge(0);
        return;
      }

      const contentObjs = extractScrollContentObjs(vm);
      if (!contentObjs.length) return;

      const frag = document.createDocumentFragment();
      let renderedThoughtGroups = 0;

      for (let i = 0; i < this.currentRanges.length; i++) {
        const item = this.currentRanges[i];
        const parsed = parseRangeStr(item && item.range);
        if (!parsed) continue;

        const subObjs = vm.findObjsInOffsetRange(contentObjs, parsed.start, parsed.end);
        if (!subObjs || !subObjs.length) continue;

        const rects = vm.getRectsByContentObjs(subObjs);
        if (!rects || !rects.length) continue;

        renderedThoughtGroups++;
        const groupId = `g_${parsed.start}_${parsed.end}_${i}`;
        const groupNodes = [];

        for (let rIdx = 0; rIdx < rects.length; rIdx++) {
          const rect = rects[rIdx];
          if (!rect || rect.w <= 0 || rect.h <= 0) continue;

          const node = document.createElement('div');
          node.className = 'wrp-public-thought-item';
          node.dataset.group = groupId;
          node.style.left = `${rect.x}px`;
          node.style.top = `${rect.y}px`;
          node.style.width = `${rect.w}px`;
          node.style.height = `${rect.h}px`;

          node.addEventListener('mouseenter', () => {
            for (const sib of groupNodes) sib.classList.add('wrp-thought-group-hover');
          });
          node.addEventListener('mouseleave', () => {
            for (const sib of groupNodes) sib.classList.remove('wrp-thought-group-hover');
          });
          node.addEventListener('click', (ev) => {
            // 若用户刚刚拖拽划选了文字，保留原生划词工具栏行为，不误触弹窗
            const dragDist = Math.hypot(
              ev.clientX - this.pointerDownPos.x,
              ev.clientY - this.pointerDownPos.y
            );
            if (dragDist > 6 || (typeof vm.hasSelection === 'function' && vm.hasSelection())) {
              return;
            }
            ev.stopPropagation();
            this.openThoughtsForRange(parsed.start, parsed.end, ev);
          });

          groupNodes.push(node);
          frag.appendChild(node);
        }
      }

      layer.appendChild(frag);
      updateThoughtCountBadge(renderedThoughtGroups);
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
        probeWebpackIfLate();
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
      panel.$on('hide', () => {
        if (typeof vm.clearHighLight === 'function') vm.clearHighLight();
        if (typeof vm.clearHighLightDom === 'function') vm.clearHighLightDom();
      });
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
      if (!vm || vm._isDestroyed) return;
      const chapterUid = this.getChapterUid();
      if (chapterUid == null) return;

      const panel = this.ensureNativeReviewPanel();

      const contentObjs = extractScrollContentObjs(vm);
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

      const reqToken = ++this.clickToken;
      const rangeStr = `${start}-${end}`;
      let toastTimer = setTimeout(() => {
        if (typeof vm.$toast === 'function') vm.$toast('加载想法中...', 15000);
      }, 450);

      try {
        let data = null;
        if (this.ensureStoreModule()) {
          data = await vm.$store.dispatch('ACTION_SYNC_BOOK_UNDERLINE_REVIEWS', {
            bookId: vm.bookId,
            chapterUid,
            range: rangeStr,
          });
        } else {
          const resp = await fetch('/web/book/readReviews', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json;charset=UTF-8' },
            body: JSON.stringify({
              bookId: vm.bookId,
              chapterUid,
              reviews: [{ range: rangeStr, maxIdx: 0, count: 30, synckey: 0 }],
            }),
          });
          const json = await resp.json();
          data = (json && json.data && json.data.reviews && json.data.reviews[0]) || {};
        }

        clearTimeout(toastTimer);
        if (typeof vm.$hideToast === 'function') vm.$hideToast();
        if (reqToken !== this.clickToken) return;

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
              if (vm.hasLogin && vm.$store._actions && vm.$store._actions.ACTION_SYNC_USER_THOUGHTS) {
                vm.$store.dispatch('ACTION_SYNC_USER_THOUGHTS', { bookId: vm.bookId });
              }
            },
          });
        } else {
          showFallbackThoughtsDrawer({
            reviews: merged,
            totalCount: (data && data.totalCount) || merged.length,
            excerpt: subObjs.map((o) => (o && o.text) || '').join(''),
            onClose: () => {
              if (typeof vm.clearHighLight === 'function') vm.clearHighLight();
              if (typeof vm.clearHighLightDom === 'function') vm.clearHighLightDom();
            },
          });
        }
      } catch (_) {
        clearTimeout(toastTimer);
        if (typeof vm.$hideToast === 'function') vm.$hideToast();
        if (typeof vm.$toast === 'function') vm.$toast('加载书友想法失败，请稍后重试');
      }
    }

    dispose() {
      document.removeEventListener('mousedown', this.onDocMouseDown, true);
      for (const stop of this.unwatchers) {
        try { stop(); } catch (_) { /* ignore */ }
      }
      this.unwatchers = [];
      if (this.layerEl && this.layerEl.isConnected) {
        this.layerEl.remove();
      }
      if (this.nativePanel) {
        try {
          this.nativePanel.$destroy();
          if (this.nativePanel.$el && this.nativePanel.$el.isConnected) {
            this.nativePanel.$el.remove();
          }
        } catch (_) {
          /* ignore */
        }
        this.nativePanel = null;
      }
    }
  }

  // 兜底轻量想法面板（仅当未在 document-start 捕获到原生组件时自动启用）
  let fallbackDrawerEl = null;
  let fallbackBackdropEl = null;

  function showFallbackThoughtsDrawer({ reviews, totalCount, excerpt, onClose }) {
    if (fallbackDrawerEl && fallbackDrawerEl.isConnected) fallbackDrawerEl.remove();
    if (fallbackBackdropEl && fallbackBackdropEl.isConnected) fallbackBackdropEl.remove();

    const closeAll = () => {
      if (fallbackDrawerEl) fallbackDrawerEl.remove();
      if (fallbackBackdropEl) fallbackBackdropEl.remove();
      fallbackDrawerEl = null;
      fallbackBackdropEl = null;
      if (typeof onClose === 'function') onClose();
    };

    fallbackBackdropEl = document.createElement('div');
    fallbackBackdropEl.className = 'wrp-settings-backdrop wrp-visible';
    fallbackBackdropEl.addEventListener('click', closeAll);

    const drawer = document.createElement('div');
    drawer.className = 'wrp-fallback-drawer';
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
    if (badgeEl) {
      if (settings.scrollThoughtsEnabled && currentThoughtCount > 0 && !document.querySelector('.wr_horizontalReader')) {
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
      } else if (document.querySelector('.wr_horizontalReader')) {
        statusPill.textContent = '双栏原生生效中';
      } else {
        statusPill.textContent = `本章 ${currentThoughtCount} 处想法`;
      }
    }
  }

  function positionPanelNearButton() {
    if (!panelEl || !controlBtnEl) return;
    const rect = controlBtnEl.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) return;
    const rightSpace = window.innerWidth - rect.left + 14;
    const bottomSpace = Math.max(20, window.innerHeight - rect.bottom);
    panelEl.style.right = `${Math.max(14, rightSpace)}px`;
    panelEl.style.bottom = `${Math.min(window.innerHeight - 120, bottomSpace)}px`;
  }

  function toggleSettingsPanel(forceState) {
    ensureSettingsPanelDom();
    const open = typeof forceState === 'boolean'
      ? forceState
      : !panelEl.classList.contains('wrp-visible');
    if (open) {
      syncPanelControlsState();
      positionPanelNearButton();
      panelEl.classList.add('wrp-visible');
      backdropEl.classList.add('wrp-visible');
      if (controlBtnEl) controlBtnEl.classList.add('wrp-open');
    } else {
      panelEl.classList.remove('wrp-visible');
      backdropEl.classList.remove('wrp-visible');
      if (controlBtnEl) controlBtnEl.classList.remove('wrp-open');
    }
  }

  function syncPanelControlsState() {
    if (!panelEl) return;
    const isHorizontal = Boolean(document.querySelector('.wr_horizontalReader'));

    // 主题卡片激活态
    panelEl.querySelectorAll('[data-theme-id]').forEach((btn) => {
      btn.classList.toggle('wrp-active', btn.dataset.themeId === settings.themeId);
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
      btn.classList.toggle('wrp-active', btn.dataset.blendMode === settings.buttonBlendMode);
    });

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
      btn.classList.toggle('wrp-active', btn.dataset.widthPreset === settings.widthMode);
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
        <button type="button" class="wrp-close-btn" id="wrp-close-btn" title="关闭 (Esc)">×</button>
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
              <input type="color" class="wrp-color-picker" id="wrp-bg-picker" title="选择背景色">
              <input type="text" class="wrp-hex-input" id="wrp-bg-hex" maxlength="7" placeholder="#F3EAD8">
              <input type="color" class="wrp-color-picker" id="wrp-fg-picker" title="选择文本色">
              <input type="text" class="wrp-hex-input" id="wrp-fg-hex" maxlength="7" placeholder="#2A231B">
            </div>
          </div>
          <div class="wrp-color-row">
            <span>功能按钮融合风格</span>
            <div class="wrp-seg-row" style="width:184px">
              <button type="button" class="wrp-seg-btn" data-blend-mode="tinted">同色微浮雕</button>
              <button type="button" class="wrp-seg-btn" data-blend-mode="flat">一体无边界</button>
            </div>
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
            <input type="range" class="wrp-width-slider" id="wrp-width-slider" min="680" max="1800" step="20">
          </div>
          <div class="wrp-custom-width-row">
            <span style="font-size:12px;opacity:0.85">自定义:</span>
            <input type="number" class="wrp-num-input" id="wrp-width-num" min="40" max="2400">
            <select class="wrp-unit-select" id="wrp-width-unit">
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
            <input type="checkbox" id="wrp-thoughts-toggle">
            <span class="wrp-toggle-track"></span>
          </label>
        </div>
        <div class="wrp-custom-width-row" style="margin-top:8px;padding:0 4px">
          <span style="font-size:12px;opacity:0.82">想法虚线浓度</span>
          <input type="range" class="wrp-width-slider" id="wrp-thought-opacity" min="20" max="95" step="5">
          <span id="wrp-thought-opacity-val" style="font-size:11.5px;width:34px;text-align:right">58%</span>
        </div>
      </div>
    `;

    document.body.appendChild(backdropEl);
    document.body.appendChild(panelEl);

    // 阻止面板内事件冒泡触发微信读书全局点击收起或快捷键翻页
    ['mousedown', 'mouseup', 'click', 'keydown'].forEach((evtName) => {
      panelEl.addEventListener(evtName, (e) => e.stopPropagation());
    });

    panelEl.querySelector('#wrp-close-btn').addEventListener('click', () => toggleSettingsPanel(false));

    // 1) 主题切换事件
    panelEl.querySelectorAll('[data-theme-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.themeId;
        if (id !== 'custom' && id !== 'default') {
          const preset = THEME_PRESETS.find((t) => t.id === id);
          if (preset && preset.bg) {
            settings.customBg = preset.bg;
            settings.customText = preset.text;
          }
        }
        settings.themeId = id;
        saveSettings();
        applyThemeAndWidthVars({ redrawCanvas: true, relayoutWidth: false });
        syncPanelControlsState();
      });
    });

    // 自定义颜色选择器与 HEX 输入联动
    const applyCustomColorPair = (newBg, newFg) => {
      if (newBg) settings.customBg = normalizeHex(newBg, settings.customBg);
      if (newFg) settings.customText = normalizeHex(newFg, settings.customText);
      settings.themeId = 'custom';
      saveSettings();
      applyThemeAndWidthVars({ redrawCanvas: true, relayoutWidth: false });
      syncPanelControlsState();
    };

    const bgPicker = panelEl.querySelector('#wrp-bg-picker');
    const bgHexInput = panelEl.querySelector('#wrp-bg-hex');
    const fgPicker = panelEl.querySelector('#wrp-fg-picker');
    const fgHexInput = panelEl.querySelector('#wrp-fg-hex');

    bgPicker.addEventListener('input', () => applyCustomColorPair(bgPicker.value, null));
    fgPicker.addEventListener('input', () => applyCustomColorPair(null, fgPicker.value));
    bgHexInput.addEventListener('change', () => {
      if (/^#[0-9a-fA-F]{3}([0-9a-fA-F]{3})?$/.test(bgHexInput.value.trim())) {
        applyCustomColorPair(bgHexInput.value.trim(), null);
      } else {
        syncPanelControlsState();
      }
    });
    fgHexInput.addEventListener('change', () => {
      if (/^#[0-9a-fA-F]{3}([0-9a-fA-F]{3})?$/.test(fgHexInput.value.trim())) {
        applyCustomColorPair(null, fgHexInput.value.trim());
      } else {
        syncPanelControlsState();
      }
    });

    // 按钮融合模式切换
    panelEl.querySelectorAll('[data-blend-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        settings.buttonBlendMode = btn.dataset.blendMode;
        if (settings.themeId === 'default') {
          settings.themeId = 'parchment';
        }
        saveSettings();
        applyThemeAndWidthVars({ redrawCanvas: false, relayoutWidth: false });
        syncPanelControlsState();
      });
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
        saveSettings();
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
      let num = Number(widthNum.value);
      if (unit === '%') {
        num = Number.isFinite(num) ? Math.max(40, Math.min(96, Math.round(num))) : 85;
      } else {
        num = Number.isFinite(num) ? Math.max(560, Math.min(2400, Math.round(num))) : 1240;
      }
      settings.customWidthUnit = unit;
      settings.customWidthVal = num;
      settings.widthMode = 'custom';
      saveSettings();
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

    // 3) 滚动模式书友想法开关与虚线浓度
    const thoughtToggle = panelEl.querySelector('#wrp-thoughts-toggle');
    thoughtToggle.addEventListener('change', () => {
      settings.scrollThoughtsEnabled = thoughtToggle.checked;
      saveSettings();
      scanExistingDomForVueInstances();
      for (const ctrl of scrollControllers.values()) {
        ctrl.trySyncChapterThoughts();
      }
      syncPanelControlsState();
    });

    const opacitySlider = panelEl.querySelector('#wrp-thought-opacity');
    const opacityVal = panelEl.querySelector('#wrp-thought-opacity-val');
    opacitySlider.addEventListener('input', () => {
      const pct = Number(opacitySlider.value) || 58;
      opacityVal.textContent = `${pct}%`;
      settings.thoughtLineOpacity = pct / 100;
      saveSettings();
      if (activePalette) {
        applyThemeAndWidthVars({ redrawCanvas: false, relayoutWidth: false });
      } else {
        document.documentElement.style.setProperty(
          '--wrp-thought-line',
          `rgba(120, 126, 136, ${(pct / 100).toFixed(2)})`
        );
      }
    });
  }

  function mountReaderControlButton() {
    const controlsBar = document.querySelector('.readerControls');
    if (!controlsBar) return;
    if (controlBtnEl && controlBtnEl.parentElement === controlsBar) return;

    if (controlBtnEl && controlBtnEl.isConnected) {
      controlBtnEl.remove();
    }

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'readerControls_item wrp-control-btn';
    btn.title = '阅读样式与书友想法设置 (Alt+W)';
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

  // ==================== 9. DOM 生命周期监听与快捷键绑定 ====================
  function bootstrapDomObservers() {
    ensureStyleElement();
    syncReadingModeAttr();
    syncIconPolarity();
    probeWebpackIfLate();
    scanExistingDomForVueInstances();
    mountReaderControlButton();

    // 监听 body.wr_whiteTheme 切换、双栏/滚动模式切换以及 .readerControls 重建
    const observer = new MutationObserver(() => {
      syncReadingModeAttr();
      syncIconPolarity();
      if (!controlBtnEl || !controlBtnEl.isConnected) {
        mountReaderControlButton();
      }
      if (readerVms.size === 0) {
        scanExistingDomForVueInstances();
      }
    });

    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class'],
    });

    window.addEventListener('keydown', (e) => {
      if (e.altKey && (e.key === 'w' || e.key === 'W')) {
        e.preventDefault();
        toggleSettingsPanel();
      } else if (e.key === 'Escape' && panelEl && panelEl.classList.contains('wrp-visible')) {
        toggleSettingsPanel(false);
      }
    });

    window.addEventListener('resize', () => {
      if (panelEl && panelEl.classList.contains('wrp-visible')) {
        positionPanelNearButton();
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootstrapDomObservers, { once: true });
  } else {
    bootstrapDomObservers();
  }

  // 公开轻量诊断接口，便于控制台验证运行状态
  window.__wrStyleThoughtsEnhancer = {
    version: '1.0.0',
    get status() {
      return {
        runtimes: runtimeCount,
        hasReviewModule: Boolean(reviewModuleFactory),
        hasNativePanel: Boolean(nativePanelOptions),
        scrollControllers: scrollControllers.size,
        activeTheme: settings.themeId,
        scrollWidth: getTargetScrollWidthCss(),
        scrollThoughtsEnabled: settings.scrollThoughtsEnabled,
      };
    },
    openSettings: () => toggleSettingsPanel(true),
  };
})();
