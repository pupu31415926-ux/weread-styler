// ==UserScript==
// @name            微信读书网页版样式与书友想法增强
// @name:en         WeRead Styler
// @namespace       https://github.com/pupu31415926-ux/weread-styler
// @version         3.6.0
// @description     给微信读书网页版换一张纸：正文与界面整体配色、日夜两套主题、滚动模式自定义页面宽度，并显示书友想法，自己导入的书也可以
// @description:en  Paper-like themes, adjustable page width and inline reader thoughts for WeRead (weread.qq.com)
// @author          pupu31415926-ux
// @license         MIT
// @homepageURL     https://github.com/pupu31415926-ux/weread-styler
// @supportURL      https://github.com/pupu31415926-ux/weread-styler/issues
// @downloadURL     https://raw.githubusercontent.com/pupu31415926-ux/weread-styler/main/weread-style-thoughts.user.js
// @updateURL       https://raw.githubusercontent.com/pupu31415926-ux/weread-styler/main/weread-style-thoughts.meta.js
// @match           https://weread.qq.com/web/*
// @icon            https://weread.qq.com/favicon.ico
// @run-at          document-start
// @grant           none
// @sandbox         raw
// @inject-into     page
// @noframes
// ==/UserScript==

// 本文件由 src/ 构建生成。修改请改源码后运行 npm run build，说明见 CONTRIBUTING.md

(function () {
  'use strict';

  /**
   * 颜色空间换算与对比度。全部为纯函数，RGB 通道取值 0-255。
   * OKLab 公式见 Björn Ottosson, "A perceptual color space for image processing" (2020)。
   *
   * @typedef {{ r: number, g: number, b: number }} Rgb
   * @typedef {{ l: number, c: number, h: number }} Oklch  l: 0-1，h: 弧度
   */

  /** @param {number} n */
  const clampByte = (n) => Math.max(0, Math.min(255, Math.round(n)));

  /** @param {string} hex 形如 #RRGGBB @returns {Rgb} */
  function hexToRgb(hex) {
    const n = parseInt(hex.slice(1), 16);
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
  }

  /** @param {Rgb} rgb */
  function rgbToHex({ r, g, b }) {
    return `#${[r, g, b].map((v) => clampByte(v).toString(16).padStart(2, '0')).join('')}`.toUpperCase();
  }

  /** @param {Rgb} rgb @param {number} alpha */
  function rgba({ r, g, b }, alpha) {
    return `rgba(${clampByte(r)}, ${clampByte(g)}, ${clampByte(b)}, ${Number(alpha.toFixed(3))})`;
  }

  /** 按权重混合两色，weight 为 b 所占比例 @param {Rgb} a @param {Rgb} b @param {number} weight @returns {Rgb} */
  function mix(a, b, weight) {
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
  function luminance({ r, g, b }) {
    return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
  }

  /** WCAG 对比度，1-21 @param {Rgb} a @param {Rgb} b */
  function contrast(a, b) {
    const la = luminance(a);
    const lb = luminance(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
  }

  /** @param {Rgb} rgb @returns {Oklch} */
  function rgbToOklch(rgb) {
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
  function oklchToRgb(lch) {
    const [r, g, b] = oklchToLinear(lch).map((v) => clampByte(toGamma(Math.max(0, Math.min(1, v)))));
    return { r, g, b };
  }

  /** 给定明度与色相，sRGB 能显示的最大彩度 @param {number} l @param {number} h */
  function maxChroma(l, h) {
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

  /** WCAG 2.x AA 级正文对比度 */
  const AA = 4.5;

  const WHITE$1 = { r: 255, g: 255, b: 255 };
  const BLACK$1 = { r: 0, g: 0, b: 0 };

  /** 粉彩压暗后彩度会放大，超过该比例（占该明度可用彩度）就显得刺眼 */
  const MAX_GROWN_CHROMA = 0.66;

  /**
   * 返回一个函数，计算某种颜色在这些背景上的最低对比度。
   * 最低值只可能出现在最亮或最暗的背景上，因此每次只需比较两个亮度。
   * @param {Rgb[]} backgrounds @returns {(color: Rgb) => number}
   */
  function contrastAgainst(backgrounds) {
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
  function fitToBackgrounds(color, backgrounds, target = AA) {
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
    let good = contrastOf(WHITE$1) > contrastOf(BLACK$1) ? 1 : 0;
    let bad = l;
    for (let i = 0; i < 14; i++) {
      const mid = (good + bad) / 2;
      if (contrastOf(at(mid)) >= target) good = mid;
      else bad = mid;
    }
    return at(good);
  }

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
  function derivePalette(bgHex, textHex, blend) {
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

  /**
   * @typedef {{ id: string, name: string, desc: string, bg: string, text: string }} Paper
   */

  /** 「原生默认」：不改写任何颜色 */
  const NATIVE_ID = 'default';
  const CUSTOM_ID = 'custom';

  /** @type {Paper[]} */
  const PAPERS = [
    { id: 'parchment', name: '羊皮暖黄', desc: '经典纸书，温润护眼', bg: '#F5EFE0', text: '#2C241B' },
    { id: 'sage', name: '豆沙青绿', desc: '低饱和草木绿', bg: '#DCEAD6', text: '#1E2D22' },
    { id: 'almond', name: '杏仁米白', desc: '轻盈暖白', bg: '#FAF6EC', text: '#262421' },
    { id: 'mist', name: '水墨雅灰', desc: '冷静的低对比灰', bg: '#E7EAEE', text: '#1F252E' },
    { id: 'lotus', name: '藕荷浅粉', desc: '柔和暖调', bg: '#F4EAE8', text: '#2F2323' },
    { id: 'pine_dark', name: '松烟暗夜', desc: '墨绿深色', bg: '#19221E', text: '#C8D5CE' },
    { id: 'slate_dark', name: '深空夜读', desc: '蓝灰深色', bg: '#171B22', text: '#C9D1DF' },
  ];

  const byId = new Map(PAPERS.map((p) => [p.id, p]));

  const PAPER_IDS = [NATIVE_ID, ...byId.keys(), CUSTOM_ID];

  /** @param {string} id */
  const findPaper = (id) => byId.get(id) ?? null;

  /**
   * 站点契约：脚本对微信读书网页版的全部假设都集中在这里。
   *
   * 微信读书改版后，通常只需要对照这个文件排查；其他模块不应出现站点的类名、
   * 组件名、action 名或接口地址（样式表 src/styles/site.css 除外）。
   */

  const ROUTE = {
    reader: /^\/web\/(?:mp\/|app\/)?reader(?:\/|$)/,
  };

  /** body 带有该类名表示微信读书处于日间模式 */
  const DAY_CLASS = 'wr_whiteTheme';

  const SEL = {
    /** 右侧悬浮按钮栏 */
    controls: '.readerControls',
    /** 双栏翻页模式的根节点类名 */
    horizontalClass: 'wr_horizontalReader',
    /** 出现、消失时需要重新检查挂载状态的外壳节点 */
    shell: '.readerControls, .readerContent, .app_content, .wr_horizontalReader, .renderTargetContainer',
    /** 从 DOM 反查阅读器 Vue 实例的起点 */
    vmRoots: '.readerContent, .app_content, .wr_horizontalReader, .renderTargetContainer',
    /** 正文画布的祖先 */
    bookCanvas: '.wr_canvasContainer, .renderTargetContainer, .readerChapterContent',
    /** 只用于测量排版、不会显示出来的正文 */
    offstage: '.preRenderContainer, .preRenderContent',
    /** 双栏模式里放正文的那块纸 */
    spread: '.readerChapterContent',
    /** 正文里自带点击行为、不能被划线层挡住的元素 */
    nativeInteractive: '.reader_footer_note, a[href], button',
    /** 正文插图 */
    image: 'img',
    /** 书籍自带的色块 */
    decoration: '.wr_decoration.wr_readerBackground_opacity',
    /** 顶栏里的书名 */
    bookTitle: '.readerTopBar_title_link',
    /** 原生浮层的宿主 */
    floatHost: '.wr_float_panel_container',
  };

  /** 滚动阅读器组件的 name */
  const READER_COMPONENT = 'reader';

  const STORE$1 = {
    module: 'bookReviewNew',
    syncUnderlines: 'ACTION_SYNC_BOOK_UNDERLINE',
    syncReviews: 'ACTION_SYNC_BOOK_UNDERLINE_REVIEWS',
    syncUserThoughts: 'ACTION_SYNC_USER_THOUGHTS',
  };

  const API = {
    underlines: '/web/book/underlines',
    reviews: '/web/book/readReviews',
    /** 书城搜索，书名与正文都会命中 */
    searchStore: '/web/search/global',
    /** 在一本书里搜索一句话。没有阅读权限的章节只报数量，不给位置 */
    searchInBook: '/web/book/search',
    /** 整本书的热门划线，带原文、章节与位置，不受阅读权限限制 */
    hotMarks: '/web/book/bestbookmarks',
    /** 目录 */
    toc: '/web/book/chapterInfos',
  };

  /** 在 Webpack 模块源码中定位所需模块的特征 */
  const FINGERPRINT = {
    reviewModule: [API.underlines, API.reviews],
    /** 热门想法面板的作用域哈希 */
    panelScope: '8ba546d8',
    panelComponent: 'ReaderFloatReviewWithRange',
  };

  /** 微信读书自己的强调蓝（日间 / 夜间） */
  const NATIVE_BLUES = ['#1b88ee', '#0097ff'];

  const CACHE_LIMIT = 128;

  /**
   * 解析 Canvas 归一化后的颜色字符串。
   * 规范规定 fillStyle 读出来只会是 #rrggbb、rgba(...) 或 color(srgb ...)。
   * @param {string} value
   * @returns {(Rgb & { a: number }) | null}
   */
  function parseCanvasColor(value) {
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
  function isChromatic(c) {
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
  function createTextMapper(palette, keepBookColors) {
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

  /**
   * 保持包装函数与原生方法相同的 name 与 length，降低被站点特性检测或监控脚本误判的可能。
   * @template {Function} F
   * @param {F} wrapped
   * @param {Function} native
   * @param {string} [name]
   * @returns {F}
   */
  function disguise(wrapped, native, name = native.name) {
    try {
      Object.defineProperty(wrapped, 'name', { value: name, configurable: true });
      Object.defineProperty(wrapped, 'length', { value: native.length, configurable: true });
    } catch {
      /* 极少数环境禁止重定义函数元属性时忽略 */
    }
    return wrapped;
  }

  const DEBUG_KEY = 'wrp_debug';
  const MAX_RECORDS = 20;
  const MAX_MESSAGE_LENGTH = 240;

  /** @type {{ stage: string, message: string, at: string }[]} */
  const records = [];

  function isDebugEnabled() {
    try {
      return localStorage.getItem(DEBUG_KEY) === '1';
    } catch {
      return false;
    }
  }

  /**
   * 截断过长异常并脱敏 URL 查询参数，避免页面内其他脚本通过公开诊断接口读取敏感信息。
   * @param {string} raw
   */
  function sanitizeMessage(raw) {
    const masked = raw.replace(/\?[^\s"'<>)]+/g, '?[redacted]');
    return masked.length > MAX_MESSAGE_LENGTH ? `${masked.slice(0, MAX_MESSAGE_LENGTH)}…` : masked;
  }

  /** @param {string} stage @param {unknown} [detail] */
  function debug(stage, detail) {
    if (isDebugEnabled()) console.debug(`[weread-styler] ${stage}`, detail ?? '');
  }

  /**
   * 记录一次已被处理的异常。它们不会打扰读者，但会出现在「复制诊断信息」里。
   * @param {string} stage
   * @param {unknown} error
   */
  function report(stage, error) {
    const raw = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
    const message = sanitizeMessage(raw);
    const last = records[records.length - 1];
    if (!last || last.stage !== stage || last.message !== message) {
      records.push({ stage, message, at: new Date().toISOString() });
      if (records.length > MAX_RECORDS) records.shift();
    }
    debug(stage, error);
  }

  function recentErrors() {
    return records.map((entry) => ({ ...entry }));
  }

  /** 连续出错达到该次数后停用着色，把画布完全交还给站点 */
  const MAX_FAILURES$1 = 5;

  /** 使用 WeakSet 记录正文画布上下文，既不在 DOM 节点上留下自定义属性，又省去逐字读取 ctx.canvas 的绑定开销 */
  const bookContexts = new WeakSet();

  /** @type {((style: string) => string) | null} */
  let mapper = null;
  let mapperEpoch = 0;
  let failures = 0;
  let installed$1 = false;

  /** 开始画一段字之前调用，见 ink.js @type {((ctx: CanvasRenderingContext2D) => void) | null} */
  let onBurst = null;
  /** 正在画的画布。换了画布、换了配色或擦除过，都算新的一段 @type {CanvasRenderingContext2D | null} */
  let burstContext = null;
  let burstEpoch = -1;

  /** @param {typeof onBurst} next 传 null 停止 */
  function watchBursts(next) {
    onBurst = next;
    burstContext = null;
  }

  /** 下一个字算作新的一段 */
  function endBurst() {
    burstContext = null;
  }

  /** 当前是第几套配色 */
  const colorEpoch = () => mapperEpoch;

  /** @param {CanvasRenderingContext2D} ctx */
  function startBurst(ctx) {
    try {
      onBurst?.(ctx);
    } catch (error) {
      report('canvas.burst', error);
    }
    // onBurst 可能刚刚换过配色，因此在它之后记录
    burstContext = ctx;
    burstEpoch = mapperEpoch;
  }

  /** 记录画上去的文字，见 text-ledger.js @type {((ctx: CanvasRenderingContext2D, text: string, x: number, y: number) => void) | null} */
  let recorder = null;

  /** @param {typeof recorder} next 传 null 停止记录 */
  function setTextRecorder(next) {
    recorder = next;
  }

  /** @param {typeof mapper} next 传 null 表示恢复原书颜色 */
  function setTextMapper(next) {
    mapper = failures < MAX_FAILURES$1 ? next : null;
    mapperEpoch++;
  }

  function canvasHookState() {
    if (!installed$1) return 'missing';
    return failures >= MAX_FAILURES$1 ? 'tripped' : 'ok';
  }

  /** @param {any} ctx */
  function markBookContext(ctx) {
    // 只缓存正命中：阅读器会复用画布，负缓存可能让它移入正文后永久漏掉。
    // OffscreenCanvas 没有 closest；尚未挂到文档的正文画布仍可通过祖先识别。
    const canvas = ctx?.canvas;
    if (!canvas || typeof canvas.closest !== 'function' || !canvas.closest(SEL.bookCanvas)) return false;
    bookContexts.add(ctx);
    return true;
  }

  /** @param {CanvasRenderingContext2D} ctx */
  const isBookContext = (ctx) => bookContexts.has(ctx) || markBookContext(ctx);

  /**
   * 正文由 Canvas 绘制，CSS 改不了字色，因此在绘制文字的瞬间换色，画完立即还原。
   * 站点读到的 fillStyle / strokeStyle 始终是它自己设置的值。
   * @param {any} proto
   * @param {'fillText' | 'strokeText'} method
   * @param {'fillStyle' | 'strokeStyle'} styleProp
   */
  function wrap(proto, method, styleProp) {
    const native = proto[method];
    if (typeof native !== 'function') return;

    /** 单槽热缓存：正文连续成千上万字使用同一颜色，直接命中可跳过函数调用与 Map 查找；离开阅读页时随 epoch 立即失效 */
    let cachedEpoch = -1;
    let lastIn = '';
    let lastOut = '';

    const wrapped = /** @this {any} */ function (/** @type {string} */ text, /** @type {number} */ x, /** @type {number} */ y) {
      if (onBurst !== null && (this !== burstContext || burstEpoch !== mapperEpoch)) startBurst(this);
      if (recorder !== null && method === 'fillText') recorder(this, text, x, y);
      if (mapper === null || (!bookContexts.has(this) && !markBookContext(this))) {
        return arguments.length === 3 ? native.call(this, text, x, y) : native.apply(this, arguments);
      }

      const original = this[styleProp];
      let mapped = original;
      // 渐变、图案不是字符串，保持原样
      if (typeof original === 'string') {
        if (cachedEpoch === mapperEpoch && original === lastIn) {
          mapped = lastOut;
        } else {
          try {
            mapped = mapper(original);
            if (failures) failures = 0;
            cachedEpoch = mapperEpoch;
            lastIn = original;
            lastOut = mapped;
          } catch (error) {
            report('canvas', error);
            if (++failures >= MAX_FAILURES$1) mapper = null;
          }
        }
      }
      if (mapped === original) {
        return arguments.length === 3 ? native.call(this, text, x, y) : native.apply(this, arguments);
      }

      this[styleProp] = mapped;
      try {
        return arguments.length === 3 ? native.call(this, text, x, y) : native.apply(this, arguments);
      } finally {
        this[styleProp] = original;
      }
    };

    proto[method] = disguise(wrapped, native, method);
  }

  function installCanvasHook() {
    const proto = window.CanvasRenderingContext2D?.prototype;
    if (!proto || installed$1) return;
    installed$1 = true;
    wrap(proto, 'fillText', 'fillStyle');
    wrap(proto, 'strokeText', 'strokeStyle');
  }

  /** @typedef {{ cancel(): void }} Handle */

  /**
   * 在浏览器空闲时执行。Safari 没有 requestIdleCallback，退回到短定时器。
   * @param {(deadline: { timeRemaining(): number }) => void} task
   * @param {number} timeout
   * @returns {Handle}
   */
  function whenIdle(task, timeout) {
    if (typeof requestIdleCallback === 'function') {
      const id = requestIdleCallback(task, { timeout });
      return { cancel: () => cancelIdleCallback(id) };
    }
    const id = setTimeout(() => {
      const end = performance.now() + 8;
      task({ timeRemaining: () => Math.max(0, end - performance.now()) });
    }, 48);
    return { cancel: () => clearTimeout(id) };
  }

  /**
   * 同一帧内的多次调用合并为一次。
   * @param {() => void} task
   * @returns {{ schedule(): void, cancel(): void, readonly pending: boolean }}
   */
  function perFrame(task) {
    let id = 0;
    return {
      schedule() {
        if (id) return;
        id = requestAnimationFrame(() => {
          id = 0;
          task();
        });
      },
      cancel() {
        if (id) cancelAnimationFrame(id);
        id = 0;
      },
      get pending() {
        return id !== 0;
      },
    };
  }

  /**
   * 站内 Vuex action 不接受 AbortSignal，单靠 abort() 无法让它超时，
   * 因此用竞速保证等待一定会结束。
   * @template T
   * @param {Promise<T>} promise
   * @param {number} ms
   * @param {AbortController} [controller]
   * @returns {Promise<T>}
   */
  function withTimeout(promise, ms, controller) {
    /** @type {ReturnType<typeof setTimeout>} */
    let timer;
    /** @type {Promise<never>} */
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => {
        const error = new Error(`超过 ${ms}ms 未响应`);
        error.name = 'TimeoutError';
        reject(error);
        controller?.abort();
      }, ms);
    });
    return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
  }

  /**
   * 感知画布内容被擦除、盖住，或从别的画布贴过来。
   * 画布画完只剩像素，要知道上面「此刻」有什么，除了记下画过的字，还得知道哪些已经不在了。
   *
   * @typedef {{ left: number, top: number, right: number, bottom: number }} Region 画布像素坐标
   * @typedef {{
   *   wipe(canvas: HTMLCanvasElement): void,
   *   erase?(canvas: HTMLCanvasElement, region: Region): void,
   *   copy?(ctx: CanvasRenderingContext2D, args: any[]): void,
   * }} EraseListener wipe 整块清空或盖住；erase 擦去一部分；copy 用 drawImage 贴图
   */

  /** @type {Set<EraseListener>} */
  const listeners = new Set();
  let installed = false;

  /** @param {string} style 是否完全不透明 */
  const isOpaque = (style) => /^#[\da-f]{6}$|^rgb\(/i.test(style);

  /** @param {(listener: EraseListener) => void} task 出错不能影响站点绘制 */
  function notify(task) {
    endBurst();
    for (const listener of listeners) {
      try {
        task(listener);
      } catch (error) {
        report('canvasErase', error);
      }
    }
  }

  /** @param {CanvasRenderingContext2D} ctx @param {number[]} rect @param {boolean} wholeOnly */
  function onErase(ctx, [x, y, w, h], wholeOnly) {
    const { canvas } = ctx;
    const m = ctx.getTransform();
    const [left, right] = [m.a * x + m.e, m.a * (x + w) + m.e].sort((a, b) => a - b);
    const [top, bottom] = [m.d * y + m.f, m.d * (y + h) + m.f].sort((a, b) => a - b);
    const isWhole = left <= 1 && top <= 1 && right >= canvas.width - 1 && bottom >= canvas.height - 1;
    if (isWhole) notify((l) => l.wipe(canvas));
    else if (!wholeOnly) notify((l) => l.erase?.(canvas, { left, top, right, bottom }));
  }

  function install() {
    if (installed) return;
    installed = true;
    const ctxProto = /** @type {any} */ (CanvasRenderingContext2D.prototype);
    /** @type {Record<string, (ctx: CanvasRenderingContext2D, args: any[]) => void>} */
    const handlers = {
      clearRect: (ctx, args) => onErase(ctx, args, false),
      // 涂上不透明的底色，等于把原来的内容盖住
      fillRect: (ctx, args) => ctx.globalAlpha === 1 && isOpaque(String(ctx.fillStyle)) && onErase(ctx, args, true),
      drawImage: (ctx, args) => notify((l) => l.copy?.(ctx, args)),
      reset: (ctx) => notify((l) => l.wipe(ctx.canvas)),
    };
    for (const [method, handle] of Object.entries(handlers)) {
      const native = ctxProto[method];
      if (typeof native !== 'function') continue;
      const wrapped = /** @this {CanvasRenderingContext2D} */ function () {
        if (listeners.size) {
          try {
            handle(this, [...arguments]);
          } catch (error) {
            report('canvasErase', error);
          }
        }
        return native.apply(this, arguments);
      };
      ctxProto[method] = disguise(wrapped, native, method);
    }
    // 给画布设置宽高时，即使数值不变，内容也会被清空
    for (const side of /** @type {const} */ (['width', 'height'])) {
      const descriptor = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, side);
      const native = descriptor?.set;
      if (!descriptor?.configurable || !native) continue;
      const set = /** @this {HTMLCanvasElement} */ function (/** @type {number} */ value) {
        native.call(this, value);
        if (listeners.size) notify((l) => l.wipe(this));
      };
      Object.defineProperty(HTMLCanvasElement.prototype, side, { ...descriptor, set: disguise(set, native) });
    }
  }

  /** @param {EraseListener} listener 重复登记无妨。没有人关心时，每次擦除只多一次判断 */
  function watchErase(listener) {
    install();
    listeners.add(listener);
  }

  /** @param {EraseListener} listener */
  function unwatchErase(listener) {
    listeners.delete(listener);
  }

  /** 判断哪些画布是读者此刻看得见的 */

  /** @typedef {{ canvas: HTMLCanvasElement, box: DOMRect }} Placed */

  /** @param {HTMLCanvasElement} canvas */
  function isShown(canvas) {
    if (!canvas.isConnected || !canvas.width || !canvas.height) return false;
    if (typeof canvas.checkVisibility === 'function') {
      return canvas.checkVisibility({ opacityProperty: true, visibilityProperty: true });
    }
    return canvas.getClientRects().length > 0 && getComputedStyle(canvas).visibility !== 'hidden';
  }

  /** @param {HTMLCanvasElement[]} canvases @returns {Placed[]} */
  const place = (canvases) => canvases.filter(isShown).map((canvas) => ({ canvas, box: canvas.getBoundingClientRect() }));

  /** @param {Placed} item */
  const isInWindow = ({ box }) => box.right > 0 && box.bottom > 0 && box.left < window.innerWidth && box.top < window.innerHeight;

  /**
   * 前后几页可能叠放在同一个位置，只有最上面的看得见
   * @param {Placed[]} items
   */
  function dropCovered(items) {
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

  /**
   * 墨色核对：眼前每块画布上的字，都必须是用当前这套配色画的。
   *
   * 画布画完就只剩像素，换了配色只能请站点重画一遍。但站点可能正画到一半，可能把短时间内的几次重绘合并成一次，
   * 也可能觉得内容没变而不画；预先画好的前后几页更不会跟着重画。所以这里不假设一次重绘一定有效，
   * 而是记下每块画布上的字是用第几套配色画的，重绘之后核对，没有换过来就再请一次。
   *
   * @typedef {{ oldest: number | null, latest: number }} Mark
   *   oldest 是画布上现存最早的字所用的配色，没有字时为 null；latest 是最近一次画字所用的配色
   */

  /** 换了配色，或读者翻页、滚动之后，每隔这么久核对一次，全部换过来就停 */
  const CHECK_DELAYS_MS = [120, 240, 400, 900, 1800];
  /** 每换一次配色，同一块画布最多请站点重画几次，两次之间至少隔多久 */
  const MAX_TRIES = 8;
  const TRY_INTERVAL_MS = 100;
  /** 请了几次、过了多久仍然一个字都没重画，就改用触发窗口缩放的办法 */
  const NUDGE_TRIES = 3;
  const NUDGE_AFTER_MS = 700;
  /** 可能让另一块画布露出来的操作 */
  const STIR_EVENTS = ['scroll', 'wheel', 'click', 'keydown', 'touchend'];

  const CANVAS_SELECTOR = SEL.bookCanvas.split(',').map((s) => `${s.trim()} canvas`).join();

  /** @param {{ repaint(): void, beforeDraw(): void }} deps beforeDraw 在站点每次开始画字前调用 */
  function createInkKeeper({ repaint, beforeDraw }) {
    /** @type {WeakMap<HTMLCanvasElement, Mark>} */
    let marks = new WeakMap();
    /** 换成当前配色以来，请站点重画过几次、最近一次在什么时候 @type {WeakMap<HTMLCanvasElement, { count: number, at: number }>} */
    let tries = new WeakMap();
    let changedAt = 0;
    /** 开始记录之前就已经在页面上的画布，上面可能有没见过的字 @type {WeakSet<HTMLCanvasElement>} */
    let inherited = new WeakSet();
    /** @type {ReturnType<typeof setTimeout> | undefined} */
    let timer;
    let isStarted = false;
    let nudgedAt = -1;
    let isListening = false;

    const bookCanvases = () =>
      /** @type {HTMLCanvasElement[]} */ ([...document.querySelectorAll(CANVAS_SELECTOR)]).filter((c) => !c.closest(SEL.offstage));
    const shownCanvases = () => dropCovered(place(bookCanvases()).filter(isInWindow)).map(({ canvas }) => canvas);

    /** @param {HTMLCanvasElement} canvas */
    function isOutdated(canvas) {
      if ((tries.get(canvas)?.count ?? 0) >= MAX_TRIES) return false;
      const mark = marks.get(canvas);
      return mark ? mark.oldest !== null && mark.oldest !== colorEpoch() : inherited.has(canvas);
    }

    /** @param {HTMLCanvasElement[]} canvases @param {boolean} [includeUnseen] 从没见画过字的也算上 */
    function repaintIfOutdated(canvases, includeUnseen = false) {
      const now = performance.now();
      const outdated = canvases.filter((c) => isOutdated(c) || (includeUnseen && !marks.has(c)));
      const due = outdated.filter((c) => now - (tries.get(c)?.at ?? -Infinity) >= TRY_INTERVAL_MS);
      if (!due.length) return;
      for (const canvas of due) tries.set(canvas, { count: (tries.get(canvas)?.count ?? 0) + 1, at: now });
      repaint();
    }

    /** 请求重绘完全没有回应时，让站点以为窗口大小变了：它必须处理这种情况，会重新画出整页 */
    function nudge() {
      if (nudgedAt === colorEpoch() || performance.now() - changedAt < NUDGE_AFTER_MS) return;
      const isIgnored = (/** @type {HTMLCanvasElement} */ canvas) =>
        isOutdated(canvas) && marks.get(canvas)?.latest !== colorEpoch() && (tries.get(canvas)?.count ?? 0) >= NUDGE_TRIES;
      if (!shownCanvases().some(isIgnored)) return;
      nudgedAt = colorEpoch();
      window.dispatchEvent(new Event('resize'));
    }

    /** @param {number} [round] */
    function follow(round = 0) {
      clearTimeout(timer);
      timer = setTimeout(() => {
        nudge();
        repaintIfOutdated(shownCanvases());
        // 看不见的画布先不管，等它露出来再处理
        const isDone = !bookCanvases().some(isOutdated);
        listen(!isDone);
        if (!isDone && round + 1 < CHECK_DELAYS_MS.length) follow(round + 1);
      }, CHECK_DELAYS_MS[round]);
    }

    const stir = perFrame(() => {
      nudge();
      repaintIfOutdated(shownCanvases());
      follow();
    });

    /** @param {boolean} on 还有没换过来的画布时，才留意读者的操作 */
    function listen(on) {
      if (on === isListening) return;
      isListening = on;
      const options = { capture: true, passive: true };
      for (const type of STIR_EVENTS) {
        if (on) window.addEventListener(type, stir.schedule, options);
        else window.removeEventListener(type, stir.schedule, options);
      }
    }

    const refresh = perFrame(() => {
      repaintIfOutdated(bookCanvases(), true);
      follow();
    });

    /** @param {CanvasRenderingContext2D} ctx */
    function onBurst(ctx) {
      beforeDraw();
      if (!isBookContext(ctx)) return;
      const mark = marks.get(ctx.canvas);
      if (mark && mark.oldest !== null) mark.latest = colorEpoch();
      else marks.set(ctx.canvas, { oldest: colorEpoch(), latest: colorEpoch() });
    }

    /** @type {import('./canvas-erase.js').EraseListener} */
    const eraser = {
      wipe: (canvas) => void marks.set(canvas, { oldest: null, latest: colorEpoch() }),
      copy(ctx, [source]) {
        const from = source instanceof HTMLCanvasElement ? marks.get(source) : undefined;
        if (!from || from.oldest === null || source === ctx.canvas) return;
        const to = marks.get(ctx.canvas);
        marks.set(ctx.canvas, { oldest: Math.min(from.oldest, to?.oldest ?? Infinity), latest: Math.max(from.latest, to?.latest ?? 0) });
      },
    };

    return {
      /** 进入阅读页，开始记录 */
      start() {
        if (isStarted) return;
        isStarted = true;
        inherited = new WeakSet(bookCanvases());
        watchBursts(onBurst);
        watchErase(eraser);
      },
      /** 离开阅读页 */
      stop() {
        isStarted = false;
        watchBursts(null);
        unwatchErase(eraser);
        refresh.cancel();
        stir.cancel();
        clearTimeout(timer);
        listen(false);
        marks = new WeakMap();
        tries = new WeakMap();
      },
      /** 配色刚刚换过：下一帧重绘，同一帧内多次调用只执行一次。站点自己已经用新颜色画好的，不再重复 */
      changed() {
        tries = new WeakMap();
        changedAt = performance.now();
        refresh.schedule();
      },
      /** 配色刚刚换过，并且要在这一刻就画好（用于整页淡化） */
      changedNow() {
        refresh.cancel();
        tries = new WeakMap();
        changedAt = performance.now();
        repaint();
        follow();
      },
      /** 只有数量，用于诊断 */
      diagnostics() {
        const canvases = bookCanvases();
        const outdated = canvases.filter((c) => (marks.get(c)?.oldest ?? colorEpoch()) !== colorEpoch());
        return { canvases: canvases.length, outdated: outdated.length };
      },
    };
  }

  /**
   * 「全天一套」与「日夜分开」两种用法共用的读写逻辑。
   * 日夜分开时，读者看到的是哪一套，改动就落在哪一套上。
   *
   * @typedef {import('./schema.js').Settings} Settings
   * @typedef {import('./schema.js').Slot} Slot
   */

  /** @param {Settings} s @param {boolean} isDay @returns {Slot} */
  function activeSlot(s, isDay) {
    return s.followDayNight ? (isDay ? s.day : s.night) : s;
  }

  /** @param {Settings} s @param {boolean} isDay @param {Partial<Slot>} change @returns {Partial<Settings>} */
  function patchSlot(s, isDay, change) {
    if (!s.followDayNight) return change;
    return isDay ? { day: { ...s.day, ...change } } : { night: { ...s.night, ...change } };
  }

  /**
   * 打开或关闭「日夜分开」。当前看到的配色保持不变，不会因为拨动开关而跳变。
   * @param {Settings} s @param {boolean} isDay @param {boolean} follow @returns {Partial<Settings>}
   */
  function patchFollow(s, isDay, follow) {
    const { themeId, customBg, customText } = activeSlot(s, isDay);
    const slot = { themeId, customBg, customText };
    if (!follow) return { followDayNight: false, ...slot };
    return { followDayNight: true, [isDay ? 'day' : 'night']: slot };
  }

  const ATTR = 'data-wrp-crossfade';

  /** @type {any} */
  let running = null;

  /**
   * 用整页交叉淡化呈现一次外观变化。
   *
   * 正文是 Canvas，给背景加 CSS 过渡会出现「背景在渐变、文字已跳变」的错位；
   * View Transition 对前后两帧整体淡化，画布与界面同步。不支持或读者要求减少
   * 动态效果时，直接切换。
   * @param {() => void} update
   */
  function crossfade(update) {
    const doc = /** @type {any} */ (document);
    running?.skipTransition();
    if (
      typeof doc.startViewTransition !== 'function' ||
      document.visibilityState !== 'visible' ||
      matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      update();
      return;
    }

    const root = document.documentElement;
    root.setAttribute(ATTR, '');
    let transition;
    try {
      transition = doc.startViewTransition(update);
    } catch (error) {
      root.removeAttribute(ATTR);
      report('crossfade', error);
      update();
      return;
    }
    running = transition;
    // 被新的切换跳过时 ready 会拒绝，属于正常情况
    transition.ready.catch(() => {});
    transition.finished
      .catch((/** @type {unknown} */ error) => report('crossfade', error))
      .finally(() => {
        if (running !== transition) return;
        running = null;
        root.removeAttribute(ATTR);
      });
  }

  /** 写在 <html> 上的变量与属性。值未变化时不写入，避免无谓的整页样式重算。 */

  const PREFIX = '--wrp-';
  /** @type {Map<string, string>} */
  const applied = new Map();

  /** @param {string} name @param {string | null} value */
  function setRootVar(name, value) {
    if ((applied.get(name) ?? null) === value) return;
    const { style } = document.documentElement;
    if (value === null) {
      applied.delete(name);
      style.removeProperty(PREFIX + name);
    } else {
      applied.set(name, value);
      style.setProperty(PREFIX + name, value);
    }
  }

  /** @param {string} name @param {string | null} value */
  function setRootAttr(name, value) {
    const root = document.documentElement;
    if (root.getAttribute(name) === value) return;
    if (value === null) root.removeAttribute(name);
    else root.setAttribute(name, value);
  }

  /** 离开阅读页时清空，不在书架等页面留下任何痕迹 @param {string[]} attrs */
  function clearRoot(attrs) {
    for (const name of [...applied.keys()]) setRootVar(name, null);
    for (const name of attrs) setRootAttr(name, null);
  }

  const NEUTRAL_LINE = { r: 120, g: 126, b: 136 };

  const isNativeDay = () => document.body?.classList.contains(DAY_CLASS) ?? true;

  /** 一套配色对应的纸与墨；「原生默认」返回 null @param {Slot} slot */
  function colorsOf({ themeId, customBg, customText }) {
    if (themeId === CUSTOM_ID) return { bg: customBg, text: customText };
    const paper = findPaper(themeId);
    return paper && { bg: paper.bg, text: paper.text };
  }

  /**
   * 把设置变成页面外观：CSS 变量、根节点属性、正文画布颜色。
   * @param {{ getSettings(): Settings, repaint(): void }} deps
   */
  function createAppearance({ getSettings, repaint }) {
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

  /**
   * 导入的书对应书城里的哪一本。只保存在本机，自动匹配的结果也记下来，下次打开不必重新查找。
   *
   * @typedef {import('./library.js').Book} Book
   * @typedef {(Book & { manual?: boolean, volumes?: Book[], off?: undefined }) | { off: true }} Binding
   *   off 表示读者选择不显示这本书的想法；volumes 是分卷出版时的其他几本
   */

  const STORAGE_KEY$1 = 'wr_style_thoughts_books_v1';
  const CAPACITY$1 = 200;
  const MAX_TEXT = 120;

  /** @param {any} raw @returns {Book | null} */
  function toBook$2(raw) {
    if (typeof raw?.id !== 'string' || !/^[\w-]{1,128}$/.test(raw.id)) return null;
    const text = (/** @type {unknown} */ v) => (typeof v === 'string' ? v.slice(0, MAX_TEXT) : '');
    return { id: raw.id, title: text(raw.title), author: text(raw.author) };
  }

  /** @param {any} raw @returns {Binding | null} */
  function sanitize$1(raw) {
    if (raw?.off === true) return { off: true };
    const book = toBook$2(raw);
    if (!book) return null;
    const volumes = /** @type {Book[]} */ (Array.isArray(raw.volumes) ? raw.volumes.map(toBook$2).filter(Boolean) : []);
    return { ...book, manual: raw.manual === true, ...(volumes.length && { volumes }) };
  }

  /** @param {Storage | null} storage */
  function createBindings(storage) {
    /** 每次都重新读取，多个标签页之间不会互相覆盖 @returns {Map<string, any>} */
    function load() {
      try {
        const entries = JSON.parse(storage?.getItem(STORAGE_KEY$1) || '[]');
        return new Map(Array.isArray(entries) ? entries.filter((e) => Array.isArray(e) && typeof e[0] === 'string') : []);
      } catch (error) {
        report('bindings.load', error);
        return new Map();
      }
    }

    /** 写不进存储时，至少在本次访问内有效 @type {Map<string, Binding | null>} */
    const session = new Map();

    return {
      /** @param {string} bookId @returns {Binding | null} */
      get(bookId) {
        return sanitize$1(load().get(bookId)) ?? session.get(bookId) ?? null;
      },
      /** @param {string} bookId @param {Binding | null} binding 传 null 恢复自动匹配 */
      set(bookId, binding) {
        const clean = binding && sanitize$1(binding);
        session.delete(bookId);
        const entries = load();
        entries.delete(bookId);
        if (clean) entries.set(bookId, clean);
        try {
          if (!storage) throw new Error('存储不可用');
          storage.setItem(STORAGE_KEY$1, JSON.stringify([...entries].slice(-CAPACITY$1)));
        } catch (error) {
          report('bindings.save', error);
          session.set(bookId, clean);
        }
      },
    };
  }

  /**
   * 按章节缓存想法范围，来回翻章时不必重复请求。
   * 有数量上限与有效期，过期后重新获取，读者能看到新增的想法。
   * @template T
   */
  class ChapterCache {
    /** @param {number} capacity @param {number} ttl 毫秒 @param {() => number} [now] */
    constructor(capacity, ttl, now = Date.now) {
      this.capacity = capacity;
      this.ttl = ttl;
      this.now = now;
      /** @type {Map<string, { value: T, at: number }>} */
      this.entries = new Map();
    }

    /** @param {string} key @returns {T | undefined} */
    get(key) {
      const entry = this.entries.get(key);
      if (!entry) return undefined;
      this.entries.delete(key);
      if (this.now() - entry.at > this.ttl) return undefined;
      this.entries.set(key, entry); // 移到末尾，表示最近使用
      return entry.value;
    }

    /** @param {string} key @param {T} value */
    set(key, value) {
      this.entries.delete(key);
      this.entries.set(key, { value, at: this.now() });
      if (this.entries.size > this.capacity) {
        this.entries.delete(/** @type {string} */ (this.entries.keys().next().value));
      }
    }

    /** @param {string} key */
    delete(key) {
      this.entries.delete(key);
    }

    /** @param {(key: string) => boolean} matches */
    deleteWhere(matches) {
      for (const key of [...this.entries.keys()]) if (matches(key)) this.entries.delete(key);
    }
  }

  /**
   * 已经从书城取到的东西：热门划线、目录、各章的划线与原文。滚动与双栏两种模式共用，并存进本机。
   *
   * 划线原文不会变，取过一次就不必再取：翻回来、切换阅读模式、下次再打开，
   * 或者导入的两章对应着书城版的同一章时，都直接使用。
   *
   * @typedef {import('./library.js').Library} Library
   * @typedef {import('./library.js').Underline} Underline
   * @typedef {import('./library.js').HotMark} HotMark
   * @typedef {import('./library.js').TocItem} TocItem
   * @typedef {import('./locate.js').Quote} Quote
   * @typedef {{ underlines: Underline[], quotes: Map<string, Quote | null>, isPartial?: boolean }} StoredChapter
   *   quotes 以位置为键，值为 null 表示问过但取不到原文；isPartial 划线接口没有取到，暂时只有热门划线
   */

  const DAY_MS = 24 * 60 * 60 * 1000;
  /** 书友会不断划新的线，隔一段时间重新取一次 */
  const FRESH_MS = { marks: 7 * DAY_MS, toc: 30 * DAY_MS, chapter: DAY_MS };

  /** @param {{ start: number, end: number }} range */
  const rangeKey = ({ start, end }) => `${start}-${end}`;

  /** @param {{ library: Library, vault: import('./vault.js').Vault }} deps */
  function createArchive({ library, vault }) {
    const memory = {
      /** @type {ChapterCache<HotMark[]>} */ marks: new ChapterCache(12, FRESH_MS.marks),
      /** @type {ChapterCache<TocItem[]>} */ toc: new ChapterCache(12, FRESH_MS.toc),
      /** @type {ChapterCache<StoredChapter>} */ chapter: new ChapterCache(64, FRESH_MS.chapter),
    };
    /** 同一份内容同时只取一次 @type {Map<string, Promise<any>>} */
    const running = new Map();

    /**
     * 内存 → 本机 → 接口。接口取不到时，过期的也拿来用。
     * @template T
     * @param {'marks' | 'toc' | 'chapter'} kind @param {string} id @param {() => Promise<T>} fetchIt
     * @param {{ pack?: (value: T) => unknown, unpack?: (raw: any) => T }} [codec] @returns {Promise<T>}
     */
    async function obtain(kind, id, fetchIt, { pack = (v) => v, unpack = (raw) => raw } = {}) {
      const cache = /** @type {ChapterCache<any>} */ (memory[kind]);
      const known = cache.get(id);
      if (known) return known;
      const key = `${kind}|${id}`;
      const pending = running.get(key);
      if (pending) return pending;
      const task = (async () => {
        const saved = await vault.get(key);
        /** @type {T} */
        let value;
        if (saved && Date.now() - saved.at < FRESH_MS[kind]) value = unpack(saved.value);
        else {
          try {
            value = await fetchIt();
            // 不完整的只在本次使用，下次打开重新取
            if (!(/** @type {any} */ (value).isPartial)) void vault.set(key, pack(value));
          } catch (error) {
            if (!saved) throw error;
            report(`archive.${kind}`, error);
            value = unpack(saved.value);
          }
        }
        cache.set(id, value);
        return value;
      })();
      running.set(key, task);
      try {
        return await task;
      } finally {
        running.delete(key);
      }
    }

    /** @param {StoredChapter} chapter */
    const pack = ({ underlines, quotes }) => ({ underlines, quotes: [...quotes] });
    /** @param {any} raw @returns {StoredChapter} */
    const unpack = ({ underlines, quotes }) => ({ underlines, quotes: new Map(quotes) });
    /** @param {string} book @param {number} uid */
    const get = (book, uid) => memory.chapter.get(`${book}|${uid}`);

    /** 整本书的热门划线 @param {string} book @param {AbortSignal} signal */
    const marks = (book, signal) => obtain('marks', book, () => library.hotMarks(book, signal));

    return {
      marks,
      /** 不发请求，没有取过时返回空 @param {string} book */
      knownMarks: (book) => memory.marks.get(book) ?? [],

      /** @param {string} book @param {AbortSignal} signal */
      toc: (book, signal) => obtain('toc', book, () => library.toc(book, signal)),

      /** 不发请求，没有取过时返回 undefined */
      get,

      /**
       * 一章里带想法的位置。热门划线自带原文，先填进去，不必再问。
       * 划线接口取不到时，就只用热门划线。
       * @param {string} book @param {number} uid @param {AbortSignal} signal @returns {Promise<StoredChapter>}
       */
      async load(book, uid, signal) {
        const known = get(book, uid);
        if (known) return known;
        const hot = (await marks(book, signal).catch(() => [])).filter((mark) => mark.chapterUid === uid);
        signal.throwIfAborted();
        return obtain(
          'chapter',
          `${book}|${uid}`,
          async () => {
            const saved = await vault.get(`chapter|${book}|${uid}`);
            /** @type {Underline[]} */
            let underlines = [];
            let isPartial = false;
            try {
              underlines = await library.underlines(book, uid, signal);
            } catch (error) {
              signal.throwIfAborted();
              // 本机有完整的旧数据时用旧的，都没有才只用热门划线
              if (saved || !hot.length) throw error;
              isPartial = true;
              report('archive.underlines', error);
            }
            if (!underlines.length) underlines = hot.map(({ start, end, count }) => ({ start, end, count }));
            /** 以前取过的原文接着用 */
            const quotes = saved ? unpack(saved.value).quotes : new Map();
            for (const { count: _, ...quote } of hot) quotes.set(rangeKey(quote), quote);
            return { underlines, quotes, ...(isPartial && { isPartial }) };
          },
          { pack, unpack }
        );
      },

      /**
       * 记下一批问过的位置，没有取到原文的也记下来，不再追问
       * @param {string} book @param {Quote[]} quotes @param {({ chapterUid: number } & Underline)[]} asked
       */
      store(book, quotes, asked) {
        const texts = new Map(quotes.map((quote) => [`${quote.chapterUid}|${rangeKey(quote)}`, quote]));
        for (const item of asked) {
          const key = rangeKey(item);
          get(book, item.chapterUid)?.quotes.set(key, texts.get(`${item.chapterUid}|${key}`) ?? null);
        }
      },

      /** 一批取完后写进本机 @param {string} book @param {Iterable<number>} uids */
      save(book, uids) {
        for (const uid of new Set(uids)) {
          const chapter = get(book, uid);
          if (chapter && !chapter.isPartial) void vault.set(`chapter|${book}|${uid}`, pack(chapter));
        }
      },

      /** @param {string} book */
      forget(book) {
        memory.marks.delete(book);
        memory.toc.delete(book);
        memory.chapter.deleteWhere((key) => key.startsWith(`${book}|`));
        for (const kind of ['marks', 'toc', 'chapter']) void vault.deletePrefix(`${kind}|${book}`);
      },
    };
  }

  /**
   * 繁体与异体字 → 简体。
   *
   * 书城版几乎都是简体，而且搜索按字面比对：同一句话用繁体去搜，一条结果也没有。
   * 单字对照足够用来比对。少数字在简体里另有用法（如「乾坤」「著作」），单独列在 SHARED。
   *
   * 字表取自 OpenCC 的 TSCharacters 与港台异体字表，按 Apache License 2.0 使用：https://github.com/BYVoid/OpenCC
   */
  const FROM =
    '傌㑶偑㑳倲㑯儸劏劚噚喎㘚㜄媰㜏孋㠏嵾幓㥮懤慺掆㩳撝擓擽㩜棡椲樢樫殰殨瀇濧灡澾濄潚鸂燶煱獱璯䁻瞜碽磾稏穇筴籔䊷紬縳絅䋙䋚綐䋻䋹繿繸䍦䎱膞薵薳藭罃螮䙡訢鿁䜀讌貙䝼賰躎釾鏺䥱䥇鐯鐥䦛䦟騧䯀䱽鮣鰆鰌鰧䱷鳾鵁鴷鶄鶪鷉鸊龑萬與醜專業叢東絲丟兩嚴喪個箇豐臨為爲麗舉義烏樂喬習鄉書買亂瞭爭虧雲亙亞產産畝親褻嚲億僅僕從侖崙倉儀們價眾衆優會傴傘偉傳俥俔傷倀倫傖偽僞佇體餘彿傭僉俠侶僥偵側僑儈儕儂儁俁儔儼倆儷倈儉脩債傾傯僂僨償儎儻儐儲儺殭兒剋兌兗黨蘭關興茲養獸囅內岡冊寫軍農塚鼕馮沖衝決況凍凈淨悽淒準涼淩減湊凜幾鳳鳧鳬憑凱兇齣擊鑿芻劃劉則剛創刪別彆剗剄颳製剎劊㓨劌剴劑剮劍剝劇勸辦務勱動勵勁勞勢勛勳勩勻匭匱區醫韆昇陞華協單賣蔔佔盧滷鹵臥衛衞卽卻捲巹廠廳厤曆歷厲壓厭厙龎厠廁釐廂厴廈廚廄廝縣叄參蔘靉靆雙發髮變敍敘疊祇衹隻枱檯臺颱葉號嘆歎嘰籲喫閤弔衕嚮曏嚇呂嗎噸聽啓啟吳獃吶嘸囈嘔嚦唄員咼嗆嗚週詠嚨嚀噝諮鹹嚥鬨響啞噠嘵嗶噦嘩譁噲嚌噥喲脣嘜嗊嘮啢嗩喚嘖嗇囀嚙齧嘓囉嘽嘯餵噴嘍嚳囁噯噓嚶囑嚕譟囂迴團糰園睏囪圍圇國圖圓聖壙場壞塊堅墰壇壜罈罎壢垻壩塢墳墜壟壠壚壘墾堊墊埡墶壋塏堖塒塤壎堝碕塹墮壪墻牆壯聲殻殼壺壼處備復複夠頭誇夾奪奩奐奮奬獎奧姦妝粧婦媽嫵嫗媯嬀姍薑奼婁婭嬈嬌孌孃娛媧嫺嫻嫿嬰嬋嬸媼嬃嬡嬪嬙嬤孫學孿寧寶實寵審憲宮傢寬賓寢對尋導壽將爾塵嘗嚐堯尷屍儘盡侷層屓屜屆屬屢屨嶼嵗歲豈嶇崗峴嵐島巖嶺嶽崬巋嶨嶧峽嶢嶠崢巒峯嶗崍嶮嶄嶸嶔嶁巔鉅鞏巰幣佈帥師幃帳簾幟帶幀蓆幫幬幘幗冪幹榦並併倖廣莊慶牀廬廡庫應廟龐廢菴廎廩開異棄弒張彌瀰絃弳彎彈強歸噹當彔錄録彠彥彲綵徹徑徠禦憶懺誌憂唸愾懷態慫憮慪悵愴憐總懟懌戀恆卹懇噁惡慟懨愷惻惱惲悅愨慤懸慳悞憫驚懼慘懲憊愜慚憚慣癒慍憤憒願懾憖懣懶懍戇戔戲戧戰慼戩戱戶纔紮撲託釦執擴捫掃揚擾撫拋摶摳掄搶護報擔枴柺擬攏揀擁攔擰撥擇掛摯攣掗撾撻挾撓擋撟掙擠揮撏挱輓綑挩撈損撿換搗擣據擄摑擲撣摻摜攬搵撳攙擱摟揯攪蒐攜攝攄擺襬搖擯攤攖撐攆擷擼攛㩵擻攢敵敎敓斂斆數齋斕鬥斬斷鏇旂無旣舊時曠暘崑曇晝曨顯晉曬曉曄暈暉暫闇曖麯朮術硃樸機殺雜權桿槓條來楊榪盃傑鬆闆極構樅樞棗櫪梘棖槍楓梟櫃檸査檉梔柵標棧櫛櫳棟櫨櫟欄樹棲慄樣覈欒椏橈楨檔榿橋樺檜槳樁樳樑夢檮棶槤檢梲欞棊稜槨槼櫝槧槶欏樿橢槮樓欖榲櫬櫚櫸欅樧檟檻檳櫧橫檣櫻櫫櫥櫓櫞簷檁歡歟歐慾殲歿殤殘殞殮殫殯毆毀燬譭轂畢斃氈毿氌氣氫氬氳匯彙滙漢汙湯洶澐瀋溝沒灃漚瀝淪滄渢溈潙滬霑洩氾汎濘註淚澩瀧瀘濼瀉潑澤涇潔灑窪浹淺漿澆湞溮濁測澮濟瀏滻渾滸濃潯濜塗湧涗濤澇淶漣潿渦溳渙滌潤澗漲澀澱淵淥漬瀆漸澠漁滲溫遊灣溼濕濚潰濺漵漊泝遡潷滾滯灧灩灄滿瀅濾濫灤濱灘澦灕瀠瀟瀲濰潛潀瀦瀂瀾瀨瀕灝滅燈靈竈災燦煬爐燉煒熗點煉鍊熾爍爛烴燭煙煩燒燁燴燙燼熱煥燜燾熅燻愛爺牘氂犛牽犧犢狀獷獁猶狽獮獰獨狹獅獪猙獄猻獫獵獼玀豬貓蝟獻獺璣璵瑒瑪翫瑋環現瑲璽琺瓏璫琿璡璉瑣瓊瑤璦璸璿瓔瓚甕甌電畫畵暢疇癤療瘧癘瘍癧瘲瘡瘋皰痾癥癰痙癢瘂癆瘓癇癡痺癉瘮瘞瘺瘻癟癱癮癭癩癬癲皁皚皺皸盞鹽監蓋盜盤瞘眞眥矓睜睞瞼睪瞶瞞矚矯磯礬礦碭碼磚硨硯碸礪礱礫礎硜碩硤磽磑礄確磠礆礙磧磣鹼禮禡禕禰禎禱禍稟祿禪離俬禿稈鞦種祕積稱穢穠稅穌穩穡穭窮竊竅窵窯竄窩窺竇窶竪豎競篤筍筆筧箋籠籩築篳篩簹箏籌篔簽籤篠簡籙簀篋籜籮簞簫簣簍籃籛籬籪籟糴類秈糶糲粵糞糧糉糭糝餱餬餈係繫緊纍縶糹糾紆紅紂縴纖紇約級紈纊紀紉緯紜紘純紕紗綱納紝縱綸紛紙紋紡紵紖紐紓綫線紺紲紱練組紳細織終縐絆紼絀紹繹經紿綁絨結絝繞絰絎繪給絢絳絡絕絶絞統綆綃絹綉繡綌綏絛縧繼綈績緒綾緓續綺緋綽緔鞝緄繩維綿綬綳繃綢綯綹綣綜綻綰綠緑綴緇緙緗緘緬纜緹緲緝緼縕繢緦綞緞緶緱縋緩締縷編緡緣縉縛縟縝縫縗縞纏縭縊縑繽縹縵縲纓縮繆繅纈繚繕繒繮韁繾繰繯繳纘罌網羅罰罷羆羈羥羨羣翹翽翬耮耬聳恥聶聾職聹聯聵聰肅腸膚骯餚腎腫脹脅冑膽勝衚鬍朧腖臚脛膠脈膾臟髒臍腦膿臠腳脫腡臉臘醃膕齶膩靦膃騰臏羶臢緻輿捨艤艦艙艫艱艷豔藝節羋薌蕪蘆蕓蓯葦藶莧萇蒼苧囌甦蘇蘋範莖蘢蔦塋煢繭荊薦薘莢蕘蓽萴蕎薈薺盪蕩榮葷滎犖熒蕁藎蓀廕蔭蕒葒葤葯藥蒞萊蓮蒔萵薟獲穫蕕瑩鶯蒓蓴蘀蘿螢營縈蕭薩蔥蒕蕆蕢蔣蔞醟懞濛矇簑藍薊蘺蕷鎣驀虆衊薔蘞藺藹蒍薀蘄藴蘊藪蘚櫱虜慮虛蟲虯蟣蝨雖蝦蠆蝕蟻螞蠁蠶蠔蜆蠱蠣蟶蠻蟄蛺蟯螄蠐蛻蝸蠟蠅蟈蟬蠍螻蠑螿蟎蠨釁銜補錶襯袞襖嫋裊褘襪襲襏裝襠褌褳襝褲襇襉褸襤襴見觀覎規覓視覘覽覺覬覡覿覥覦覯覲覷觴觸觶誾讋譽謄訁計訂訃認譏訐訌討讓訕訖訓議訊記訒講諱謳詎訝訥許訛論訩訟諷設訪訣証證詁訶評詛識詗詐訴診詆謅詞詘詔詖譯詒誆誄試詿詩詰詼誠誅詵話誕詬詮詭詢詣諍該詳詫諢詡譸誡誣語誚誤誥誘誨誑說説誦誒請諸諏諾讀諑誹課諉諛誰諗調諂諒諄誶談讅誼謀諶諜謊諫諧謔謁謂諤諭諼讒諳諺諦謎諞諝謨讜謖謝謠謡謗諡謚謙謐謹謾謫謭譾謬譚譖譙讕譜譎讞譴譫讖穀豶貝貞負貟貢財責賢敗賬貨質販貪貧貶購貯貫貳賤賁貰貼貴貺貸貿費賀貽賊贄賈賄貲賃賂贓贜資賅贐賕賑賚賒賦賭賫齎贖賞賜贔賙賡賠賧賴賵贅賻賺賽賾贋贗讚贊贇贈贍贏贛赬趙趕趨趲躉躍蹌蹠躒踐躂蹺蹕躚躋踴躊蹤躓躑躡蹣躕躥躪躦軀車軋軌軒軑軔轉軛輪軟轟軲軻轤軸軹軼軤軫轢軺輕軾載輊轎輈輇輅較輒輔輛輦輩輝輥輞輬輟輜輳輻輯輼轀輸轡轅轄輾轆轍轔辭闢辯辮邊遼達遷過邁運還這進遠違連遲邇逕跡蹟適選遜遞邐邏踰遺遙鄧鄺鄔郵鄒鄴鄰鬱郟鄶鄭鄆酈鄖鄲酇醖醞醱醬痠釅釃釀埰寀採釋裏裡鑑鑒鑾鏨釒釓釔針鍼釘釗釙釕釷釺釧釤鈒釩釣鍆釹鍚釵鈃鈣鈈鈦鈍鈔鈡鍾鐘鈉鋇鋼鈑鈐鈅鑰欽鈞鎢鈎鉤鈧鈁鍅鈥鈄鈕鈀鈺錢鉦鉗鈷缽鉢鈳鉕鈽鈸鉞鉆鑽鉬鉭鉀鈿鈾鐵鉑鈴鑠鉛鉚鉋鈰鉉鉈鉍鈮鈹鐸鉶銬銠鉺鋩錏銪鋮鋏鋣鐃銍鐺銅鋁銱銦鎧鍘銖銑鋌銩銛鏵銓鎩鉿銚鉻銘錚銫鉸銥剷鏟銃鐋銨銀銣鑄鐒鋪鋙錸鋱鏈鏗銷鎖鋰鋥鋤鍋鋯鋨銹鏽銼鋝鋒鋅鋶鐦鐧銳鋭銻鋃鋟鋦錒錆鍺鍩錯錨錛錡鍀錁錕錩錫錮鑼錘鎚錐錦鑕鍁錈鍃鉳錇錟錠鍵鋸錳錙鍥鍈鍇鏘鍶鍔鍤鍬鍛鎪鍠鍰鎄鍍鎂鏤鎡鐨鎇鏌鎭鎮鎛鎘鑷鎲钂鎸鐫鎳錼鎿鎦鎬鎊鎰鎵鑌鎔鏢鏜鏝鏍鏰鏞鏡鏑鏃鏐鐔鐝钁鐐鏷鑥鐓鑭鐠鑹鏹鐙鑊鐳鐶鐲鎌鐮鐿鑔鑣鑞鑱鑲長門閂閃閆閈閉問闖閏闈閑閒閎間閔閌悶閘鬧閨聞闥閩閭闓閥閣閡閫鬮閱閲閬闍閾閹閶鬩閿閽閻閼闡闌闃闠闊闋闔闐闒闕闞闤隊陽陰陣階際陸隴陳陘陝隯隉隕險隨隱隸雋難僱雛彫琱鵰讎靂霧霽黴霢靄靚靝靜麪麫麵靨韃鞽韉韝韋韌韍韓韙韞韜韻頁頂頃頇項順須鬚頊頑顧頓頎頒頌頏預顱領頗頸頡頰頲頜潁熲頦頤頻頮頹頽頷頴穎顆題顒顎顓顏顔額顳顢顛顙顥纇顫顬顰顴風颺颭颮颯颶颸颼颻飀飄飆飈飛飱饗饜飠飣飢饑飥餳飩餼飪飫飭飯飲餞飾飽飼飿飴餌饒餉餄餎餃餏餅餑餖餓餒餕餜餛餡舘館餷饋餶餿饞饁饃餺餾饈饉饅饊饌饢馬馭馱馴馳驅馹駁驢駔駛駟駙駒騶駐駝駑駕驛駘驍罵駡駰驕驊駱駭駢驫驪騁驗騂駸駿騏騎騍騅騌驌驂騙騭騤騷騖驁騮騫騸驃騾驄驏驟驥驦驤髏髖髕鬢鬹魘魎魚魛魢魷魨魯魴䰾魺鮁鮃鮎鱸鮋鮓鮒鮊鮑鱟鮍鮐鮭鮚鮳鮪鮞鮦鰂鮜鱠鱭鮫鮮鮺鮝鯗鱘鯁鱺鰱鰹鯉鰣鰷鯀鯊鯇鮶鯽鯒鯖鯪鯕鯫鯡鯤鯧鯝鯢鯰鯛鯨鰺鯴鯔鱝鰈鰏鱨鯷鰛鰮鰃鰓鰐鱷鰍鰒鰉鰁鱂鯿鰠鰲鰭鰨鰥鰩鰟鰜鰳鰾鱈鱉鰻鰵鱅䲁鰼鱖鱔鱗鱒鱯鱤鱧鱣䲘鳥鳩雞鷄鳶鳴鳲鷗鴉鶬鴇鴆鴣鶇鸕鴨鴞鴦鴒鴟鴝鴛鷽鴕鷥鷙鴯鴰鵂鴴鵃鴿鸞鴻鵐鵓鸝鵑鵠鵝鵒鷳鷴鵜鵡鵲鶓鵪鵾鵯鵬鵮鶉鶊鵷鷫鶘鶡鶚鶻鶖鶿鷀鶥鶩鷊鷂鶲鶹鶺鷁鶼鶴鷖鸚鷓鷚鷯鷦鷲鷸鷺䴉鸇鷹鸌鸏鸛鸘鹺麥麩黃黌黶黷黲黽黿鼂鼉鼴齊齏齒齔齕齗齟齡齙齠齜齦齬齪齲齷龍龔龕龜䃮䥑鿓鎶後薴麼擡';
  const TO =
    '㐷㐹㐽㑇㑈㑔㑩㓥㔉㖊㖞㘎㚯㛀㛣㛤㟆㟥㡎㤘㤽㥪㧏㧐㧑㧟㧰㨫㭎㭏㭤㭴㱩㱮㲿㳔㳕㳠㳡㴋㶉㶶㶽㺍㻅䀥䁖䂵䃅䅉䅟䇲䉤䌶䌷䌸䌹䌺䌻䌼䌾䌿䍀䍁䍠䎬䏝䓓䓕䓖䓨䗖䙌䜣䜤䜧䜩䝙䞍䞐䟢䥺䥽䥾䦂䦃䦅䦶䦷䯄䯅䲝䲟䲠䲡䲢䲣䴓䴔䴕䴖䴗䴘䴙䶮万与丑专业丛东丝丢两严丧个个丰临为为丽举义乌乐乔习乡书买乱了争亏云亘亚产产亩亲亵亸亿仅仆从仑仑仓仪们价众众优会伛伞伟传伡伣伤伥伦伧伪伪伫体余佛佣佥侠侣侥侦侧侨侩侪侬俊俣俦俨俩俪俫俭修债倾偬偻偾偿傤傥傧储傩僵儿克兑兖党兰关兴兹养兽冁内冈册写军农冢冬冯冲冲决况冻净净凄凄准凉凌减凑凛几凤凫凫凭凯凶出击凿刍划刘则刚创删别别刬刭刮制刹刽刾刿剀剂剐剑剥剧劝办务劢动励劲劳势勋勋勚匀匦匮区医千升升华协单卖卜占卢卤卤卧卫卫即却卷卺厂厅历历历厉压厌厍厐厕厕厘厢厣厦厨厩厮县叁参参叆叇双发发变叙叙叠只只只台台台台叶号叹叹叽吁吃合吊同向向吓吕吗吨听启启吴呆呐呒呓呕呖呗员呙呛呜周咏咙咛咝咨咸咽哄响哑哒哓哔哕哗哗哙哜哝哟唇唛唝唠唡唢唤啧啬啭啮啮啯啰啴啸喂喷喽喾嗫嗳嘘嘤嘱噜噪嚣回团团园困囱围囵国图圆圣圹场坏块坚坛坛坛坛坛坜坝坝坞坟坠垄垅垆垒垦垩垫垭垯垱垲垴埘埙埙埚埼堑堕塆墙墙壮声壳壳壶壸处备复复够头夸夹夺奁奂奋奖奖奥奸妆妆妇妈妩妪妫妫姗姜姹娄娅娆娇娈娘娱娲娴娴婳婴婵婶媪媭嫒嫔嫱嬷孙学孪宁宝实宠审宪宫家宽宾寝对寻导寿将尔尘尝尝尧尴尸尽尽局层屃屉届属屡屦屿岁岁岂岖岗岘岚岛岩岭岳岽岿峃峄峡峣峤峥峦峰崂崃崄崭嵘嵚嵝巅巨巩巯币布帅师帏帐帘帜带帧席帮帱帻帼幂干干并并幸广庄庆床庐庑库应庙庞废庵庼廪开异弃弑张弥弥弦弪弯弹强归当当录录录彟彦彨彩彻径徕御忆忏志忧念忾怀态怂怃怄怅怆怜总怼怿恋恒恤恳恶恶恸恹恺恻恼恽悦悫悫悬悭悮悯惊惧惨惩惫惬惭惮惯愈愠愤愦愿慑慭懑懒懔戆戋戏戗战戚戬戯户才扎扑托扣执扩扪扫扬扰抚抛抟抠抡抢护报担拐拐拟拢拣拥拦拧拨择挂挚挛挜挝挞挟挠挡挢挣挤挥挦挲挽捆捝捞损捡换捣捣据掳掴掷掸掺掼揽揾揿搀搁搂搄搅搜携摄摅摆摆摇摈摊撄撑撵撷撸撺擜擞攒敌教敚敛敩数斋斓斗斩断旋旗无既旧时旷旸昆昙昼昽显晋晒晓晔晕晖暂暗暧曲术术朱朴机杀杂权杆杠条来杨杩杯杰松板极构枞枢枣枥枧枨枪枫枭柜柠查柽栀栅标栈栉栊栋栌栎栏树栖栗样核栾桠桡桢档桤桥桦桧桨桩桪梁梦梼梾梿检棁棂棋棱椁椝椟椠椢椤椫椭椮楼榄榅榇榈榉榉榝槚槛槟槠横樯樱橥橱橹橼檐檩欢欤欧欲歼殁殇残殒殓殚殡殴毁毁毁毂毕毙毡毵氇气氢氩氲汇汇汇汉污汤汹沄沈沟没沣沤沥沦沧沨沩沩沪沾泄泛泛泞注泪泶泷泸泺泻泼泽泾洁洒洼浃浅浆浇浈浉浊测浍济浏浐浑浒浓浔浕涂涌涚涛涝涞涟涠涡涢涣涤润涧涨涩淀渊渌渍渎渐渑渔渗温游湾湿湿溁溃溅溆溇溯溯滗滚滞滟滟滠满滢滤滥滦滨滩滪漓潆潇潋潍潜潨潴澛澜濑濒灏灭灯灵灶灾灿炀炉炖炜炝点炼炼炽烁烂烃烛烟烦烧烨烩烫烬热焕焖焘煴熏爱爷牍牦牦牵牺犊状犷犸犹狈狝狞独狭狮狯狰狱狲猃猎猕猡猪猫猬献獭玑玙玚玛玩玮环现玱玺珐珑珰珲琎琏琐琼瑶瑷瑸璇璎瓒瓮瓯电画画畅畴疖疗疟疠疡疬疭疮疯疱疴症痈痉痒痖痨痪痫痴痹瘅瘆瘗瘘瘘瘪瘫瘾瘿癞癣癫皂皑皱皲盏盐监盖盗盘眍真眦眬睁睐睑睾瞆瞒瞩矫矶矾矿砀码砖砗砚砜砺砻砾础硁硕硖硗硙硚确硵硷碍碛碜碱礼祃祎祢祯祷祸禀禄禅离私秃秆秋种秘积称秽秾税稣稳穑穞穷窃窍窎窑窜窝窥窦窭竖竖竞笃笋笔笕笺笼笾筑筚筛筜筝筹筼签签筿简箓箦箧箨箩箪箫篑篓篮篯篱簖籁籴类籼粜粝粤粪粮粽粽糁糇糊糍系系紧累絷纟纠纡红纣纤纤纥约级纨纩纪纫纬纭纮纯纰纱纲纳纴纵纶纷纸纹纺纻纼纽纾线线绀绁绂练组绅细织终绉绊绋绌绍绎经绐绑绒结绔绕绖绗绘给绚绛络绝绝绞统绠绡绢绣绣绤绥绦绦继绨绩绪绫绬续绮绯绰绱绱绲绳维绵绶绷绷绸绹绺绻综绽绾绿绿缀缁缂缃缄缅缆缇缈缉缊缊缋缌缍缎缏缑缒缓缔缕编缗缘缙缚缛缜缝缞缟缠缡缢缣缤缥缦缧缨缩缪缫缬缭缮缯缰缰缱缲缳缴缵罂网罗罚罢罴羁羟羡群翘翙翚耢耧耸耻聂聋职聍联聩聪肃肠肤肮肴肾肿胀胁胄胆胜胡胡胧胨胪胫胶脉脍脏脏脐脑脓脔脚脱脶脸腊腌腘腭腻腼腽腾膑膻臜致舆舍舣舰舱舻艰艳艳艺节芈芗芜芦芸苁苇苈苋苌苍苎苏苏苏苹范茎茏茑茔茕茧荆荐荙荚荛荜荝荞荟荠荡荡荣荤荥荦荧荨荩荪荫荫荬荭荮药药莅莱莲莳莴莶获获莸莹莺莼莼萚萝萤营萦萧萨葱蒀蒇蒉蒋蒌蒏蒙蒙蒙蓑蓝蓟蓠蓣蓥蓦蔂蔑蔷蔹蔺蔼蔿蕰蕲蕴蕴薮藓蘖虏虑虚虫虬虮虱虽虾虿蚀蚁蚂蚃蚕蚝蚬蛊蛎蛏蛮蛰蛱蛲蛳蛴蜕蜗蜡蝇蝈蝉蝎蝼蝾螀螨蟏衅衔补表衬衮袄袅袅袆袜袭袯装裆裈裢裣裤裥裥褛褴襕见观觃规觅视觇览觉觊觋觌觍觎觏觐觑觞触觯訚詟誉誊讠计订讣认讥讦讧讨让讪讫训议讯记讱讲讳讴讵讶讷许讹论讻讼讽设访诀证证诂诃评诅识诇诈诉诊诋诌词诎诏诐译诒诓诔试诖诗诘诙诚诛诜话诞诟诠诡询诣诤该详诧诨诩诪诫诬语诮误诰诱诲诳说说诵诶请诸诹诺读诼诽课诿谀谁谂调谄谅谆谇谈谉谊谋谌谍谎谏谐谑谒谓谔谕谖谗谙谚谛谜谝谞谟谠谡谢谣谣谤谥谥谦谧谨谩谪谫谫谬谭谮谯谰谱谲谳谴谵谶谷豮贝贞负贠贡财责贤败账货质贩贪贫贬购贮贯贰贱贲贳贴贵贶贷贸费贺贻贼贽贾贿赀赁赂赃赃资赅赆赇赈赉赊赋赌赍赍赎赏赐赑赒赓赔赕赖赗赘赙赚赛赜赝赝赞赞赟赠赡赢赣赪赵赶趋趱趸跃跄跖跞践跶跷跸跹跻踊踌踪踬踯蹑蹒蹰蹿躏躜躯车轧轨轩轪轫转轭轮软轰轱轲轳轴轵轶轷轸轹轺轻轼载轾轿辀辁辂较辄辅辆辇辈辉辊辋辌辍辎辏辐辑辒辒输辔辕辖辗辘辙辚辞辟辩辫边辽达迁过迈运还这进远违连迟迩迳迹迹适选逊递逦逻逾遗遥邓邝邬邮邹邺邻郁郏郐郑郓郦郧郸酂酝酝酦酱酸酽酾酿采采采释里里鉴鉴銮錾钅钆钇针针钉钊钋钌钍钎钏钐钑钒钓钔钕钖钗钘钙钚钛钝钞钟钟钟钠钡钢钣钤钥钥钦钧钨钩钩钪钫钫钬钭钮钯钰钱钲钳钴钵钵钶钷钸钹钺钻钻钼钽钾钿铀铁铂铃铄铅铆铇铈铉铊铋铌铍铎铏铐铑铒铓铔铕铖铗铘铙铚铛铜铝铞铟铠铡铢铣铤铥铦铧铨铩铪铫铬铭铮铯铰铱铲铲铳铴铵银铷铸铹铺铻铼铽链铿销锁锂锃锄锅锆锇锈锈锉锊锋锌锍锎锏锐锐锑锒锓锔锕锖锗锘错锚锛锜锝锞锟锠锡锢锣锤锤锥锦锧锨锩锪锫锫锬锭键锯锰锱锲锳锴锵锶锷锸锹锻锼锽锾锿镀镁镂镃镄镅镆镇镇镈镉镊镋镋镌镌镍镎镎镏镐镑镒镓镔镕镖镗镘镙镚镛镜镝镞镠镡镢镢镣镤镥镦镧镨镩镪镫镬镭镮镯镰镰镱镲镳镴镵镶长门闩闪闫闬闭问闯闰闱闲闲闳间闵闶闷闸闹闺闻闼闽闾闿阀阁阂阃阄阅阅阆阇阈阉阊阋阌阍阎阏阐阑阒阓阔阕阖阗阘阙阚阛队阳阴阵阶际陆陇陈陉陕陦陧陨险随隐隶隽难雇雏雕雕雕雠雳雾霁霉霡霭靓靔静面面面靥鞑鞒鞯鞲韦韧韨韩韪韫韬韵页顶顷顸项顺须须顼顽顾顿颀颁颂颃预颅领颇颈颉颊颋颌颍颎颏颐频颒颓颓颔颕颖颗题颙颚颛颜颜额颞颟颠颡颢颣颤颥颦颧风飏飐飑飒飓飔飕飖飗飘飙飚飞飧飨餍饣饤饥饥饦饧饨饩饪饫饬饭饮饯饰饱饲饳饴饵饶饷饸饹饺饻饼饽饾饿馁馂馃馄馅馆馆馇馈馉馊馋馌馍馎馏馐馑馒馓馔馕马驭驮驯驰驱驲驳驴驵驶驷驸驹驺驻驼驽驾驿骀骁骂骂骃骄骅骆骇骈骉骊骋验骍骎骏骐骑骒骓骔骕骖骗骘骙骚骛骜骝骞骟骠骡骢骣骤骥骦骧髅髋髌鬓鬶魇魉鱼鱽鱾鱿鲀鲁鲂鲃鲄鲅鲆鲇鲈鲉鲊鲋鲌鲍鲎鲏鲐鲑鲒鲓鲔鲕鲖鲗鲘鲙鲚鲛鲜鲝鲞鲞鲟鲠鲡鲢鲣鲤鲥鲦鲧鲨鲩鲪鲫鲬鲭鲮鲯鲰鲱鲲鲳鲴鲵鲶鲷鲸鲹鲺鲻鲼鲽鲾鲿鳀鳁鳁鳂鳃鳄鳄鳅鳆鳇鳈鳉鳊鳋鳌鳍鳎鳏鳐鳑鳒鳓鳔鳕鳖鳗鳘鳙鳚鳛鳜鳝鳞鳟鳠鳡鳢鳣鳤鸟鸠鸡鸡鸢鸣鸤鸥鸦鸧鸨鸩鸪鸫鸬鸭鸮鸯鸰鸱鸲鸳鸴鸵鸶鸷鸸鸹鸺鸻鸼鸽鸾鸿鹀鹁鹂鹃鹄鹅鹆鹇鹇鹈鹉鹊鹋鹌鹍鹎鹏鹐鹑鹒鹓鹔鹕鹖鹗鹘鹙鹚鹚鹛鹜鹝鹞鹟鹠鹡鹢鹣鹤鹥鹦鹧鹨鹩鹪鹫鹬鹭鹮鹯鹰鹱鹲鹳鹴鹾麦麸黄黉黡黩黪黾鼋鼌鼍鼹齐齑齿龀龁龂龃龄龅龆龇龈龉龊龋龌龙龚龛龟鿎鿏鿒鿔后苎么抬';
  /** 简体里也会出现、但用法不同的繁体字。每两个字一组 */
  const SHARED = '於于著着乾干藉借瞭了夥伙徵征彷仿祇只祗只麽么甚什';
  /** 各版本常常混用的字，只用于比对 */
  const LOOSE = '份分帐账惟唯像象罢吧那哪做作';

  /** @param {string} groups @returns {Map<string, string>} */
  const pairs$1 = (groups) => new Map(Array.from({ length: groups.length / 2 }, (_, i) => [groups[i * 2], groups[i * 2 + 1]]));
  /** @type {Map<string, string>} */
  const table = new Map(Array.from(FROM, (char, i) => [char, TO[i]]));
  const shared = pairs$1(SHARED);
  const loose = pairs$1(LOOSE);

  /** 只在繁体里使用的字 @param {string} char */
  const isTraditional = (char) => table.has(char);

  /** 写法不定，跨版本时容易对不上，不适合拿去搜索 @param {string} char */
  const isUnstable = (char) => shared.has(char) || loose.has(char);

  /** 简体写法，用于搜索 @param {string} char @param {boolean} isTraditionalText 整篇是繁体时，两用的字也按繁体理解 */
  const simplify = (char, isTraditionalText) => table.get(char) ?? ((isTraditionalText && shared.get(char)) || char);

  /** 统一写法，只用于比对 @param {string} char */
  const unify = (char) => table.get(char) ?? shared.get(char) ?? loose.get(char) ?? char;

  /**
   * 正文的比对形式。
   *
   * 同一本书的不同版本，标点、空白、全半角、繁简和换行常有出入，文字本身却基本一致。
   * 因此比对时只保留汉字、字母与数字，统一成简体，同时记下每个字来自哪个排版对象，找到后可以原路返回。
   *
   * @typedef {{ text?: string, offset?: number }} ContentObj 阅读器排版后的文字对象
   * @typedef {{ objs: ContentObj[], size: number, text: string, owner: Int32Array, breaks: Uint8Array }} TextIndex
   *   text 为归一化后的全文；owner[i] 是第 i 个字所在对象的下标；breaks[i] 是第 i 个字之前的停顿，见 BREAK
   * @typedef {{ text: string, at: number }} Probe 一小段原文，at 是它在归一化全文中的位置
   */

  const WORD = /[\p{L}\p{N}]/u;
  /** 插图在划线原文里的占位文字，正文里没有对应内容 */
  const PLACEHOLDER = /\[插图\]/g;
  /** 注释号：[12]、〔三〕、①、上标数字。各版本有无注释不同，不算正文 */
  const NOTE = /[[【〔(（]\s*(?:\d{1,3}|[一二三四五六七八九十]{1,3})\s*[\]】〕)）]|[\u2460-\u2473\u24EA\u2776-\u277F\u00B9\u00B2\u00B3\u2070-\u2079]+/g;

  /** 两个字之间的停顿：没有、句中标点、句末、换段 */
  const BREAK = { none: 0, clause: 1, sentence: 2, paragraph: 3 };
  const SENTENCE_END = /[。！？；…!?;”’」』"]/;

  /** @param {number} code */
  const isHan = (code) => code >= 0x3400 && code <= 0x9fff;

  /** @param {string} char 单个字符 @returns {string} 归一化结果，标点与空白为空串 */
  function fold(char) {
    const code = /** @type {number} */ (char.codePointAt(0));
    if (isHan(code)) return unify(char);
    let out = '';
    for (const c of char.normalize('NFKC').toLowerCase()) if (WORD.test(c)) out += unify(c);
    return out;
  }

  /** 一段归一化文字的分量，以汉字计。字母文字的一个词相当于一两个汉字 @param {string} key */
  const weigh = (key) => (key && !isHan(key.charCodeAt(0)) && !isHan(key.charCodeAt(key.length >> 1)) ? key.length / 2.5 : key.length);

  /** @param {string} text */
  function normalize(text) {
    let out = '';
    for (const char of text.replace(PLACEHOLDER, '').replace(NOTE, '')) out += fold(char);
    return out;
  }

  /** 排版不变时对象数组也不变，不必重复建立索引 @type {WeakMap<ContentObj[], TextIndex>} */
  const indexes$1 = new WeakMap();

  /** @param {ContentObj[]} objs @returns {TextIndex} */
  function indexText(objs) {
    const known = indexes$1.get(objs);
    if (known?.size === objs.length) return known;

    // 先拼成整段再去掉注释号，它的几个字符分属不同的对象
    let raw = '';
    /** @type {number[]} */
    const rawOwner = [];
    /** 换段的位置 @type {Set<number>} */
    const starts = new Set();
    let expected = NaN;
    for (let i = 0; i < objs.length; i++) {
      const { text, offset } = objs[i] ?? {};
      if (typeof text !== 'string') continue;
      // 位置不连续说明中间隔着标签，通常是换了段落
      if (typeof offset === 'number') {
        if (offset !== expected) starts.add(raw.length);
        expected = offset + text.length;
      }
      for (let n = 0; n < text.length; n++) rawOwner.push(i);
      raw += text;
    }
    const skipped = new Uint8Array(raw.length);
    for (const note of raw.matchAll(NOTE)) skipped.fill(1, note.index, note.index + note[0].length);

    let text = '';
    /** @type {number[]} */
    const owner = [];
    /** @type {number[]} */
    const breaks = [];
    let pause = BREAK.paragraph;
    for (let i = 0; i < raw.length; ) {
      if (starts.has(i)) pause = BREAK.paragraph;
      const char = String.fromCodePoint(/** @type {number} */ (raw.codePointAt(i)));
      const folded = skipped[i] ? '' : fold(char);
      for (let n = 0; n < folded.length; n++) {
        owner.push(rawOwner[i]);
        breaks.push(n ? BREAK.none : pause);
      }
      text += folded;
      if (folded) pause = BREAK.none;
      else if (!skipped[i] && char.trim()) pause = Math.max(pause, SENTENCE_END.test(char) ? BREAK.sentence : BREAK.clause);
      i += char.length;
    }
    const index = { objs, size: objs.length, text, owner: Int32Array.from(owner), breaks: Uint8Array.from(breaks) };
    indexes$1.set(objs, index);
    return index;
  }

  /**
   * 探针的长度。书内搜索忽略标点，却不容许错一个字：长了容易碰上版本差异，短了会在别处重复。
   * 字母文字的一个词相当于一两个汉字，需要更长的片段。
   */
  const HAN_PROBE = 12;
  const LATIN_PROBE = 36;
  const MIN_PROBE = 6;
  const MIN_LATIN_PROBE = 14;

  /** 整篇是不是繁体，每篇只判断一次 @type {WeakMap<TextIndex, boolean>} */
  const traditional = new WeakMap();

  /** @param {TextIndex} index */
  function isTraditionalText(index) {
    let known = traditional.get(index);
    if (known === undefined) {
      let count = 0;
      for (let i = 0; i < index.owner.length && count < 200; i += 3) if (isTraditional(index.objs[index.owner[i]].text ?? '')) count++;
      known = count * 3 > index.owner.length * 0.03;
      traditional.set(index, known);
    }
    return known;
  }

  /** 归一化全文中的一段 → 可以拿去搜索的写法：简体，汉字之间不留标点，字母文字保留空格 @param {TextIndex} index @param {number} from @param {number} to */
  function searchable(index, from, to) {
    const { objs, owner } = index;
    const all = isTraditionalText(index);
    let out = '';
    for (let i = owner[from]; i <= owner[to - 1]; i++) {
      for (const char of objs[i]?.text ?? '') {
        if (fold(char)) out += simplify(char, all);
        else if (out && !out.endsWith(' ') && !isHan(/** @type {number} */ (out.codePointAt(out.length - 1))) && /[\s'’-]/.test(char)) out += /\s/.test(char) ? ' ' : char;
      }
    }
    return out.trim();
  }

  /**
   * 从正文里均匀地取几段原文，用来在书城里找到同一本书、同一章。
   * 只取在本章里不重复的片段，否则无法用来定位。
   * @param {TextIndex} index @param {number} count 把正文均分成几份，每份取一段
   * @param {number} [round] 第几轮。上一轮没有结果时，下一轮在同样的位置附近换一段
   * @returns {Probe[]}
   */
  function pickProbes(index, count, round = 0) {
    const { text, breaks } = index;
    if (!text) return [];
    // 开头多半是章节标题，编号写法各版本不同
    const secondParagraph = breaks.indexOf(BREAK.paragraph, 1);
    const from = secondParagraph > 0 && secondParagraph < 60 && text.length - secondParagraph >= HAN_PROBE ? secondParagraph : 0;
    const zones = Math.max(1, Math.min(count, Math.floor((text.length - from) / HAN_PROBE)));
    const zone = (text.length - from) / zones;
    /** @type {Probe[]} */
    const probes = [];
    /** 上一段取到了哪里，相互重叠的不能算两条证据 */
    let used = 0;
    for (let z = 0; z < zones; z++) {
      const range = [Math.max(used, Math.floor(from + zone * z)), Math.min(text.length, Math.floor(from + zone * (z + 1)))];
      // 先从句首里挑，整段没有标点时才考虑其他位置
      const chosen = choose(index, range[0], range[1], round, true) ?? choose(index, range[0], range[1], round, false);
      if (!chosen) continue;
      used = chosen.end;
      probes.push({ text: searchable(index, chosen.at, chosen.end), at: chosen.at });
    }
    return probes;
  }

  /** @param {TextIndex} index @param {number} from @param {number} to @param {number} rank 取第几合适的 @param {boolean} atBreaks 只从停顿之后开始 */
  function choose(index, from, to, rank, atBreaks) {
    const { text, breaks } = index;
    /** @type {{ at: number, end: number, cost: number }[]} */
    const options = [];
    for (let at = from; at < to; at++) {
      if (atBreaks && !breaks[at]) continue;
      const isLatin = !isHan(text.charCodeAt(at));
      // 字母文字只能从词首开始、在词尾结束
      if (isLatin && !startsWord(index, at)) continue;
      let end = Math.min(text.length, at + (isLatin ? LATIN_PROBE : HAN_PROBE));
      if (isLatin) while (end < text.length && end > at && !startsWord(index, end)) end--;
      if (end - at < (isLatin ? MIN_LATIN_PROBE : MIN_PROBE)) continue;
      options.push({ at, end, cost: costOf(index, at, end) });
    }
    options.sort((a, b) => a.cost - b.cost);
    /** @type {typeof options} */
    const taken = [];
    for (const option of options) {
      if (taken.some((t) => option.at < t.end && option.end > t.at)) continue;
      const key = text.slice(option.at, option.end);
      if (text.indexOf(key) !== option.at || text.indexOf(key, option.at + 1) !== -1) continue;
      if (taken.push(option) > rank) return option;
    }
    return null;
  }

  /** @param {TextIndex} index @param {number} at */
  const startsWord = ({ objs, owner, text, breaks }, at) => isHan(text.charCodeAt(at)) || breaks[at] > 0 || owner[at] - owner[at - 1] !== 1 || /^\s/.test(objs[owner[at]].text ?? '');

  /** 一段原文有多不适合拿去搜索 @param {TextIndex} index @param {number} from @param {number} to */
  function costOf({ text, breaks, objs, owner }, from, to) {
    let cost = breaks[from] ? 0 : 1.5;
    for (let i = from; i < to; i++) {
      // 跨过标点也能搜到，但停顿越大，两个版本断开的地方越可能不同
      if (i > from) cost += [0, 0.5, 2, 6][breaks[i]];
      if (isUnstable(objs[owner[i]].text ?? '')) cost += 3;
      if (text.charCodeAt(i) < 0x3a) cost += 2; // 数字在各版本里有的用汉字，有的用阿拉伯数字
    }
    return cost + Math.max(0, HAN_PROBE - (to - from)) * 0.8;
  }

  /** @param {string} raw @returns {string[]} 首个文字之前的标点 */
  const leadingMarks = (raw) => {
    const marks = [];
    for (const char of raw.trim()) {
      if (fold(char)) break;
      if (char.trim()) marks.push(char);
    }
    return marks;
  };

  /**
   * 归一化全文中的一段 → 排版对象的下标范围。
   * 原文首尾带有引号、句号时一并包括进来，虚线的起止与书城版一致。
   * @param {TextIndex} index @param {number} from @param {number} to @param {string} raw 划线原文
   * @returns {{ start: number, end: number }}
   */
  function toObjRange({ objs, owner }, from, to, raw) {
    let start = owner[from];
    let end = owner[to - 1] + 1;
    const isMark = (/** @type {ContentObj | undefined} */ obj) => Boolean(obj?.text?.trim() && !normalize(obj.text));
    for (let n = leadingMarks(raw).length; n > 0 && isMark(objs[start - 1]); n--) start--;
    for (let n = leadingMarks([...raw].reverse().join('')).length; n > 0 && isMark(objs[end]); n--) end++;
    return { start, end };
  }

  /**
   * 在导入书的正文里找到书城版的划线。
   *
   * 大部分划线能逐字找到，而且只出现一次，它们互相印证，构成两个版本之间的对照点。
   * 剩下的分两种：重复出现的短句，按前后对照点推算应在哪一处；有错字或修订的长句，
   * 按三字片段的重合程度找最接近的位置。都不满足时宁可不标，也不标错。
   *
   * @typedef {{ bookId: string, chapterUid: number, start: number, end: number, text: string, key?: string }} Quote
   *   书城版的一处划线。start / end 是它在书城版里的位置
   * @typedef {{ chapterUid: number, offset: number, at: number }} Anchor
   *   对照点：书城版 offset 处的文字，在本地归一化全文的 at 处
   * @typedef {{ quote: Quote, from: number, to: number }} Located
   */

  const MIN_KEY$1 = 2;
  /** 达到这个长度的句子只出现一次时，可以直接采信 */
  const TRUSTED = 12;
  /** 达到这个长度的句子可以作为对照点 */
  const ANCHORING = 6;
  /** 达到这个长度的句子才允许不完全一致 */
  const FUZZY = 10;
  const FUZZY_RATIO = 0.5;
  const GRAM = 3;
  const MAX_OCCURRENCES = 80;
  /** 没有足够对照点时的估计：书城版的位置按带标签的原文计算，比纯文字长 */
  const DEFAULT_RATE = 0.7;

  /** @param {string} text @param {string} key */
  function occurrences(text, key) {
    const found = [];
    for (let i = text.indexOf(key); i !== -1 && found.length < MAX_OCCURRENCES; i = text.indexOf(key, i + 1)) found.push(i);
    return found;
  }

  /**
   * 去掉互相矛盾的对照点：两个版本的先后顺序应当一致，取能保持一致的最多的一组。
   * @param {Anchor[]} anchors
   */
  function consistentChain(anchors) {
    const sorted = [...anchors].sort((a, b) => a.offset - b.offset || a.at - b.at);
    /** 长度为 i+1 的链，末尾 at 最小的那个点 @type {number[]} */
    const tails = [];
    const previous = new Array(sorted.length).fill(-1);
    sorted.forEach(({ at }, i) => {
      let low = 0;
      let high = tails.length;
      while (low < high) {
        const mid = (low + high) >> 1;
        if (sorted[tails[mid]].at <= at) low = mid + 1;
        else high = mid;
      }
      if (low) previous[i] = tails[low - 1];
      tails[low] = i;
    });
    const chain = [];
    for (let i = tails.at(-1) ?? -1; i !== -1; i = previous[i]) chain.push(sorted[i]);
    return chain.reverse();
  }

  /** 划线的起止是否算上标点，各处并不统一，允许差这么多 */
  const SLOP = 2;

  /**
   * 书城版的一处划线大致对应本地的哪里，以及它一定落在哪两个对照点之间。
   * @param {Anchor[]} chain @param {Quote} quote @param {number} length 本地全文长度
   */
  function project(chain, { start, end }, length) {
    if (!chain.length) return null;
    const before = chain.findLast((a) => a.offset <= start + SLOP);
    const after = chain.find((a) => a.offset >= end - SLOP);
    let at;
    if (before && after) {
      const gap = after.offset - before.offset;
      at = gap > 0 ? before.at + ((after.at - before.at) * Math.max(0, start - before.offset)) / gap : before.at;
    } else {
      const near = before ?? after ?? chain[0];
      const span = chain[chain.length - 1].offset - chain[0].offset;
      const rate = span > 200 ? (chain[chain.length - 1].at - chain[0].at) / span : DEFAULT_RATE;
      at = near.at + (start - near.offset) * rate;
    }
    return { at, low: before ? before.at : 0, high: after ? after.at : length };
  }

  /** 同一章会边取边定位，只记住最近一次的全文 @type {{ text: string, index: Map<string, number[]> } | null} */
  let lastGrams = null;

  /** 三字片段 → 出现的位置 @param {string} text */
  function gramIndex(text) {
    if (lastGrams?.text === text) return lastGrams.index;
    /** @type {Map<string, number[]>} */
    const index = new Map();
    for (let i = 0; i + GRAM <= text.length; i++) {
      const gram = text.slice(i, i + GRAM);
      const list = index.get(gram);
      if (list) list.push(i);
      else index.set(gram, [i]);
    }
    lastGrams = { text, index };
    return index;
  }

  /**
   * 找与 key 最接近的一段。真正对应的位置上，各片段的「正文位置 − 句内位置」几乎相同。
   * @param {Map<string, number[]>} grams @param {string} key @param {number} low @param {number} high
   */
  function findSimilar(grams, key, low, high) {
    /** @type {{ shift: number, i: number, p: number }[]} */
    const votes = [];
    const total = key.length - GRAM + 1;
    for (let i = 0; i < total; i++) {
      for (const p of grams.get(key.slice(i, i + GRAM)) ?? []) if (p >= low && p < high) votes.push({ shift: p - i, i, p });
    }
    votes.sort((a, b) => a.shift - b.shift);

    // 允许漏字、多字造成的少量错位
    const drift = Math.max(3, Math.floor(key.length * 0.12));
    let best = { size: 0, from: 0, to: 0 };
    for (let from = 0, to = 0; from < votes.length; from++) {
      while (to < votes.length && votes[to].shift - votes[from].shift <= drift) to++;
      const size = new Set(votes.slice(from, to).map((v) => v.i)).size;
      if (size > best.size) best = { size, from, to };
    }
    if (best.size / total < FUZZY_RATIO) return null;

    const cluster = votes.slice(best.from, best.to);
    const head = cluster.reduce((a, b) => (b.i < a.i ? b : a));
    const tail = cluster.reduce((a, b) => (b.i > a.i ? b : a));
    return { from: head.p - head.i, to: tail.p + (key.length - tail.i), drift };
  }

  /** 不完全一致时起止会差一两个字，用首尾两个字对准 @param {string} text @param {string} pair @param {number} near @param {number} reach */
  function snap(text, pair, near, reach) {
    for (let d = 0; d <= reach; d++) {
      if (text.startsWith(pair, near - d)) return near - d;
      if (text.startsWith(pair, near + d)) return near + d;
    }
    return near;
  }

  /** 被页边截断的句子，至少露出这么多字才标出来 */
  const MIN_VISIBLE = 5;

  /**
   * 分页显示时，句子可能从上一页延续过来，或在下一页才结束。找出露在这一页首尾的部分。
   * @param {string} text 这一页的归一化文字 @param {Quote[]} quotes @returns {Located[]}
   */
  function locateAtEdges(text, quotes) {
    /** @type {Located[]} */
    const located = [];
    for (const quote of quotes) {
      const key = (quote.key ??= normalize(quote.text));
      // 字母文字的几个字母说明不了什么，按分量折算
      const least = Math.ceil((MIN_VISIBLE * key.length) / (weigh(key) || 1));
      for (let n = Math.min(key.length - 1, text.length); n >= least; n--) {
        if (text.endsWith(key.slice(0, n))) {
          located.push({ quote, from: text.length - n, to: text.length });
          break;
        }
        if (text.startsWith(key.slice(-n))) {
          located.push({ quote, from: 0, to: n });
          break;
        }
      }
      // 句子比一整页还长
      if (key.length > text.length && text.length >= MIN_VISIBLE && key.includes(text)) located.push({ quote, from: 0, to: text.length });
    }
    return located;
  }

  /**
   * @param {string} text 本地归一化全文 @param {Quote[]} quotes @param {Anchor[]} [anchors] 已知的对照点
   * @returns {Located[]}
   */
  function locateQuotes(text, quotes, anchors = []) {
    /** @type {Located[]} */
    const located = [];
    /** @type {Map<string, number[]> | null} */
    let grams = null;

    for (const uid of new Set(quotes.map((q) => q.chapterUid))) {
      const items = quotes
        .filter((quote) => quote.chapterUid === uid)
        .map((quote) => {
          const key = (quote.key ??= normalize(quote.text));
          return { quote, key, places: key.length >= MIN_KEY$1 ? occurrences(text, key) : [] };
        });
      const known = anchors.filter((a) => a.chapterUid === uid);
      /** 已确定的划线，首尾都是对照点 @type {Anchor[]} */
      const settled = [];
      const accept = (/** @type {Quote} */ quote, /** @type {number} */ from, /** @type {number} */ to) => {
        const range = { quote, from: Math.max(0, from), to: Math.min(text.length, to) };
        if (range.from >= range.to) return;
        located.push(range);
        settled.push({ chapterUid: uid, offset: quote.start, at: range.from }, { chapterUid: uid, offset: quote.end, at: range.to });
      };
      const inWindow = (/** @type {number[]} */ places, /** @type {number} */ size, /** @type {{ low: number, high: number }} */ w) =>
        places.filter((p) => p >= w.low - SLOP && p + size <= w.high + SLOP);

      // 一、只出现一次的长句
      const unique = items.filter(({ key, places }) => places.length === 1 && weigh(key) >= ANCHORING);
      const chain = consistentChain([...known, ...unique.map(({ quote, places }) => ({ chapterUid: uid, offset: quote.start, at: places[0] }))]);
      const trusted = new Set(chain.map((a) => `${a.offset}|${a.at}`));
      for (const { quote, key, places } of unique) {
        if (weigh(key) >= TRUSTED || (chain.length > 1 && trusted.has(`${quote.start}|${places[0]}`))) accept(quote, places[0], places[0] + key.length);
      }

      // 二、有错字或修订的长句
      for (const { quote, key, places } of items) {
        if (places.length || weigh(key) < FUZZY) continue;
        grams ??= gramIndex(text);
        const margin = key.length + 40;
        const window = project(chain, quote, text.length);
        const similar = findSimilar(grams, key, window ? window.low - margin : 0, window ? window.high + margin : text.length);
        if (!similar) continue;
        const from = snap(text, key.slice(0, 2), similar.from, similar.drift);
        const to = snap(text, key.slice(-2), similar.to - 2, similar.drift) + 2;
        accept(quote, from, to);
      }

      // 三、短句与重复出现的句子：前后都确定之后，看它夹在哪里
      const done = new Set(located.map((l) => l.quote));
      const bounds = consistentChain([...known, ...settled]);
      for (const { quote, key, places } of items) {
        if (!places.length || done.has(quote)) continue;
        const window = project(bounds, quote, text.length);
        if (!window) continue;
        const [first, second] = inWindow(places, key.length, window).sort((a, b) => Math.abs(a - window.at) - Math.abs(b - window.at));
        if (first === undefined) continue;
        // 两处差不多远时无从分辨
        if (second !== undefined && Math.abs(first - window.at) * 2 > Math.abs(second - window.at)) continue;
        accept(quote, first, first + key.length);
      }
    }
    return located;
  }

  /**
   * 拿整本书的热门划线与本地的一段正文比对，看它对应书城版的哪几章。
   *
   * 把正文切成 6 字片段建立索引，每条划线数一数有多少片段落在同一处。
   * 全部在本地进行，不发请求；个别错字、修订只影响少数片段。
   *
   * @typedef {import('./locate.js').Quote} Quote
   * @typedef {import('./locate.js').Anchor} Anchor
   * @typedef {import('./text.js').TextIndex} TextIndex
   * @typedef {{ anchors: Anchor[], weight: number, count: number }} Alignment weight 是对得上的片段总数，count 是对得上的划线数
   */

  const SHINGLE = 6;
  /** 太短的句子到处都有，不作依据 */
  const MIN_KEY = 8;
  const MIN_RATIO = 0.5;
  /** 一章至少有这么多片段对得上才算数，相当于一句 13 个字以上的原文 */
  const MIN_CHAPTER_WEIGHT = 8;

  /** 6 字片段 → 在正文里的位置；重复出现的记为 -1 @type {WeakMap<TextIndex, Map<string, number>>} */
  const indexes = new WeakMap();

  /** @param {TextIndex} index */
  function shinglesOf(index) {
    let shingles = indexes.get(index);
    if (!shingles) {
      shingles = new Map();
      for (let i = 0; i + SHINGLE <= index.text.length; i++) {
        const key = index.text.slice(i, i + SHINGLE);
        shingles.set(key, shingles.has(key) ? -1 : i);
      }
      indexes.set(index, shingles);
    }
    return shingles;
  }

  /** 已经知道就在这附近时，短句也可以作依据，但必须逐字相同，而且只出现一次 */
  const MIN_EXACT = 5;

  /** @param {TextIndex} index @param {Quote[]} quotes @returns {Anchor[]} */
  function alignExactly({ text }, quotes) {
    /** @type {Anchor[]} */
    const anchors = [];
    for (const quote of quotes) {
      const key = (quote.key ??= normalize(quote.text));
      const at = weigh(key) < MIN_EXACT ? -1 : text.indexOf(key);
      if (at !== -1 && text.indexOf(key, at + 1) === -1) anchors.push({ chapterUid: quote.chapterUid, offset: quote.start, at });
    }
    return consistentChain(anchors);
  }

  /** @param {TextIndex} index @param {Quote[]} marks @returns {Alignment} */
  function align(index, marks) {
    const shingles = shinglesOf(index);
    /** @type {Map<number, { anchor: Anchor, weight: number }[]>} */
    const byChapter = new Map();
    for (const mark of marks) {
      const key = (mark.key ??= normalize(mark.text));
      if (weigh(key) < MIN_KEY) continue;
      /** @type {number[]} */
      const shifts = [];
      for (let i = 0; i + SHINGLE <= key.length; i++) {
        const at = shingles.get(key.slice(i, i + SHINGLE));
        if (at !== undefined && at >= 0) shifts.push(at - i);
      }
      const total = key.length - SHINGLE + 1;
      if (shifts.length < total * MIN_RATIO) continue;
      shifts.sort((a, b) => a - b);
      const middle = shifts[shifts.length >> 1];
      const drift = 2 + key.length * 0.1;
      const aligned = shifts.filter((s) => Math.abs(s - middle) <= drift);
      if (aligned.length < total * MIN_RATIO) continue;
      const list = byChapter.get(mark.chapterUid) ?? [];
      list.push({ anchor: { chapterUid: mark.chapterUid, offset: mark.start, at: Math.max(0, aligned[0]) }, weight: (aligned.length * weigh(key)) / key.length });
      byChapter.set(mark.chapterUid, list);
    }

    /** @type {Alignment} */
    const result = { anchors: [], weight: 0, count: 0 };
    for (const list of byChapter.values()) {
      // 先后顺序也要一致，偶然相同的句子会在这里被排除
      const chain = new Set(consistentChain(list.map((item) => item.anchor)));
      const kept = list.filter((item) => chain.has(item.anchor));
      const weight = kept.reduce((sum, item) => sum + item.weight, 0);
      if (weight < MIN_CHAPTER_WEIGHT) continue;
      result.anchors.push(...kept.map((item) => item.anchor));
      result.weight += weight;
      result.count += kept.length;
    }
    return result;
  }

  /**
   * @typedef {import('./library.js').Library} Library
   * @typedef {import('./library.js').Underline} Underline
   * @typedef {import('./locate.js').Quote} Quote
   */

  const BATCH = 10;
  const WORKERS = 2;
  /** 一次最多发出这么多个核对请求 */
  const MAX_REQUESTS = 80;
  const MAX_FAILURES = 3;

  /**
   * 同时最多运行 limit 个任务。单个失败时留空，全部失败时抛出。
   * @template T, R
   * @param {T[]} items @param {number} limit @param {(item: T) => Promise<R>} task @param {AbortSignal} signal
   * @returns {Promise<(R | null)[]>}
   */
  async function mapLimited(items, limit, task, signal) {
    /** @type {(R | null)[]} */
    const results = items.map(() => null);
    let next = 0;
    let failures = 0;
    /** @type {unknown} */
    let lastError;
    await Promise.all(
      Array.from({ length: Math.min(limit, items.length) }, async () => {
        while (next < items.length) {
          const i = next++;
          try {
            results[i] = await task(items[i]);
          } catch (error) {
            signal.throwIfAborted();
            failures++;
            lastError = error;
          }
        }
      })
    );
    if (items.length && failures === items.length) throw lastError;
    return results;
  }

  /**
   * 分批取回划线原文，按给定的先后顺序，每取回一批就通知一次。
   * 一条都没取到时抛出错误；取到一部分后出错，保留已有的。
   * @template {{ chapterUid: number } & Underline} T
   * @param {Library} library @param {string} bookId @param {T[]} items @param {AbortSignal} signal
   * @param {(quotes: Quote[], answered: T[]) => void} onBatch
   */
  async function collectQuotes(library, bookId, items, signal, onBatch) {
    const queue = [...items];
    /** 接口可能限制一次询问的数量，发现只答复了一部分时随之调小 */
    let size = BATCH;
    let requests = 0;
    let failures = 0;
    let received = 0;
    /** @type {unknown} */
    let lastError;

    /** 同一次请求只能问同一章，把后面同一章的也一起带上 */
    const takeBatch = () => {
      const uid = queue[0]?.chapterUid;
      /** @type {T[]} */
      const batch = [];
      for (let i = 0; i < queue.length && batch.length < size; ) {
        if (queue[i].chapterUid === uid) batch.push(...queue.splice(i, 1));
        else i++;
      }
      return batch;
    };
    const worker = async () => {
      while (queue.length && failures < MAX_FAILURES && requests < MAX_REQUESTS) {
        const batch = takeBatch();
        requests++;
        try {
          const { quotes, missing } = await library.quotes(bookId, batch[0].chapterUid, batch, signal);
          signal.throwIfAborted();
          // 单独询问仍没有答复的，不再追问
          const retry = batch.length > 1 ? batch.filter((item) => missing.includes(item)) : [];
          if (retry.length) {
            size = Math.min(size, batch.length - retry.length || Math.ceil(batch.length / 2));
            queue.unshift(...retry);
          }
          received += quotes.length;
          onBatch(quotes, batch.filter((item) => !retry.includes(item)));
        } catch (error) {
          signal.throwIfAborted();
          failures++;
          lastError = error;
        }
      }
    };
    await Promise.all(Array.from({ length: WORKERS }, worker));
    if (!failures) return;
    if (!received) throw lastError;
    report('match.quotes', lastError);
  }

  /** 上传的文件名常带扩展名、来源网站与版本说明，这些会干扰搜索 */
  const NOISE = /z-?lib|library|epub|txt|mobi|azw|pdf|www\.|\.com|\.net|\.org|下载|精校|校对|全本|完本|全集|整理|制作|扫描|珍藏|定本|导读|版/i;
  const EXTENSION = /\.(?:epub|txt|mobi|azw3?|pdf|docx?|fb2|html?)$/i;
  const BRACKETS = /[（([【〔「][^（([【〔「）)\]】〕」]*[）)\]】〕」]/g;
  const MAX_LENGTH = 40;

  /** @param {string} raw */
  const tidy = (raw) => raw.replace(/\s+/g, ' ').trim().slice(0, MAX_LENGTH);

  /** 去掉括号里的版本说明：「彷徨（果麦经典）」就是《彷徨》 @param {string} title */
  const coreTitle = (title) => tidy(title.replace(BRACKETS, ' ')) || title;

  /** @param {string} raw */
  function cleanTitle(raw) {
    const traditional = [...raw].some(isTraditional);
    const text = [...raw].map((char) => simplify(char, traditional)).join('').replace(EXTENSION, '');
    return tidy(text.replace(BRACKETS, (part) => (NOISE.test(part) ? ' ' : part)).replace(/[《》_]/g, ' '));
  }

  /**
   * 用来搜索书名的几种写法，从最完整到最简单。
   * 书城的搜索要求每个词都命中，多一个字都可能一无所获，所以准备几种；作者名加进去反而会搜到研究这位作者的书。
   * @param {string} raw @returns {string[]}
   */
  function titleQueries(raw) {
    const clean = cleanTitle(raw);
    const quoted = /《([^》]{1,40})》/.exec(raw)?.[1] ?? '';
    const bare = coreTitle(clean);
    // 副标题、作者、来源往往接在这些符号后面
    const [main = ''] = bare.split(/[:：|｜/／]|\s[-–—]+\s|[-–—]{2,}|作者|\s(?=\S)/).map(tidy).filter((part) => normalize(part).length > 1);
    const [head = ''] = bare.split(/[:：|｜/／·•,，-]/).map(tidy).filter(Boolean);
    const queries = [quoted && cleanTitle(quoted), clean, main, head].filter((q) => q && normalize(q));
    return [...new Set(queries)];
  }

  /** @param {string} text */
  const pairs = (text) => {
    const out = new Set();
    for (let i = 0; i < text.length - 1; i++) out.add(text.slice(i, i + 2));
    return out;
  };

  /**
   * 书名的接近程度，0～1。副标题、「全集」「（修订版）」之类的差别仍给出较高的分数。
   * @param {string} a @param {string} b
   */
  function titleSimilarity(a, b) {
    const x = normalize(a);
    const y = normalize(b);
    if (!x || !y) return 0;
    if (x === y) return 1;
    if (x.includes(y) || y.includes(x)) return 0.6 + (0.4 * Math.min(x.length, y.length)) / Math.max(x.length, y.length);
    const p = pairs(x);
    const q = pairs(y);
    let shared = 0;
    for (const pair of p) if (q.has(pair)) shared++;
    return p.size + q.size ? (2 * shared) / (p.size + q.size) : 0;
  }

  /**
   * 在书城里找到与导入的书相同的那一本。
   *
   * 先按书名找，把最像的几本的热门划线取回来，与眼前的正文在本地比对。多数书到这一步就认出来了，
   * 而且同一份划线接下来就用来定位和显示，没有多余的请求。
   * 书名对不上，或者这一章恰好没有热门划线时，再拿正文里的几句话去搜，并逐本确认。
   *
   * 名句会出现在几百本书里，搜索只给前几十本，所以书名是首要线索；
   * 同名的改写本、解读本也很多，所以书名再像，也要正文对得上才算。
   *
   * @typedef {import('./library.js').Library} Library
   * @typedef {import('./library.js').Book} Book
   * @typedef {import('./library.js').BookResult} BookResult
   * @typedef {import('./text.js').TextIndex} TextIndex
   * @typedef {BookResult & { similarity: number, sameAuthor: boolean }} Candidate
   */

  const MIN_SIMILARITY = 0.45;
  const SAME_TITLE = 0.8;
  /** 按书名找到的，最多取这么多本的热门划线来比对 */
  const MAX_BY_MARKS = 4;
  /** 热门划线对得上多少才能认定：几处划线、合计多少片段 */
  const STRONG = { count: 2, weight: 24 };
  const PROBES = 5;
  /** 正文里有几句对得上才算同一本 */
  const HITS = 2;
  const MAX_BY_PROBES = 6;

  /** @param {{ library: Library, archive: import('./archive.js').Archive }} deps */
  function createIdentifier({ library, archive }) {
    /** 按书名找到的候选，同一本书只搜一次 @type {Map<string, Candidate[]>} */
    const shortlists = new Map();

    /** @param {BookResult} book @param {string[]} queries @param {string} author @returns {Candidate} */
    const describe = (book, queries, author) => ({
      ...book,
      // 版本说明不影响是不是同一本，几个版本之间由读的人数决定先后
      similarity: Math.max(0, ...queries.flatMap((q) => [titleSimilarity(q, book.title), titleSimilarity(q, coreTitle(book.title))])),
      sameAuthor: Boolean(author && book.author && titleSimilarity(author, book.author) > 0.5),
    });

    /** 书名相近、读的人多的排在前面：读的人多，划线和想法才多 @param {Candidate} c */
    const priority = (c) => c.similarity * 4 + (c.sameAuthor ? 1.5 : 0) + Math.log10(1 + c.popularity) * 0.8;

    /** @param {{ bookId: string, title: string, author: string }} request @param {AbortSignal} signal */
    async function byTitle({ bookId, title, author }, signal) {
      const known = shortlists.get(bookId);
      if (known) return known;
      const queries = titleQueries(title);
      if (!queries.length) return [];
      const found = (await mapLimited(queries, 2, (query) => library.searchStore(query, signal), signal)).flatMap((list) => list ?? []);
      /** @type {Map<string, Candidate>} */
      const unique = new Map();
      for (const book of found) if (!unique.has(book.id)) unique.set(book.id, describe(book, queries, author));
      const list = [...unique.values()]
        .filter((c) => !c.excerpt && (c.similarity >= MIN_SIMILARITY || c.sameAuthor))
        .sort((a, b) => priority(b) - priority(a));
      shortlists.set(bookId, list);
      return list;
    }

    /**
     * 逐本拿几句话去问「书里有没有」
     * @param {Candidate[]} candidates @param {import('./text.js').Probe[]} probes
     * @param {Map<string, number>} evidence 每本已经对上几句，会随之更新 @param {AbortSignal} signal
     */
    async function confirm(candidates, probes, evidence, signal) {
      /** @type {unknown} */
      let lastError;
      let failures = 0;
      for (const candidate of candidates.slice(0, MAX_BY_PROBES)) {
        let proven = evidence.get(candidate.id) ?? 0;
        const excerpt = normalize(candidate.excerpt);
        const rest = probes.filter((p) => !excerpt.includes(normalize(p.text)));
        proven += probes.length - rest.length;
        try {
          // 先问两句，再问两句仍然都没有，就换下一本
          for (let i = 0; i < rest.length && proven < HITS && (proven || i < 4); i += 2) {
            const hits = await mapLimited(rest.slice(i, i + 2), 2, (p) => library.findInBook(candidate.id, p.text, signal), signal);
            proven += hits.filter((hit) => hit?.total).length;
          }
        } catch (error) {
          signal.throwIfAborted();
          failures++;
          lastError = error;
          continue;
        }
        if (proven >= HITS) return candidate;
        evidence.set(candidate.id, proven);
      }
      if (failures) throw lastError;
      return null;
    }

    return {
      /**
       * @param {{ bookId: string, title: string, author: string }} request @param {TextIndex} index
       * @param {Set<string>} excluded 已经确认没有这段正文的书
       * @param {boolean} isThorough 是否拿正文去搜；否则只与按书名找到的几本比对，不发新的请求
       * @param {AbortSignal} signal
       * @returns {Promise<Book | 'short' | 'notfound'>}
       */
      async identify(request, index, excluded, isThorough, signal) {
        /** @type {unknown} */
        let failure;
        const titled = (await byTitle(request, signal).catch((error) => {
          signal.throwIfAborted();
          failure = error;
          return /** @type {Candidate[]} */ ([]);
        })).filter((c) => !excluded.has(c.id));

        /** 每本书已经对上几处。热门划线只对上一点点的，与其他线索一起判断 @type {Map<string, number>} */
        const evidence = new Map();
        for (const candidate of titled.slice(0, MAX_BY_MARKS)) {
          try {
            const { count, weight } = align(index, await archive.marks(candidate.id, signal));
            if (count >= STRONG.count && weight >= STRONG.weight) return toBook$1(candidate);
            if (count) evidence.set(candidate.id, 1);
          } catch (error) {
            signal.throwIfAborted();
            report('identify.marks', error);
          }
        }

        if (!isThorough) return 'notfound';

        const probes = pickProbes(index, PROBES);
        // 只有一句话时，「版权所有翻印必究」之类也会对上
        if (probes.length < HITS) return 'short';
        const queries = titleQueries(request.title);
        /** @type {Map<string, Candidate>} */
        const pool = new Map(titled.map((c) => [c.id, c]));
        /** @type {Map<string, number>} */
        const quoted = new Map();
        // 碰上名句或错字时，前几十本里多半没有要找的，换几句再试
        const second = pickProbes(index, PROBES, 1);
        for (const [asked, searched] of [[probes, probes.slice(0, 3)], [second, second.slice(0, 3)]]) {
          const searches = await mapLimited(searched, 3, (p) => library.searchStore(p.text, signal), signal).catch((error) => {
            signal.throwIfAborted();
            failure = error;
            return [];
          });
          for (const book of searches.flatMap((list) => list ?? [])) {
            if (!book.excerpt || excluded.has(book.id)) continue;
            quoted.set(book.id, Math.min(HITS, (quoted.get(book.id) ?? 0) + 1));
            const known = pool.get(book.id) ?? describe(book, queries, request.author);
            pool.set(book.id, { ...known, excerpt: `${known.excerpt} ${book.excerpt}` });
          }
          // 同一段正文往往有好几个版本都有，仍以读的人多的优先
          const rank = (/** @type {Candidate} */ c) => priority(c) + (quoted.get(c.id) ?? 0) * 0.8;
          // 上一轮一句都没有对上的，只有书名很像时才再给一次机会
          const ranked = [...pool.values()].filter((c) => evidence.get(c.id) !== 0 || c.similarity >= SAME_TITLE).sort((a, b) => rank(b) - rank(a));
          const found = await confirm(ranked, asked, evidence, signal);
          if (found) return toBook$1(found);
        }
        // 接口不通时不能断定书城里没有
        if (failure) throw failure;
        return 'notfound';
      },

      /** @param {string} bookId */
      forget: (bookId) => void shortlists.delete(bookId),
    };
  }

  /** @param {Candidate} candidate @returns {Book} */
  const toBook$1 = ({ id, title, author }) => ({ id, title, author });

  /**
   * 已知对应书城里的哪一本，找出一段正文（滚动模式的一章，或双栏模式的一屏）在书里的位置，并取回那里的划线原文。
   *
   * 找位置有三条路，由省到费：
   * 1. 与整本书的热门划线在本地比对，不发请求，付费章节也一样有效；
   * 2. 没有覆盖到的地方，取几句话在书内搜索。没有阅读权限的章节只说「有」，不说在哪里；
   * 3. 还不知道是哪一章时，按章节标题、前后章、上一次读到的地方与全站搜索的结果猜，取一些划线的原文来核实。
   *
   * @typedef {import('./library.js').Library} Library
   * @typedef {import('./library.js').Underline} Underline
   * @typedef {import('./locate.js').Quote} Quote
   * @typedef {import('./locate.js').Anchor} Anchor
   * @typedef {import('./text.js').TextIndex} TextIndex
   * @typedef {{ quotes: Quote[], anchors: Anchor[], done: number, total: number }} PageQuotes
   * @typedef {{ anchors: Anchor[], isInBook: boolean, isWhole?: boolean }} Spot
   *   isInBook 书里有这段话，哪怕不知道在哪里；isWhole 不知道在章内的位置，核对整章
   * @typedef {{
   *   heading: string, order: number | null, focus: number, isPage: boolean, trail: Trail,
   * }} Place heading 本地的章节标题；order 是本地章节的序号；focus 是正在读的位置，0～1
   * @typedef {{
   *   chapters: Map<number, number[]>, recent: number[], offset: number,
   * }} Trail 这本书读过的地方：本地章节 → 书城章节；最近读过的几章；上一屏在书城版里的位置
   */

  const ZONE = 2500;
  const MAX_PROBES = 8;
  /** 完全没有线索时换几轮不同的句子 */
  const ROUNDS = 3;
  /** 问过这么多句都没有，书里就是没有 */
  const ENOUGH = 4;
  const MAX_GUESSES = 4;
  /** 正文里夹着或连着的整章，最多再补这么多 */
  const MAX_NEIGHBORS = 12;
  /** 已知的几章之外，还多出这么多字没有着落，就看看相邻的章节 */
  const UNCOVERED = 300;
  /** 核实一章时取多少处划线的原文；一屏只是一章的一小部分，要多取一些才碰得上 */
  const SAMPLE = { page: 60, chapter: 10 };
  const MIN_PROOF = 6;

  /** 每个字在书城版里最多占到的位置，留足标签与标点的余量 */
  const SPREAD = 3;
  const SLACK = 400;
  /** 一次最多核对这么多处 */
  const LIMIT = { page: 120, chapter: 400 };
  const RECENT = 3;
  /** 书城版可能修订，存在本机的位置隔一段时间重新找 */
  const SPOT_TTL_MS = 7 * 24 * 60 * 60 * 1000;

  /** @returns {Trail} */
  const createTrail = () => ({ chapters: new Map(), recent: [], offset: 0 });

  /** 「第十二章 风雪山神庙」与「风雪山神庙」是同一章 @param {string} title */
  const bareTitle = (title) => normalize(title.replace(/^\s*(?:正文\s*)?第\s*[\d〇零一二三四五六七八九十百千两]+\s*[章节回卷部篇集]/, ''));

  /** @param {{ library: Library, archive: import('./archive.js').Archive, vault: import('./vault.js').Vault }} deps */
  function createMatcher({ library, archive, vault }) {
    /** 一段正文 → 位置，翻回来时不必再找 @type {ChapterCache<Spot>} */
    const spots = new ChapterCache(120, 60 * 60 * 1000);
    const keyOf = (/** @type {string} */ book, /** @type {TextIndex} */ { text }) => `${book}|${text.length}|${text.slice(0, 24)}|${text.slice(text.length >> 1, (text.length >> 1) + 24)}|${text.slice(-24)}`;

    /** 用已经取到的原文比对，不发请求 @param {string} book @param {TextIndex} index @param {number[]} uids @param {boolean} [isNear] 多半就是这几章 */
    function alignKnown(book, index, uids, isNear = false) {
      const quotes = uids.flatMap((uid) => [...(archive.get(book, uid)?.quotes.values() ?? [])].filter((q) => q !== null));
      if (!quotes.length) return [];
      const { anchors } = align(index, quotes);
      return anchors.length || !isNear ? anchors : alignExactly(index, quotes);
    }

    /**
     * @param {string} book @param {TextIndex} index @param {Place} place @param {AbortSignal} signal
     * @param {(spot: Spot) => void} [onEarly] 只凭热门划线就能确定一部分时，先通知一次
     * @returns {Promise<Spot>}
     */
    async function findSpot(book, index, place, signal, onEarly) {
      const key = keyOf(book, index);
      const known = spots.get(key);
      if (known) return known;
      const saved = await vault.get(`spot|${key}`);
      if (saved && Date.now() - saved.at < SPOT_TTL_MS) {
        spots.set(key, saved.value);
        return saved.value;
      }
      let isReliable = true;
      const marks = await archive.marks(book, signal).catch((error) => {
        signal.throwIfAborted();
        isReliable = false;
        report('matcher.marks', error);
        return [];
      });
      let { anchors } = align(index, marks);
      if (!anchors.length) anchors.push(...alignKnown(book, index, place.trail.recent));

      if (anchors.length) onEarly?.({ anchors: [...anchors], isInBook: true });

      const probed = await probe(book, index, anchors, place, signal);
      anchors.push(...probed.anchors);
      let isWhole = false;
      if (anchors.length) anchors.push(...(await extend(book, index, anchors, place, signal)));
      // 换了几句都说没有，就是真的没有，不必再猜
      else if (probed.evidence || probed.asked < ENOUGH) ({ anchors, isWhole } = await guess(book, index, probed.evidence > 0, place, signal));

      /** @type {Spot} */
      const spot = { anchors, isInBook: anchors.length > 0 || probed.evidence > 0, isWhole };
      spots.set(key, spot);
      if (anchors.length && isReliable) void vault.set(`spot|${key}`, spot);
      return spot;
    }

    /**
     * 热门划线没有覆盖到的地方，取几句话去书内搜索
     * @param {string} book @param {TextIndex} index @param {Anchor[]} known @param {Place} place @param {AbortSignal} signal
     */
    async function probe(book, index, known, place, signal) {
      const zones = place.isPage ? 2 : Math.min(MAX_PROBES, Math.max(3, Math.ceil(index.text.length / ZONE)));
      const size = index.text.length / zones;
      const covered = new Set(known.map((a) => Math.min(zones - 1, Math.floor(a.at / size))));
      const chapters = new Set(known.map((a) => a.chapterUid));
      /** @type {Anchor[]} */
      const anchors = [];
      let evidence = 0;
      let asked = 0;
      let failures = 0;
      /** @type {unknown} */
      let lastError;
      for (let round = 0; round < ROUNDS; round++) {
        const probes = pickProbes(index, zones, round).filter((p) => !covered.has(Math.min(zones - 1, Math.floor(p.at / size))));
        // 一屏里已经有一处确定，另一处多半在同一章，不必再问
        if (!probes.length || (place.isPage && known.length > 1)) break;
        const hits = await mapLimited(probes, 3, (p) => library.findInBook(book, p.text, signal), signal).catch((error) => {
          signal.throwIfAborted();
          lastError = error;
          failures++;
          return [];
        });
        hits.forEach((hit, i) => {
          if (hit) asked++;
          if (!hit?.total) return;
          evidence++;
          const { places } = hit;
          // 在书里重复出现的句子，只有恰好一处落在已知的章节时才可信
          const nearby = places.filter((p) => chapters.has(p.chapterUid) || place.trail.recent.includes(p.chapterUid));
          const found = hit.total === 1 && places.length === 1 ? places[0] : nearby.length === 1 ? nearby[0] : null;
          if (found) anchors.push({ ...found, at: probes[i].at });
        });
        if (known.length || anchors.length || evidence > 1) break;
      }
      // 接口不通与「书里没有」是两回事
      if (failures && !known.length && !anchors.length && !evidence) throw lastError;
      return { anchors, evidence, asked };
    }

    /** 目录与每章的次序。取不到时返回空目录 @param {string} book @param {AbortSignal} signal */
    async function outline(book, signal) {
      const toc = await archive.toc(book, signal).catch((error) => {
        signal.throwIfAborted();
        report('matcher.toc', error);
        return [];
      });
      return { toc, position: new Map(toc.map(({ uid }, i) => [uid, i])) };
    }

    /**
     * 导入的一章可能连着书城版的好几章，其中一些没有热门划线。补上夹在中间的，以及前后还有大段文字没有着落时的相邻章节
     * @param {string} book @param {TextIndex} index @param {Anchor[]} known @param {Place} place @param {AbortSignal} signal
     * @returns {Promise<Anchor[]>}
     */
    async function extend(book, index, known, place, signal) {
      const sorted = [...known].sort((a, b) => a.at - b.at);
      const { toc, position } = await outline(book, signal);
      const uids = [...new Set(sorted.map((a) => a.chapterUid))].filter((uid) => position.has(uid));
      if (!uids.length) return [];
      const places = uids.map((uid) => /** @type {number} */ (position.get(uid)));
      const [low, high] = [Math.min(...places), Math.max(...places)];
      // 相隔太远说明其中有的只是引用了别处的句子
      if (high - low > MAX_NEIGHBORS) return [];
      /** @type {number[]} */
      const wanted = [];
      for (let i = low + 1; i < high; i++) if (!places.includes(i)) wanted.push(i);

      // 书城版的位置把标签也算在内，实际的字数只会更少
      const first = sorted[0];
      for (let i = low - 1, spare = first.at - first.offset; i >= 0 && spare > UNCOVERED && wanted.length < MAX_NEIGHBORS; i--) {
        wanted.push(i);
        spare -= toc[i].words || UNCOVERED;
      }
      const last = sorted[sorted.length - 1];
      const behind = toc[high].words ? Math.max(0, toc[high].words - last.offset * 0.6) : Infinity;
      for (let i = high + 1, spare = index.text.length - last.at - behind; i < toc.length && spare > UNCOVERED && wanted.length < MAX_NEIGHBORS; i++) {
        wanted.push(i);
        spare -= toc[i].words || UNCOVERED;
      }
      const found = await mapLimited(wanted, 2, (i) => verify(book, toc[i].uid, index, place, true, signal), signal);
      return found.flatMap((anchors) => anchors ?? []);
    }

    /**
     * 完全没有线索时，猜可能是哪一章，取一些划线的原文，在正文里找得到才算数
     * @param {string} book @param {TextIndex} index @param {boolean} isInBook 已知书里有这段话
     * @param {Place} place @param {AbortSignal} signal
     * @returns {Promise<{ anchors: Anchor[], isWhole: boolean }>}
     */
    async function guess(book, index, isInBook, place, signal) {
      const { trail } = place;
      const { toc, position } = await outline(book, signal);
      /** @type {number[]} */
      const candidates = [];
      /** 标题唯一相同的一章 @type {number | null} */
      let namesake = null;
      const add = (/** @type {number | undefined} */ i) => {
        const uid = i === undefined ? undefined : toc[i]?.uid;
        if (uid !== undefined && !candidates.includes(uid)) candidates.push(uid);
      };
      // 标题相同
      const heading = bareTitle(place.heading);
      if (heading.length >= 2) {
        const far = (/** @type {number} */ i) => Math.abs(i - (place.order ?? 0));
        const scored = toc.map(({ title }, i) => ({ i, score: titleSimilarity(heading, bareTitle(title)) })).filter((t) => t.score > 0.6);
        scored.sort((a, b) => b.score - a.score || far(a.i) - far(b.i));
        for (const { i } of scored.slice(0, 2)) add(i);
        if (scored.length === 1 || scored[0]?.score > (scored[1]?.score ?? 0)) namesake = toc[scored[0].i].uid;
      }
      // 接着上次读到的地方
      if (place.isPage) for (const uid of trail.recent.slice(0, 1)) for (const step of [0, 1, -1]) add((position.get(uid) ?? NaN) + step);
      else if (place.order !== null) {
        for (const step of [1, -1, 2, -2, 3, -3]) {
          const uids = trail.chapters.get(place.order - step);
          const edge = uids?.at(step > 0 ? -1 : 0);
          if (edge !== undefined) add((position.get(edge) ?? NaN) + step);
        }
      }

      /** @param {number[]} uids @returns {Promise<Anchor[]>} */
      const firstOf = async (uids) => {
        for (const uid of uids) {
          const anchors = await verify(book, uid, index, place, isInBook && (uid === namesake || trail.recent.includes(uid)), signal);
          if (anchors.length) return anchors;
        }
        return [];
      };
      const likely = candidates.slice(0, MAX_GUESSES);
      let anchors = await firstOf(likely);
      if (anchors.length || !isInBook) return { anchors, isWhole: false };

      // 全站搜索的结果里带有章节，没有阅读权限的也一样
      const found = await findChapter(book, index, signal);
      anchors = await firstOf(found.filter((uid) => !likely.includes(uid)));
      if (anchors.length) return { anchors, isWhole: false };
      // 书里有这段话，又能确定是哪一章，只是还没有碰上落在这里的划线：核对整章
      const uid = found[0] ?? namesake;
      return uid === null ? { anchors, isWhole: false } : { anchors: [{ chapterUid: uid, offset: 0, at: 0 }], isWhole: true };
    }

    /** 用全站搜索查一句话在这本书的哪一章 @param {string} book @param {TextIndex} index @param {AbortSignal} signal @returns {Promise<number[]>} */
    async function findChapter(book, index, signal) {
      const probes = pickProbes(index, 2);
      const results = await mapLimited(probes, 2, (p) => library.searchStore(p.text, signal), signal).catch((error) => {
        signal.throwIfAborted();
        report('matcher.findChapter', error);
        return [];
      });
      const uids = results.flatMap((list) => list ?? []).filter((b) => b.id === book && b.chapterUid !== null).map((b) => Number(b.chapterUid));
      return [...new Set(uids)];
    }

    /** @param {string} book @param {number} uid @param {TextIndex} index @param {Place} place @param {boolean} isNear @param {AbortSignal} signal */
    async function verify(book, uid, index, place, isNear, signal) {
      try {
        const chapter = await archive.load(book, uid, signal);
        const known = alignKnown(book, index, [uid], isNear);
        if (known.length) return known;
        const sample = chapter.underlines
          .filter((u) => !chapter.quotes.has(rangeKey(u)) && u.end - u.start >= MIN_PROOF)
          // 接着上一屏的位置往后找；没有时先试长句，长句更能说明问题
          .sort((a, b) =>
            place.isPage && place.trail.recent[0] === uid
              ? Math.abs(a.start - place.trail.offset) - Math.abs(b.start - place.trail.offset)
              : b.end - b.start - (a.end - a.start)
          )
          .slice(0, place.isPage ? SAMPLE.page : SAMPLE.chapter)
          .map((u) => ({ ...u, chapterUid: uid }));
        if (!sample.length) return [];
        await collectQuotes(library, book, sample, signal, (quotes, answered) => archive.store(book, quotes, answered));
        return alignKnown(book, index, [uid], isNear);
      } catch (error) {
        signal.throwIfAborted();
        report('matcher.verify', error);
        return [];
      }
    }

    /**
     * 正文可能只是书城版一章里的一部分，用对照点估算范围，不去核对明显在外面的划线
     * @param {Anchor[]} anchors 同一章的 @param {number} length
     */
    function windowOf(anchors, length) {
      const chain = consistentChain(anchors);
      const first = chain[0];
      const last = chain[chain.length - 1];
      return { low: first.offset - first.at * SPREAD - SLACK, high: last.offset + (length - last.at) * SPREAD + SLACK };
    }

    /**
     * 已经有原文的划线，以及还要去问的
     * @param {string} book @param {TextIndex} index @param {Spot} spot @param {Place} place
     */
    function select(book, index, { anchors, isWhole }, place) {
      const { length } = index.text;
      /** @type {({ chapterUid: number, distance: number } & Underline)[]} */
      let wanted = [];
      for (const chapterUid of new Set(anchors.map((a) => a.chapterUid))) {
        const here = anchors.filter((a) => a.chapterUid === chapterUid);
        const { low, high } = isWhole ? { low: -Infinity, high: Infinity } : windowOf(here, length);
        // 从正在读的地方向两边取，眼前的划线最先出现
        const near = here.reduce((a, b) => (Math.abs(b.at - place.focus * length) < Math.abs(a.at - place.focus * length) ? b : a));
        for (const u of archive.get(book, chapterUid)?.underlines ?? []) {
          if (u.end > low && u.start < high) wanted.push({ ...u, chapterUid, distance: Math.abs(u.start - near.offset) + Math.abs(near.at - place.focus * length) });
        }
      }
      const limit = place.isPage && !isWhole ? LIMIT.page : LIMIT.chapter;
      if (wanted.length > limit) wanted = wanted.sort((a, b) => (place.isPage ? a.distance - b.distance : b.count - a.count)).slice(0, limit);
      wanted.sort((a, b) => a.distance - b.distance);
      /** @type {Quote[]} */
      const quotes = [];
      const pending = wanted.filter((u) => {
        const quote = archive.get(book, u.chapterUid)?.quotes.get(rangeKey(u));
        if (quote) quotes.push(quote);
        return quote === undefined;
      });
      return { quotes, pending, total: wanted.length };
    }

    /** 记下读到了哪里，下一章、下一屏从这里接着找 @param {Spot} spot @param {Place} place */
    function remember({ anchors }, { trail, order, isPage }) {
      const uids = [...new Set([...anchors].sort((a, b) => a.at - b.at).map((a) => a.chapterUid))];
      if (!uids.length) return;
      if (order !== null && !isPage) trail.chapters.set(order, uids);
      trail.recent = [...uids, ...trail.recent.filter((uid) => !uids.includes(uid))].slice(0, RECENT);
      trail.offset = Math.max(...anchors.map((a) => a.offset));
    }

    return {
      findSpot,

      /**
       * 位置还没有全部确定时，先给出已经有原文的那些
       * @param {string} book @param {TextIndex} index @param {Spot} spot @param {Place} place @param {AbortSignal} signal @returns {Promise<PageQuotes>}
       */
      async preview(book, index, spot, place, signal) {
        await mapLimited([...new Set(spot.anchors.map((a) => a.chapterUid))], 2, (uid) => archive.load(book, uid, signal), signal);
        const { quotes, total } = select(book, index, spot, place);
        return { quotes, anchors: spot.anchors, done: quotes.length, total };
      },

      /** 不发请求，只用已经取到的 @param {string} book @param {TextIndex} index @param {Place} place @returns {PageQuotes} */
      peek(book, index, place) {
        let spot = spots.get(keyOf(book, index));
        if (!spot) {
          const { recent } = place.trail;
          const anchors = align(index, archive.knownMarks(book)).anchors;
          spot = { anchors: anchors.length ? anchors : alignKnown(book, index, recent, true), isInBook: true };
          // 说不准在哪里时，把刚读过的几章都拿来试，放不放得下由 locate.js 决定
          if (!spot.anchors.length) spot = { anchors: recent.map((uid) => ({ chapterUid: uid, offset: 0, at: 0 })), isInBook: true, isWhole: true };
        }
        return { quotes: select(book, index, spot, place).quotes, anchors: spot.anchors, done: 0, total: 0 };
      },

      /**
       * 取回这段正文里全部划线的原文，边取边通知
       * @param {string} book @param {TextIndex} index @param {Spot} spot @param {Place} place
       * @param {AbortSignal} signal @param {(page: PageQuotes) => void} onUpdate @returns {Promise<PageQuotes>}
       */
      async collect(book, index, spot, place, signal, onUpdate) {
        const { anchors } = spot;
        const uids = [...new Set(anchors.map((a) => a.chapterUid))];
        await mapLimited(uids, 2, (uid) => archive.load(book, uid, signal), signal);
        remember(spot, place);
        const { pending } = select(book, index, spot, place);
        let left = pending.length;
        const current = () => {
          const { quotes, total } = select(book, index, spot, place);
          return { quotes, anchors, done: total - left, total };
        };
        if (pending.length) {
          onUpdate(current());
          await collectQuotes(library, book, pending, signal, (quotes, answered) => {
            archive.store(book, quotes, answered);
            left -= answered.length;
            onUpdate(current());
          }).catch((error) => {
            signal.throwIfAborted();
            // 已经有一部分可以显示时，取不到的就算了
            if (!current().quotes.length) throw error;
            report('matcher.collect', error);
          });
          archive.save(book, uids);
        }
        const result = current();
        // 个别取不回来的不再等待
        return { ...result, done: result.total };
      },

      /** @param {string} book */
      forget(book) {
        spots.deleteWhere((key) => key.startsWith(`${book}|`));
        void vault.deletePrefix(`spot|${book}|`);
      },
    };
  }

  /**
   * 自己导入的书，想法从哪里来。
   *
   * 1. 先用这本书自己的编号去取。微信读书如果已经替它匹配好，直接用结果。
   * 2. 取不到时，在书城里找到同一本书（identify.js），再找到眼前这段正文在书里的位置，
   *    取回那里的划线（matcher.js），按原文放回导入的正文里（locate.js，每次重新排版都会重做）。
   *
   * 找书只在第一次打开时进行，结果记在本机；读者也可以自己指定，或关闭某一本。
   * 导入的一本可能对应书城里分开卖的几卷，所以允许同时对应几本。
   *
   * @typedef {import('./library.js').Library} Library
   * @typedef {import('./library.js').Book} Book
   * @typedef {import('./library.js').BookResult} BookResult
   * @typedef {import('./locate.js').Quote} Quote
   * @typedef {import('./locate.js').Anchor} Anchor
   * @typedef {import('./text.js').TextIndex} TextIndex
   * @typedef {import('./matcher.js').Trail} Trail
   * @typedef {import('./matcher.js').Place} Place
   * @typedef {import('../thoughts/geometry.js').Range} Range
   *
   * @typedef {'off' | 'unreadable' | 'short' | 'notfound' | 'chapter'} Unmatched
   *   off 读者已关闭；unreadable 读不到正文；short 本章文字太少；notfound 书城里没有；chapter 那本书里没有这一章
   * @typedef {(
   *   | { kind: 'direct', ranges: Range[] }
   *   | { kind: 'matched', book: Book, quotes: Quote[], anchors: Anchor[], done: number, total: number }
   *   | { kind: 'none', reason: Unmatched, book?: Book }
   * )} Source
   *
   * @typedef {{
   *   bookId: string, chapterUid: string | number, title: string, author: string, chapterTitle?: string,
   *   objs: import('./text.js').ContentObj[],
   *   focus: number,
   * }} Chapter focus 是当前读到的位置，0～1，从这附近开始取
   *
   * @typedef {import('./text.js').ContentObj} ContentObj
   * @typedef {{ bookId: string, chapterUid: string | number | null, title: string, author: string, chapterTitle?: string, objs: ContentObj[] }} PageRequest
   *   双栏模式的一屏。chapterUid 取不到时为 null
   * @typedef {(
   *   | { kind: 'direct' | 'matched', book: Book } & import('./matcher.js').PageQuotes
   *   | { kind: 'none', reason: Unmatched, book?: Book }
   * )} PageSource
   */

  /** 一套书最多记这么多卷 */
  const MAX_VOLUMES = 12;
  /** 用这本书自己的编号去取，最多等这么久 */
  const DIRECT_PATIENCE_MS = 2500;

  /**
   * 找不到时，第几章（双栏模式为第几屏）再完整地找一次：第 0、1、2、4、8、16……次。
   * 开头的版权页、推荐序、目录在书城版里往往没有，不能因为它们就放弃整本书；
   * 书城里确实没有的，也不能每翻一页都去搜。中间的几次只在本地比对，不发请求。
   * @param {number} misses 已经失败的次数
   */
  const isDue = (misses) => misses < 3 || Number.isInteger(Math.log2(misses));

  /**
   * @param {{
   *   library: Library,
   *   bindings: ReturnType<typeof import('./bindings.js').createBindings>,
   *   vault: import('./vault.js').Vault,
   * }} deps
   */
  function createImportedThoughts({ library, bindings, vault }) {
    /** @type {ChapterCache<Range[]>} */
    const direct = new ChapterCache(24, 10 * 60 * 1000);
    /** @type {Map<string, number>} */
    const misses = new Map();
    /** 供诊断信息使用，只有数量，不含书名与正文 @type {Record<string, unknown>} */
    let trace = {};
    const archive = createArchive({ library, vault });
    const identifier = createIdentifier({ library, archive });
    const matcher = createMatcher({ library, archive, vault });
    /** 每本导入的书读过哪些地方 @type {Map<string, Trail>} */
    const trails = new Map();
    /** 双栏模式下，每本书的划线目前取自哪一本 @type {Map<string, { kind: 'direct' | 'matched', book: Book }>} */
    const pageOrigins = new Map();

    /** @param {Pick<Chapter, 'bookId' | 'chapterUid'>} chapter @param {AbortSignal} signal */
    async function loadDirect({ bookId, chapterUid }, signal) {
      const key = `${bookId}|${chapterUid}`;
      const known = direct.get(key);
      if (known) return known;
      const request = library.underlines(bookId, chapterUid, signal).then((ranges) => {
        trace.direct = ranges.length;
        direct.set(key, ranges);
        return ranges;
      });
      try {
        return await withTimeout(request, DIRECT_PATIENCE_MS);
      } catch (error) {
        signal.throwIfAborted();
        // 导入的书可能根本不支持这个接口，继续按原文匹配
        trace.direct = 'error';
        report('imported.direct', error);
        return [];
      }
    }

    /** @param {string} book @param {import('./matcher.js').PageQuotes} page */
    const traceOf = (book, { anchors, quotes, total }) => ({ hotMarks: archive.knownMarks(book).length, anchors: anchors.length, underlines: total, quotes: quotes.length });

    /** @param {string} bookId */
    function trailOf(bookId) {
      let trail = trails.get(bookId);
      if (!trail) trails.set(bookId, (trail = createTrail()));
      return trail;
    }

    /** @param {{ bookId: string, chapterUid: string | number | null, chapterTitle?: string }} request @param {TextIndex} index @param {number} focus @param {boolean} isPage @returns {Place} */
    function placeOf({ bookId, chapterUid, chapterTitle }, index, focus, isPage) {
      const second = index.breaks.indexOf(3, 1);
      const end = index.owner[second > 0 ? Math.min(second, 40) : Math.min(40, index.owner.length)] ?? 0;
      // 阅读器没有给出章节标题时，取正文的第一行
      const heading = chapterTitle || index.objs.slice(index.owner[0], end).map((o) => o?.text ?? '').join('');
      const order = chapterUid === null || !Number.isFinite(Number(chapterUid)) ? null : Number(chapterUid);
      return { heading, order, focus, isPage, trail: trailOf(bookId) };
    }

    /**
     * 找到对应的书，以及这段正文在书里的位置：先看记下来的几本，都没有再去书城找，找到就记住
     * @param {{ bookId: string, title: string, author: string }} request @param {TextIndex} index @param {Place} place
     * @param {AbortSignal} signal @param {(book: Book, page: import('./matcher.js').PageQuotes) => void} onEarly 先确定的一部分
     * @returns {Promise<{ book: Book, spot: import('./matcher.js').Spot } | { reason: Unmatched, book?: Book }>}
     */
    async function resolve(request, index, place, signal, onEarly) {
      const { bookId } = request;
      const binding = bindings.get(bookId);
      const books = binding && !binding.off ? [{ id: binding.id, title: binding.title, author: binding.author }, ...(binding.volumes ?? [])] : [];
      let isSettled = false;
      const find = async (/** @type {Book} */ book) => {
        const spot = await matcher.findSpot(book.id, index, place, signal, (early) => {
          matcher.preview(book.id, index, early, place, signal).then(
            (page) => void (!isSettled && !signal.aborted && page.quotes.length && onEarly(book, page)),
            (error) => void (!signal.aborted && report('imported.preview', error))
          );
        });
        isSettled = true;
        return spot;
      };
      for (const book of books) {
        const spot = await find(book);
        if (spot.isInBook) return { book, spot };
      }
      const [current] = books;
      const missed = { reason: /** @type {Unmatched} */ (current ? 'chapter' : 'notfound'), book: current };
      if (binding && !binding.off && binding.manual) return missed;

      const count = misses.get(bookId) ?? 0;
      const found = await identifier.identify(request, index, new Set(books.map((b) => b.id)), isDue(count), signal);
      if (typeof found === 'string') {
        // 文字太少的章节说明不了什么，不计入次数
        if (found === 'notfound') misses.set(bookId, count + 1);
        trace.misses = count + 1;
        return current ? missed : { reason: found };
      }
      isSettled = false;
      const spot = await find(found);
      misses.delete(bookId);
      if (!current) bindings.set(bookId, found);
      else if (books.length < MAX_VOLUMES && spot.anchors.length) bindings.set(bookId, { ...current, volumes: [...books.slice(1), found] });
      return { book: found, spot };
    }

    return {
      /**
       * @param {Chapter} chapter @param {AbortSignal} signal
       * @param {(source: Source) => void} onUpdate 边取边显示，每取回一批调用一次
       * @returns {Promise<Source>}
       */
      async load(chapter, signal, onUpdate) {
        const { bookId } = chapter;
        trace = {};
        const binding = bindings.get(bookId);
        if (binding?.off) return { kind: 'none', reason: 'off' };
        if (!binding?.manual) {
          const ranges = await loadDirect(chapter, signal);
          if (ranges.length) return { kind: 'direct', ranges };
        }

        const index = indexText(chapter.objs);
        trace.textLength = index.text.length;
        if (!index.text) {
          // 封面、插图页本来就没有文字；对象很多却读不到文字，说明阅读器的数据结构变了
          const hasText = chapter.objs.length < 50 || chapter.objs.some((o) => typeof o?.text === 'string');
          return { kind: 'none', reason: hasText ? 'short' : 'unreadable' };
        }

        const place = placeOf(chapter, index, chapter.focus, false);
        const found = await resolve(chapter, index, place, signal, (book, page) => onUpdate({ kind: 'matched', book, ...page }));
        if ('reason' in found) return { kind: 'none', ...found };
        const { book, spot } = found;
        const page = await matcher.collect(book.id, index, spot, place, signal, (partial) => onUpdate({ kind: 'matched', book, ...partial }));
        Object.assign(trace, { ...traceOf(book.id, page), chapters: new Set(page.anchors.map((a) => a.chapterUid)).size });
        return { kind: 'matched', book, ...page };
      },

      /**
       * 双栏模式：只处理当前这一屏
       * @param {PageRequest} request @param {AbortSignal} signal
       * @param {(source: PageSource) => void} onUpdate @returns {Promise<PageSource>}
       */
      async loadPage(request, signal, onUpdate) {
        const { bookId, chapterUid, objs } = request;
        trace = {};
        const binding = bindings.get(bookId);
        if (binding?.off) return { kind: 'none', reason: 'off' };
        const index = indexText(objs);
        trace.textLength = index.text.length;
        if (!index.text) return { kind: 'none', reason: 'short' };
        const place = placeOf(request, index, 0, true);

        /** @param {'direct' | 'matched'} kind @param {Book} book @param {import('./matcher.js').Spot} spot */
        const run = async (kind, book, spot) => {
          pageOrigins.set(bookId, { kind, book });
          const page = await matcher.collect(book.id, index, spot, place, signal, (partial) => onUpdate({ kind, book, ...partial }));
          Object.assign(trace, traceOf(book.id, page));
          return { kind, book, ...page };
        };

        if (!binding?.manual) {
          if (chapterUid === null) trace.direct = 'unknown';
          else if ((await loadDirect({ bookId, chapterUid }, signal)).length) {
            // 编号就是它自己，核对整章即可
            const anchors = [{ chapterUid: Number(chapterUid), offset: 0, at: 0 }];
            return run('direct', { id: bookId, title: '', author: '' }, { anchors, isWhole: true });
          }
        }
        const found = await resolve(request, index, place, signal, (book, page) => onUpdate({ kind: 'matched', book, ...page }));
        if ('reason' in found) return { kind: 'none', ...found };
        return run('matched', found.book, found.spot);
      },

      /** 不发请求，用已经取到的原文先画出这一屏 @param {string} bookId @param {ContentObj[]} objs @returns {PageSource | null} */
      peekPage(bookId, objs) {
        const origin = pageOrigins.get(bookId);
        if (!origin || bindings.get(bookId)?.off) return null;
        const index = indexText(objs);
        return { ...origin, ...matcher.peek(origin.book.id, index, placeOf({ bookId, chapterUid: null }, index, 0, true)) };
      },

      /** 手动重新加载时，忘掉这本书之前的结果 @param {string} bookId */
      forget(bookId) {
        const binding = bindings.get(bookId);
        const books = binding && !binding.off ? [binding, ...(binding.volumes ?? [])] : [];
        for (const id of [pageOrigins.get(bookId)?.book.id, ...books.map((b) => b.id)]) {
          if (!id) continue;
          matcher.forget(id);
          archive.forget(id);
        }
        identifier.forget(bookId);
        pageOrigins.delete(bookId);
        trails.delete(bookId);
        misses.delete(bookId);
        direct.deleteWhere((key) => key.startsWith(`${bookId}|`));
      },

      /** @param {string} bookId @param {Book | 'auto' | 'off'} choice */
      choose(bookId, choice) {
        if (choice === 'off') bindings.set(bookId, { off: true });
        else if (choice === 'auto') bindings.set(bookId, null);
        else bindings.set(bookId, { ...choice, manual: true });
      },

      /** @param {string} keyword @param {AbortSignal} signal */
      search: (keyword, signal) => library.searchStore(keyword, signal),
      reviews: library.reviews,
      diagnostics: () => ({ ...trace }),
    };
  }

  const LIST_TIMEOUT_MS = 12000;
  const REVIEWS_TIMEOUT_MS = 15000;
  const PAGE_SIZE$1 = 30;
  const SAFE_ID = /^[\w-]{1,128}$/;

  /** @param {unknown} id @param {string} label */
  function assertSafeId(id, label) {
    const s = typeof id === 'number' && Number.isFinite(id) ? String(id) : typeof id === 'string' ? id : '';
    if (!SAFE_ID.test(s)) throw new Error(`Invalid ${label}`);
    return s;
  }

  /**
   * 接口可能以 HTTP 200 携带 errCode 或网关 HTML 登录页返回失败，不能当作「没有想法」处理。
   * @param {Response} response
   */
  async function payload(response) {
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const type = response.headers?.get?.('content-type') ?? '';
    if (type && !type.includes('json') && type.includes('text/html')) {
      throw new Error('Unexpected HTML response');
    }
    let json;
    try {
      json = await response.json();
    } catch {
      throw new Error('Invalid JSON response');
    }
    const code = json?.errCode || json?.errcode;
    if (code) throw new Error(`errCode ${code}`);
    return json?.data || json || {};
  }

  /**
   * 滚动模式下站点没有注册想法的 Vuex 模块，这里补注册一次。
   * @param {ReaderVm} vm
   * @param {import('../reader/webpack.js').WebpackBridge} webpack
   */
  function ensureStoreModule(vm, webpack) {
    const store = vm.$store;
    if (!store) return false;
    if (store._actions?.[STORE$1.syncUnderlines]) return true;
    webpack.resolveNow('review');
    if (!webpack.reviewModule) return false;
    try {
      const preserveState = Boolean(store.state?.[STORE$1.module]?.bookUnderline?.listByChapter);
      store.registerModule(STORE$1.module, webpack.reviewModule(), { preserveState });
      return true;
    } catch (error) {
      report('api.registerModule', error);
      return false;
    }
  }

  /**
   * 想法数据的读取。优先走站点自己的 Vuex action，拿不到模块时直接请求同源接口。
   * @param {import('../reader/webpack.js').WebpackBridge} webpack
   */
  function createThoughtsApi(webpack) {
    return {
      /**
       * 本章所有带想法的文字范围
       * @param {ReaderVm} vm @param {string | number} chapterUid @param {AbortController} controller
       * @returns {Promise<any[]>}
       */
      async listRanges(vm, chapterUid, controller) {
        const { bookId } = vm;
        let list;
        if (ensureStoreModule(vm, webpack)) {
          await withTimeout(vm.$store.dispatch(STORE$1.syncUnderlines, { bookId, chapterUid }), LIST_TIMEOUT_MS, controller);
          list = vm.$store.state[STORE$1.module]?.bookUnderline?.listByChapter?.[chapterUid];
        } else {
          const safeBook = assertSafeId(bookId, 'bookId');
          const safeChapter = assertSafeId(chapterUid, 'chapterUid');
          const query = new URLSearchParams({ bookId: safeBook, chapterUid: safeChapter });
          const request = fetch(`${API.underlines}?${query}`, { credentials: 'same-origin', signal: controller.signal });
          list = (await withTimeout(request.then(payload), LIST_TIMEOUT_MS, controller)).underlines;
        }
        return Array.isArray(list) ? list : [];
      },

      /**
       * 某处文字的热门想法
       * @param {ReaderVm} vm @param {string | number} chapterUid @param {string} range @param {AbortController} controller
       * @returns {Promise<{ pageReviews?: any[], maxIdx?: number, hasMore?: number, range?: string, totalCount?: number }>}
       */
      async listReviews(vm, chapterUid, range, controller) {
        const { bookId } = vm;
        if (ensureStoreModule(vm, webpack)) {
          const request = vm.$store.dispatch(STORE$1.syncReviews, { bookId, chapterUid, range });
          return (await withTimeout(request, REVIEWS_TIMEOUT_MS, controller)) ?? {};
        }
        const safeBook = assertSafeId(bookId, 'bookId');
        const safeChapter = assertSafeId(chapterUid, 'chapterUid');
        const request = fetch(API.reviews, {
          method: 'POST',
          credentials: 'same-origin',
          signal: controller.signal,
          headers: { 'Content-Type': 'application/json;charset=UTF-8' },
          body: JSON.stringify({
            bookId: safeBook,
            chapterUid: Number.isFinite(Number(chapterUid)) ? Number(chapterUid) : safeChapter,
            reviews: [{ range, maxIdx: 0, count: PAGE_SIZE$1, synckey: 0 }],
          }),
        });
        return (await withTimeout(request.then(payload), REVIEWS_TIMEOUT_MS, controller)).reviews?.[0] ?? {};
      },

      /**
       * 「我的想法」只在打开面板时用于合并，后台同步即可，失败也不影响书友划线
       * @param {ReaderVm} vm
       */
      syncMine(vm) {
        const store = vm.$store;
        ensureStoreModule(vm, webpack);
        if (!vm.hasLogin || !store?._actions?.[STORE$1.syncUserThoughts]) return;
        Promise.resolve()
          .then(() => store.dispatch(STORE$1.syncUserThoughts, { bookId: vm.bookId }))
          .catch((error) => report('api.syncMine', error));
      },

      /** @param {ReaderVm} vm @returns {any[]} */
      mine: (vm) => vm.$store?.state?.[STORE$1.module]?.userThoughts?.list ?? [],
    };
  }

  /**
   * 想法划线的几何计算。全部为纯函数，坐标相对于正文容器左上角。
   *
   * @typedef {{ x: number, y: number, w: number, h: number }} Rect
   * @typedef {{ start: number, end: number }} Range
   * @typedef {Range & { id: string, rects: Rect[] }} Group 一处想法，可能跨多行
   * @typedef {{ x1: number, x2: number, y: number }} Segment
   * @typedef {{ groups: Group[], byId: Map<string, Group>, segments: Segment[], buckets: Map<number, Group[]> }} Geometry
   */

  const BUCKET = 64;
  const round1 = (/** @type {number} */ n) => Math.round(n * 10) / 10;

  /** @type {Geometry} */
  const EMPTY_GEOMETRY = { groups: [], byId: new Map(), segments: [], buckets: new Map() };

  /** 接口里的范围是 "start-end"，部分字段直接给出对象 @param {unknown} value @returns {Range | null} */
  function parseRange(value) {
    if (!value) return null;
    const { start, end } = /** @type {any} */ (value);
    if (typeof start === 'number' && typeof end === 'number') return { start, end };
    const m = /^(\d+)-(\d+)$/.exec(String(value));
    return m && +m[2] >= +m[1] ? { start: +m[1], end: +m[2] } : null;
  }

  /** @param {Range} a @param {Range} b */
  const overlaps = (a, b) => a.start < b.end && b.start < a.end;

  /** @param {any} r @returns {Rect | null} */
  function toRect(r) {
    const x = Number(r?.x);
    const y = Number(r?.y);
    const w = Number(r?.w);
    const h = Number(r?.h);
    return Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0
      ? { x, y, w, h }
      : null;
  }

  /**
   * 同一行上互相重叠的想法合并成一条虚线，否则两套虚线错开叠加会变成实线。
   * 首尾相接但不重叠的保持分开，读者仍能看出这是两处。
   * @param {Rect[]} rects @returns {Segment[]}
   */
  function mergeSegments(rects) {
    /** @type {Segment[]} */
    const result = [];
    const sorted = rects
      .map((r) => ({ x1: r.x, x2: r.x + r.w, y: Math.round(r.y + r.h) - 0.5 }))
      .sort((a, b) => a.y - b.y || a.x1 - b.x1);
    for (const seg of sorted) {
      const last = result[result.length - 1];
      if (last && last.y === seg.y && seg.x1 < last.x2 - 1) last.x2 = Math.max(last.x2, seg.x2);
      else result.push(seg);
    }
    return result;
  }

  /**
   * @param {Range[]} ranges
   * @param {(range: Range) => unknown[]} rectsOf 由阅读器给出某段文字占据的矩形
   * @param {{ inTextOrder?: boolean }} [options] inTextOrder 双栏时上下跳转按正文先后，而不是自上而下
   * @returns {Geometry}
   */
  function buildGeometry(ranges, rectsOf, { inTextOrder = false } = {}) {
    /** @type {Map<string, Group>} */
    const byId = new Map();
    /** @type {Rect[]} */
    const allRects = [];
    for (const { start, end } of ranges) {
      const id = `${start}-${end}`;
      if (byId.has(id)) continue;
      /** @type {Rect[]} */
      const rects = [];
      for (const raw of rectsOf({ start, end })) {
        const rect = toRect(raw);
        if (rect) rects.push(rect);
      }
      if (!rects.length) continue;
      rects.sort((a, b) => a.y - b.y || a.x - b.x);
      byId.set(id, { id, start, end, rects });
      for (const r of rects) allRects.push(r);
    }

    const groups = [...byId.values()].sort((a, b) =>
      inTextOrder ? a.start - b.start || a.end - b.end : a.rects[0].y - b.rects[0].y || a.rects[0].x - b.rects[0].x
    );

    // 按纵向分桶，指针移动时只需检查一两个桶
    /** @type {Map<number, Group[]>} */
    const buckets = new Map();
    for (const group of groups) {
      let lastKey = NaN;
      for (const { y, h } of group.rects) {
        const endKey = Math.floor((y + h) / BUCKET);
        for (let k = Math.floor(y / BUCKET); k <= endKey; k++) {
          if (k === lastKey) continue;
          lastKey = k;
          const bucket = buckets.get(k);
          if (bucket) {
            if (bucket[bucket.length - 1] !== group) bucket.push(group);
          } else {
            buckets.set(k, [group]);
          }
        }
      }
    }

    return { groups, byId, segments: mergeSegments(allRects), buckets };
  }

  /**
   * 找到某个点所在的想法。范围互相嵌套时取最短的一处，否则短的那处永远点不到。
   * @param {Geometry} geometry @param {number} x @param {number} y
   * @returns {Group | null}
   */
  function hitTest(geometry, x, y) {
    /** @type {Group | null} */
    let best = null;
    for (const group of geometry.buckets.get(Math.floor(y / BUCKET)) ?? []) {
      if (best && group.end - group.start >= best.end - best.start) continue;
      if (group.rects.some((r) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h)) best = group;
    }
    return best;
  }

  /** @param {Segment[]} segments */
  function toPath(segments) {
    let d = '';
    for (let i = 0; i < segments.length; i++) {
      const { x1, x2, y } = segments[i];
      d += `M${round1(x1)} ${y}H${round1(x2)}`;
    }
    return d;
  }

  /**
   * 书城一侧的只读接口：找书、在书内定位一句话、读取划线与想法。
   * 请求全部发往微信读书自己的域名，使用读者已有的登录状态。
   *
   * @typedef {import('./locate.js').Quote} Quote
   * @typedef {{ id: string, title: string, author: string }} Book
   * @typedef {Book & { popularity: number, excerpt: string, chapterUid: number | null }} BookResult
   *   excerpt 与 chapterUid 是命中的正文与所在章节，按书名命中时为空
   * @typedef {{ start: number, end: number, count: number }} Underline
   * @typedef {Quote & { count: number }} HotMark 热门划线
   * @typedef {{ uid: number, title: string, words: number }} TocItem
   */

  const TIMEOUT_MS = 12000;
  const SEARCH_COUNT = 20;
  /** 一本书的热门划线最多约一千条，一次取完 */
  const MARKS_COUNT = 2000;
  const MARKS_TIMEOUT_MS = 20000;
  /** 网络抖动时稍等再试一次 */
  const RETRY_AFTER_MS = 500;
  /** 每处划线取几条想法来确定原文；书友选中的起止可能与这处划线略有出入 */
  const SAMPLES = 3;
  /** 打开一处想法时最多取这么多条。原生面板的「加载更多」只认当前这本书，因此一次取够 */
  const MAX_REVIEWS = 60;
  const PAGE_SIZE = 30;
  const PAGING_BUDGET_MS = 1500;

  /** @param {any} entry @returns {BookResult | null} */
  function toBook(entry) {
    const info = entry?.bookInfo;
    const content = entry?.bookContentInfo;
    if (!info?.bookId || !info.title || /^CB_/i.test(info.bookId)) return null;
    return {
      id: String(info.bookId),
      title: String(info.title),
      author: String(info.author ?? ''),
      popularity: Number(info.newRatingCount) || 0,
      excerpt: String(content?.abstract ?? ''),
      chapterUid: Number.isFinite(content?.chapterUid) ? content.chapterUid : null,
    };
  }

  function createLibrary() {
    /** @param {string} path @param {{ query?: Record<string, string>, body?: object, timeout?: number }} options @param {AbortSignal} signal */
    async function request(path, options, signal) {
      try {
        return await send(path, options, signal);
      } catch (error) {
        // 接口明确拒绝时（errCode、429 以外的 4xx）再试也一样
        if (signal.aborted || /errCode|HTTP 4(?!29)/.test(String(error))) throw error;
        await new Promise((resolve) => setTimeout(resolve, RETRY_AFTER_MS));
        return send(path, options, signal);
      }
    }

    /** @param {string} path @param {{ query?: Record<string, string>, body?: object, timeout?: number }} options @param {AbortSignal} signal */
    async function send(path, { query, body, timeout = TIMEOUT_MS }, signal) {
      signal.throwIfAborted();
      const controller = new AbortController();
      const abort = () => controller.abort(signal.reason);
      signal.addEventListener('abort', abort, { once: true });
      try {
        const response = fetch(query ? `${path}?${new URLSearchParams(query)}` : path, {
          credentials: 'same-origin',
          signal: controller.signal,
          ...(body && {
            method: 'POST',
            headers: { 'Content-Type': 'application/json;charset=UTF-8' },
            body: JSON.stringify(body),
          }),
        });
        return await withTimeout(response.then(payload), timeout, controller);
      } finally {
        signal.removeEventListener('abort', abort);
      }
    }

    /** @param {string} bookId @param {number} chapterUid @param {object[]} reviews @param {AbortSignal} signal @returns {Promise<any[]>} */
    async function readReviews(bookId, chapterUid, reviews, signal) {
      const body = { bookId: assertSafeId(bookId, 'bookId'), chapterUid, reviews };
      const result = (await request(API.reviews, { body }, signal)).reviews;
      return Array.isArray(result) ? result : [];
    }

    return {
      /**
       * 按书名或正文里的一句话搜索书城
       * @param {string} keyword @param {AbortSignal} signal @returns {Promise<BookResult[]>}
       */
      async searchStore(keyword, signal) {
        const query = { keyword, maxIdx: '0', fragmentSize: '120', count: String(SEARCH_COUNT) };
        const { books } = await request(API.searchStore, { query }, signal);
        if (!Array.isArray(books)) return [];
        return /** @type {BookResult[]} */ (books.map(toBook).filter(Boolean));
      },

      /**
       * 某句话出现在书里的哪些位置。位置与划线的 range 使用同一套坐标。
       * 没有阅读权限的章节里也有时，total 会大于 places 的数量：知道书里有这句话，但不知道在哪里。
       * @param {string} bookId @param {string} text @param {AbortSignal} signal
       * @returns {Promise<{ places: { chapterUid: number, offset: number }[], total: number }>}
       */
      async findInBook(bookId, text, signal) {
        const query = { bookId: assertSafeId(bookId, 'bookId'), keyword: text, maxIdx: '0', count: '5', fragmentSize: '60', onlyCount: '0' };
        const { result, totalCount } = await request(API.searchInBook, { query }, signal);
        const key = normalize(text);
        const hits = Array.isArray(result) ? result : [];
        const places = hits
          .filter((hit) => normalize([hit?.keyword].flat().join('')).includes(key) || normalize(String(hit?.abstract ?? '')).includes(key))
          .map((hit) => ({ chapterUid: Number(hit.chapterUid), offset: Number(hit.keywordStart ?? hit.absStart) }))
          .filter((hit) => Number.isFinite(hit.chapterUid) && Number.isFinite(hit.offset));
        // 给了结果却都不是这句话，说明是分词后的近似命中
        return { places, total: hits.length && !places.length ? 0 : Math.max(places.length, Number(totalCount) || 0) };
      },

      /**
       * 整本书的热门划线
       * @param {string} bookId @param {AbortSignal} signal @returns {Promise<HotMark[]>}
       */
      async hotMarks(bookId, signal) {
        const query = { bookId: assertSafeId(bookId, 'bookId'), count: String(MARKS_COUNT) };
        const result = await request(API.hotMarks, { query, timeout: MARKS_TIMEOUT_MS }, signal);
        const items = (result.bestBookMarks ?? result).items;
        /** @type {HotMark[]} */
        const marks = [];
        for (const item of Array.isArray(items) ? items : []) {
          const range = parseRange(item?.range);
          const chapterUid = Number(item?.chapterUid);
          const text = String(item?.markText ?? '').trim();
          if (range && text && Number.isFinite(chapterUid)) marks.push({ bookId, chapterUid, ...range, text, count: Number(item.totalCount) || 0 });
        }
        return marks;
      },

      /** 目录，按阅读顺序 @param {string} bookId @param {AbortSignal} signal @returns {Promise<TocItem[]>} */
      async toc(bookId, signal) {
        const response = await request(API.toc, { body: { bookIds: [assertSafeId(bookId, 'bookId')] } }, signal);
        const [entry] = Array.isArray(response) ? response : (response.data ?? []);
        const list = entry?.updated ?? entry?.chapterInfos ?? [];
        return (Array.isArray(list) ? list : [])
          .map((/** @type {any} */ item) => ({ uid: Number(item?.chapterUid), title: String(item?.title ?? ''), words: Number(item?.wordCount) || 0, order: Number(item?.chapterIdx) || 0 }))
          .filter((/** @type {{ uid: number }} */ item) => Number.isFinite(item.uid))
          .sort((/** @type {{ order: number }} */ a, /** @type {{ order: number }} */ b) => a.order - b.order)
          .map(({ uid, title, words }) => ({ uid, title, words }));
      },

      /**
       * 一章里所有带想法的位置
       * @param {string} bookId @param {string | number} chapterUid @param {AbortSignal} signal @returns {Promise<Underline[]>}
       */
      async underlines(bookId, chapterUid, signal) {
        const query = { bookId: assertSafeId(bookId, 'bookId'), chapterUid: assertSafeId(chapterUid, 'chapterUid') };
        const { underlines } = await request(API.underlines, { query }, signal);
        /** @type {Map<string, Underline>} */
        const unique = new Map();
        for (const item of Array.isArray(underlines) ? underlines : []) {
          const range = parseRange(item?.range);
          if (range) unique.set(`${range.start}-${range.end}`, { ...range, count: Number(item.count) || 0 });
        }
        return [...unique.values()];
      },

      /**
       * 划线接口只给位置，不给文字；原文附在这些位置的想法里，可以一次问多处。
       * @param {string} bookId @param {number} chapterUid @param {Underline[]} underlines @param {AbortSignal} signal
       * @returns {Promise<{ quotes: Quote[], missing: Underline[] }>} missing 为接口没有答复的位置
       */
      async quotes(bookId, chapterUid, underlines, signal) {
        const asked = underlines.map(({ start, end }) => ({ range: `${start}-${end}`, maxIdx: 0, count: SAMPLES, synckey: 0 }));
        const answers = await readReviews(bookId, chapterUid, asked, signal);
        const byRange = new Map(answers.map((answer) => [String(answer?.range ?? ''), answer]));
        /** @type {Quote[]} */
        const quotes = [];
        /** @type {Underline[]} */
        const missing = [];
        underlines.forEach((underline, i) => {
          const { range } = asked[i];
          const answer = byRange.get(range) ?? (answers.length === asked.length && !answers[i]?.range ? answers[i] : null);
          if (!answer) {
            missing.push(underline);
            return;
          }
          const samples = (Array.isArray(answer.pageReviews) ? answer.pageReviews : [])
            .map((/** @type {any} */ entry) => entry?.review ?? entry)
            .filter((/** @type {any} */ review) => typeof review?.abstract === 'string' && review.abstract.trim());
          const best = samples.find((/** @type {any} */ review) => review.range === range) ?? samples[0];
          if (best) quotes.push({ bookId, chapterUid, start: underline.start, end: underline.end, text: best.abstract });
        });
        return { quotes, missing };
      },

      /**
       * 一处划线下的想法
       * @param {Quote} quote @param {AbortSignal} signal
       * @returns {Promise<{ pageReviews: any[], totalCount: number }>}
       */
      async reviews({ bookId, chapterUid, start, end }, signal) {
        const range = `${start}-${end}`;
        const startedAt = performance.now();
        /** @type {any[]} */
        const pageReviews = [];
        let totalCount = 0;
        let maxIdx = 0;
        let synckey = 0;
        for (;;) {
          /** @type {any} */
          let page;
          try {
            [page] = await readReviews(bookId, chapterUid, [{ range, maxIdx, count: PAGE_SIZE, synckey }], signal);
          } catch (error) {
            if (!pageReviews.length) throw error;
            break; // 后面几页取不到时，先显示已有的
          }
          const items = Array.isArray(page?.pageReviews) ? page.pageReviews : [];
          pageReviews.push(...items);
          totalCount = Math.max(totalCount, Number(page?.totalCount) || 0);
          const next = Number(page?.maxIdx) || pageReviews.length;
          const enough = pageReviews.length >= MAX_REVIEWS || performance.now() - startedAt > PAGING_BUDGET_MS;
          if (!page?.hasMore || !items.length || next <= maxIdx || enough) break;
          maxIdx = next;
          synckey = Number(page.synckey) || 0;
        }
        return { pageReviews, totalCount: Math.max(totalCount, pageReviews.length) };
      },
    };
  }

  /**
   * 把取到的划线与匹配结果存进 IndexedDB，再次打开同一本书时立刻就能显示，断网时也能用。
   * 只是缓存：打不开、写不进都不影响使用，读不到就重新取。
   */

  const NAME = 'weread-styler';
  const STORE = 'cache';
  const CAPACITY = 2000;
  /** 久未使用的自动清理 */
  const EXPIRE_MS = 60 * 24 * 60 * 60 * 1000;

  /** @template T @param {IDBRequest<T>} request @returns {Promise<T>} */
  const done = (request) =>
    new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });

  /** @param {IDBFactory | null | undefined} factory */
  function createVault(factory) {
    /** @type {Promise<IDBDatabase | null> | null} */
    let opening = null;

    const open = () =>
      (opening ??= (async () => {
        if (!factory) return null;
        try {
          const request = factory.open(NAME, 1);
          request.onupgradeneeded = () => request.result.createObjectStore(STORE).createIndex('at', 'at');
          const db = await done(request);
          // 其他标签页升级或清除数据时让出
          db.onversionchange = () => db.close();
          prune(db).catch((error) => report('vault.prune', error));
          return db;
        } catch (error) {
          report('vault.open', error);
          return null;
        }
      })());

    /** @param {IDBDatabase} db */
    async function prune(db) {
      const store = db.transaction(STORE, 'readwrite').objectStore(STORE);
      let surplus = (await done(store.count())) - CAPACITY;
      const oldest = store.index('at').openCursor();
      oldest.onsuccess = () => {
        const cursor = oldest.result;
        if (!cursor || (surplus-- <= 0 && Date.now() - Number(cursor.key) < EXPIRE_MS)) return;
        cursor.delete();
        cursor.continue();
      };
    }

    /** @template T @param {IDBTransactionMode} mode @param {(store: IDBObjectStore) => IDBRequest<T>} task @returns {Promise<T | undefined>} */
    async function run(mode, task) {
      try {
        const db = await open();
        return db ? await done(task(db.transaction(STORE, mode).objectStore(STORE))) : undefined;
      } catch (error) {
        report('vault', error);
        return undefined;
      }
    }

    return {
      /** @param {string} key @returns {Promise<{ at: number, value: any } | undefined>} */
      get: (key) => run('readonly', (store) => store.get(key)),
      /** @param {string} key @param {unknown} value */
      set: (key, value) => run('readwrite', (store) => store.put({ at: Date.now(), value }, key)),
      /** @param {string} prefix */
      deletePrefix: (prefix) => run('readwrite', (store) => store.delete(IDBKeyRange.bound(prefix, `${prefix}\uffff`))),
    };
  }

  const CLASS = 'wrp-neutral-block';
  /** 小于该尺寸的多半是分隔线、边框或装饰，不是底色 */
  const MIN_HEIGHT = 40;
  const MIN_WIDTH_RATIO = 0.5;
  const LIGHT_THRESHOLD = luminance(hexToRgb('#EBEBEB'));
  const DARK_THRESHOLD = luminance(hexToRgb('#2E2E2E'));

  /** @param {string} css getComputedStyle 返回的 rgb()/rgba() */
  function isNeutralBackground(css) {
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
  function blendNeutralBlocks(root) {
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

  /**
   * 从阅读页网址里读出书籍编号。
   *
   * 编号写成「校验 3 位 + 类型 1 位 + 2 + 校验 2 位 + 若干段」，每段是「两位十六进制长度 + 内容」，段与段之间用 g 隔开。
   * 类型 3 是数字编号，每 9 位十进制一段；类型 4 是文字编号（自己导入的书形如 CB_…），内容是各字符的编码。
   * 双栏模式翻到别的章节时网址不变，因此只用来识别书，不用来判断章节。
   * @param {string} pathname @returns {string} 无法识别时返回空串
   */
  function bookIdFromPath(pathname) {
    const code = /\/reader\/([0-9a-g]+)/i.exec(pathname)?.[1] ?? '';
    const type = code[3];
    if (code.length < 10 || code[4] !== '2' || (type !== '3' && type !== '4')) return '';
    /** @type {string[]} */
    const parts = [];
    let at = 7;
    do {
      const size = parseInt(code.slice(at, at + 2), 16);
      const part = code.slice(at + 2, at + 2 + size);
      if (!size || part.length !== size || /g/i.test(part)) return '';
      parts.push(part);
      at += 2 + size;
    } while (code[at]?.toLowerCase() === 'g' && at++);

    if (type === '3') {
      const digits = parts.map((part) => String(parseInt(part, 16)));
      return digits.map((d, i) => (i < digits.length - 1 ? d.padStart(9, '0') : d)).join('');
    }
    const text = parts.join('').replace(/../g, (pair) => String.fromCharCode(parseInt(pair, 16)));
    return /^[\w-]+$/.test(text) ? text : '';
  }

  /** 往上最多找几层父组件 */
  const MAX_DEPTH = 6;

  /**
   * 可能带有书籍信息的地方，由近及远：阅读器组件自身、各层父组件、Vuex 的 reader 模块。
   * 双栏模式里负责绘制的组件上未必有这些信息。
   * @param {ReaderVm | null | undefined} vm @returns {any[]}
   */
  function sourcesOf(vm) {
    /** @type {any[]} */
    const sources = [];
    for (let node = vm; node && sources.length <= MAX_DEPTH; node = node.$parent) sources.push(node);
    const store = vm?.$store?.state?.reader;
    if (store) sources.push(store);
    return sources;
  }

  /** @param {any} source @returns {string} */
  const idIn = (source) => String(source?.bookId || source?.bookInfo?.bookId || '');

  /** 组件自身没有时先看网址：它一定对应当前这本书，而外层组件可能还留着上一本的 @param {ReaderVm | null | undefined} vm */
  function bookIdOf(vm) {
    const own = idIn(vm) || bookIdFromPath(location.pathname);
    return own || sourcesOf(vm).map(idIn).find(Boolean) || '';
  }

  /** 与当前这本书有关的信息来源，排除还留着别的书的 @param {ReaderVm | null | undefined} vm */
  function sourcesOfBook(vm) {
    const id = bookIdOf(vm);
    return sourcesOf(vm).filter((source) => !idIn(source) || idIn(source) === id);
  }

  /** 自己导入的书 @param {ReaderVm | null | undefined} vm */
  const isImportedBook = (vm) =>
    /^CB_/i.test(bookIdOf(vm)) || sourcesOfBook(vm).some((s) => s.isPrivateUploadBook || s.bookInfo?.isPrivateUploadBook);

  /** PDF 的正文是图片，没有文字可以匹配 @param {ReaderVm | null | undefined} vm */
  const isPdfBook = (vm) => sourcesOfBook(vm).some((s) => s.isPDFBookType || s.bookInfo?.format === 'pdf');

  /** 双栏模式里左页所在的章节；取不到时为 null @param {ReaderVm | null | undefined} vm @returns {string | number | null} */
  function chapterUidOf(vm) {
    for (const source of sourcesOfBook(vm)) {
      // 导入的书章节号可能从 0 开始；currentChapterUid 为 0 则表示还没有章节
      const uid = source.currentChapter?.chapterUid ?? (source.currentChapterUid || null);
      if (uid !== null && uid !== '') return uid;
    }
    return null;
  }

  /**
   * 当前这本书的书名、作者与章节标题。组件上没有时，依次从顶栏和标签页标题里取，标题格式为「书名 - 章节 - 作者 - 微信读书」。
   * @param {ReaderVm | null | undefined} vm
   */
  function readBookMeta(vm) {
    const id = bookIdOf(vm);
    const info = sourcesOf(vm).map((s) => s.bookInfo).find((i) => i?.title && (!i.bookId || String(i.bookId) === id));
    const parts = document.title.split(' - ').map((part) => part.trim());
    const isBookTitle = parts.length >= 3 && parts.at(-1) === '微信读书';
    const title = info?.title || document.querySelector(SEL.bookTitle)?.textContent?.trim() || (isBookTitle ? parts[0] : '');
    const author = info?.author || (isBookTitle && parts.length >= 4 ? parts.at(-2) : '');
    const chapter = sourcesOfBook(vm).map((s) => s.currentChapter?.title).find(Boolean) || (isBookTitle && parts.length >= 4 ? parts.slice(1, -2).join(' - ') : '');
    return { title: String(title ?? ''), author: String(author ?? ''), chapterTitle: String(chapter ?? '') };
  }

  /** 站点的 Vue 实例没有类型信息，只在这里说明脚本会用到哪些成员 */
  /**
   * @typedef {any} ReaderVm
   * 滚动阅读器：bookId、currentChapter、chapterContentState、renderContentsVersion、
   *   drawSomeTexts、clearDrawTexts、findObjsInOffsetRange、getRectsByContentObjs、
   *   resizeToReCollect、computeProgressData、scrollTo、highLightObjs、clearHighLight 等
   * 双栏阅读器：draw、handleClickRange
   */

  /** @param {ReaderVm} vm */
  function isScrollReader(vm) {
    return Boolean(
      vm &&
        !vm._isDestroyed &&
        vm.$options?.name === READER_COMPONENT &&
        typeof vm.drawSomeTexts === 'function' &&
        typeof vm.findObjsInOffsetRange === 'function'
    );
  }

  /** @param {ReaderVm} vm */
  function isHorizontalReader(vm) {
    return Boolean(
      vm && !vm._isDestroyed && typeof vm.draw === 'function' && typeof vm.handleClickRange === 'function'
    );
  }

  /**
   * 登记页面上的阅读器实例。
   * @param {{ onAdd(vm: ReaderVm): void, onRemove(vm: ReaderVm): void, onVue(ctor: any): void }} handlers
   */
  function createReaderRegistry({ onAdd, onRemove, onVue }) {
    /** @type {Set<ReaderVm>} */
    const vms = new Set();
    const hooked = new WeakSet();

    /** @param {ReaderVm} vm */
    function add(vm) {
      if (vm?.$options?._base) onVue(vm.$options._base);
      if (vms.has(vm) || !(isScrollReader(vm) || isHorizontalReader(vm))) return;
      vms.add(vm);
      onAdd(vm);
    }

    /** @param {ReaderVm} vm */
    function remove(vm) {
      if (vms.delete(vm)) onRemove(vm);
    }

    /** @param {any} VueCtor */
    function hookVue(VueCtor) {
      if (hooked.has(VueCtor)) return;
      hooked.add(VueCtor);
      VueCtor.mixin({
        mounted() {
          // 目录项、图标等上千个普通组件都会走到这里，首行就排除
          const vm = /** @type {any} */ (this);
          if (vm.$options.name !== READER_COMPONENT && typeof vm.handleClickRange !== 'function') return;
          try {
            add(vm);
          } catch (error) {
            report('reader.mounted', error);
          }
        },
        beforeDestroy() {
          try {
            remove(this);
          } catch (error) {
            report('reader.destroy', error);
          }
        },
      });
    }

    /** 从 DOM 反查实例，用于脚本晚于站点启动的情况 */
    function scan() {
      for (const root of document.querySelectorAll(SEL.vmRoots)) {
        let el = /** @type {any} */ (root);
        for (let depth = 0; el && el !== document.documentElement && depth < 8; depth++, el = el.parentElement) {
          if (!el.__vue__) continue;
          add(el.__vue__);
          add(el.__vue__.$parent);
        }
      }
    }

    function repaint() {
      scan();
      for (const vm of vms) {
        try {
          if (typeof vm.clearDrawTexts === 'function' && typeof vm.drawSomeTexts === 'function') {
            vm.clearDrawTexts();
            vm.drawSomeTexts();
          } else {
            vm.draw?.();
          }
        } catch (error) {
          report('reader.repaint', error);
        }
      }
    }

    return {
      hookVue,
      scan,
      /** 请站点重绘正文。站点未必照办，是否真的画了由 ink.js 核对 */
      repaint,
      /** 清掉没有触发销毁钩子的实例；一个都不剩时重新扫描 */
      refresh() {
        for (const vm of [...vms]) if (vm._isDestroyed) remove(vm);
        if (!vms.size) scan();
      },
      clear() {
        for (const vm of [...vms]) remove(vm);
      },
      scrollReaders: () => [...vms].filter(isScrollReader),
      /** @returns {ReaderVm | undefined} */
      horizontalReader: () => [...vms].findLast(isHorizontalReader),
      get size() { return vms.size; },
    };
  }

  const SETTLE_MS$1 = 80;
  const RETRY_MS = 150;
  const MAX_RETRY = 60;
  const RESTORE_TIMEOUT_MS = 4000;

  /** @param {ReaderVm} vm @returns {number | null} */
  function readOffset(vm) {
    try {
      const offset = vm.computeProgressData?.({ computeSummary: false, computeProgress: false })?.offset;
      return typeof offset === 'number' && offset > 0 ? offset : null;
    } catch {
      return null;
    }
  }

  /**
   * 检查滚动阅读器当前容器内宽与画布已排版宽度是否发生偏离（如百分比宽度下缩放窗口，或窗口窄于设定宽度被裁切）。
   * @param {ReaderVm} vm
   */
  function hasWidthDrifted(vm) {
    if (!isScrollReader(vm)) return false;
    const targetWidth = vm.$refs?.renderTargetContainerSibling?.offsetWidth ?? 0;
    const canvas = /** @type {HTMLCanvasElement | null} */ (vm.$el?.querySelector?.('canvas') ?? null);
    const canvasWidth = canvas ? canvas.offsetWidth : 0;
    return targetWidth > 0 && canvasWidth > 0 && Math.abs(targetWidth - canvasWidth) > 1;
  }

  /**
   * 宽度变化后让滚动阅读器重新排版，并回到原来的阅读位置。
   * @param {() => ReaderVm[]} getReaders
   */
  function createRelayout(getReaders) {
    /** @type {Set<ReaderVm>} */
    const pending = new Set();
    /** 仅因窗口缩放而待检查的实例：若站点自己的断点监听已经完成了重排则跳过 @type {WeakSet<ReaderVm>} */
    const onlyIfDrifted = new WeakSet();
    /** @type {WeakMap<ReaderVm, { offset: number, stop(): void }>} */
    const restores = new WeakMap();
    /** @type {ReturnType<typeof setTimeout> | undefined} */
    let timer;

    /** @param {ReaderVm} vm @param {number} offset */
    function restoreWhenDone(vm, offset) {
      const restore = {
        offset,
        stop() {
          clearTimeout(expire);
          unwatch();
          if (restores.get(vm) === restore) restores.delete(vm);
        },
      };
      restores.set(vm, restore);
      const unwatch = vm.$watch('chapterContentState', (/** @type {string} */ state) => {
        if (state !== 'DONE') return;
        restore.stop();
        vm.$nextTick(() => {
          try {
            vm.scrollTo({ chapterOffset: offset, ignoreWhenScrollToTop: true });
          } catch (error) {
            report('relayout.restore', error);
          }
        });
      });
      const expire = setTimeout(restore.stop, RESTORE_TIMEOUT_MS);
    }

    /** @param {ReaderVm} vm */
    function relayout(vm) {
      if (typeof vm.resizeToReCollect !== 'function') return;
      // 上一次的位置还没恢复完就再次重排时，沿用最初的位置，避免逐次漂移
      const previous = restores.get(vm);
      const offset = previous ? previous.offset : readOffset(vm);
      previous?.stop();

      requestAnimationFrame(() => {
        const width = vm._isDestroyed ? 0 : vm.$refs?.renderTargetContainerSibling?.offsetWidth;
        if (!width) return;
        try {
          vm.resizeToReCollect(width);
          if (offset !== null && typeof vm.scrollTo === 'function') restoreWhenDone(vm, offset);
        } catch (error) {
          report('relayout', error);
        }
      });
    }

    /**
     * 上一次排版还没完成时不能丢弃本次请求，否则画布会停留在旧宽度；等它完成后再补一次。
     * @param {number} attempt
     */
    function flush(attempt) {
      for (const vm of [...pending]) {
        if (isScrollReader(vm) && vm.chapterContentState !== 'DONE') continue;
        pending.delete(vm);
        const checkDrift = onlyIfDrifted.has(vm);
        onlyIfDrifted.delete(vm);
        if (isScrollReader(vm) && (!checkDrift || hasWidthDrifted(vm))) relayout(vm);
      }
      if (pending.size && attempt < MAX_RETRY) timer = setTimeout(flush, RETRY_MS, attempt + 1);
      else pending.clear();
    }

    return {
      request() {
        clearTimeout(timer);
        timer = setTimeout(() => {
          for (const vm of getReaders()) {
            onlyIfDrifted.delete(vm);
            pending.add(vm);
          }
          flush(0);
        }, SETTLE_MS$1);
      },
      /** 窗口尺寸稳定后调用：仅当站点自身没有跟上新容器宽度时补做重排 */
      syncResize() {
        let added = false;
        for (const vm of getReaders()) {
          if (vm.chapterContentState !== 'DONE' || hasWidthDrifted(vm)) {
            if (!pending.has(vm)) onlyIfDrifted.add(vm);
            pending.add(vm);
            added = true;
          }
        }
        if (added) {
          clearTimeout(timer);
          flush(0);
        }
      },
      cancel() {
        clearTimeout(timer);
        pending.clear();
      },
    };
  }

  /**
   * 阅读页路径形如 /web/reader/<书籍>k<章节>，换章只改变 k 之后的部分。
   * 书籍与章节段由十六进制字符组成，较长的编号还会用字母 g 分段（如 c3c323c0813ab7d85g013e27），两段之间用 k 隔开；
   * 限定字符范围可防止含字母 k 的非标准公众号或私传标识被误截断成同一本书。
   * 返回去掉章节后的路径作为书籍标识；不在阅读页时返回空串。
   * @param {string} pathname
   */
  function readerBookKey(pathname) {
    if (!ROUTE.reader.test(pathname)) return '';
    return pathname.replace(/\/+$/, '').replace(/(\/[0-9a-g]+)k[0-9a-g]+$/i, '$1');
  }

  const patchedHistory = new WeakSet();
  /** @type {Set<() => void>} */
  const routeListeners = new Set();

  function ensureHistoryPatched() {
    if (patchedHistory.has(history)) return;
    patchedHistory.add(history);

    const notify = () => {
      for (const fn of routeListeners) fn();
    };

    for (const method of /** @type {const} */ (['pushState', 'replaceState'])) {
      const native = history[method];
      if (typeof native !== 'function') continue;
      const wrapped = /** @this {History} */ function () {
        const result = native.apply(this, /** @type {any} */ (arguments));
        notify();
        return result;
      };
      history[method] = disguise(wrapped, native, method);
    }
  }

  /**
   * 监听站内路由。换书或离开阅读页时触发 onChange，换章只触发 onSameBook。
   * @param {{ onChange(bookKey: string): void, onSameBook(): void }} handlers
   */
  function watchRoute({ onChange, onSameBook }) {
    let key = readerBookKey(location.pathname);

    const check = () => {
      try {
        const next = readerBookKey(location.pathname);
        if (next === key) {
          if (key) onSameBook();
          return;
        }
        key = next;
        onChange(key);
      } catch (error) {
        report('route', error);
      }
    };

    ensureHistoryPatched();
    routeListeners.add(check);
    window.addEventListener('popstate', check);
    window.addEventListener('hashchange', check);

    return { get bookKey() { return key; } };
  }

  /**
   * 从站点的 Webpack 运行时里取得三样东西：
   *   1. Vue 构造器，用来感知阅读器组件的创建与销毁；
   *   2. 书友想法的 Vuex 模块（滚动模式下站点没有注册它）；
   *   3. 热门想法面板组件。
   *
   * 首屏阶段只做指针比较。需要读取模块源码的查找是一个生成器：
   * 空闲时按时间片推进，点击想法时一次跑完，两条路径共用同一份进度。
   */

  /** 结构化兜底只会用到短小的包装模块，长源码不必驻留内存 */
  const MAX_KEPT_SOURCE = 1200;
  const WRAPPER_SOURCE = 900;
  /** 空闲时间充裕时单次最多占用 6ms（低于 120Hz 单帧预算）；主线程繁忙超时触发时每次最多推进 2 个模块即让出主线程 */
  const MAX_IDLE_SLICE_MS = 6;
  const BUSY_MAX_STEPS = 2;
  const SLICE_TIMEOUT_MS = 900;

  /** 使用 WeakMap / WeakSet 记录包装关系，不在站点函数或全局数组上留下自定义属性 */
  const originalFactories = new WeakMap();
  const hookedQueues = new WeakSet();

  /** @param {any} fn */
  function isVueConstructor(fn) {
    return Boolean(
      typeof fn === 'function' &&
        typeof fn.mixin === 'function' &&
        typeof fn.extend === 'function' &&
        fn.config &&
        fn.util
    );
  }

  /** @param {any} exported */
  function pickPanel(exported) {
    return (
      [exported, exported?.default].find(
        (o) =>
          o && typeof o === 'object' && o.name === FINGERPRINT.panelComponent && typeof o.render === 'function'
      ) ?? null
    );
  }

  /** @param {any} exported */
  function pickReviewModule(exported) {
    for (const factory of [exported?.default, exported]) {
      // 目标 Vuex 模块工厂为无参函数；跳过带必选参数的构造器，避免无参调用产生意外副作用
      if (typeof factory !== 'function' || factory.length > 0) continue;
      try {
        const probe = factory();
        if (
          probe?.state?.bookUnderline &&
          typeof probe.actions?.[STORE$1.syncUnderlines] === 'function' &&
          typeof probe.actions?.[STORE$1.syncReviews] === 'function'
        ) {
          return factory;
        }
      } catch {
        /* 不是目标模块 */
      }
    }
    return null;
  }

  /** @param {(VueCtor: any) => void} onVue */
  function createWebpackBridge(onVue) {
    /** @type {any} __webpack_require__ */
    let require = null;
    let vueFound = false;
    /** @type {(() => any) | null} */
    let reviewModule = null;
    /** @type {any} */
    let panel = null;

    /** 作用域哈希会同时出现在面板组件与它的样式模块里，全部记下逐个尝试 */
    const panelCandidates = new Set();
    const seen = new Set();
    /** @type {Map<string, string>} */
    const shortSources = new Map();
    /** @type {string | null} */
    let rawPanelId = null;
    let panelSearchDone = false;

    /** @param {any} exported */
    function offerVue(exported) {
      if (vueFound || !exported) return;
      const ctor = [exported, typeof exported === 'object' ? exported.default : null].find(isVueConstructor);
      if (!ctor) return;
      vueFound = true;
      onVue(ctor);
    }

    /** @param {any} candidate */
    function capture(candidate) {
      if (require || typeof candidate !== 'function' || (!candidate.c && !candidate.m)) return;
      require = candidate;
      findLoadedVue();
    }

    function findLoadedVue() {
      for (const module of Object.values(require?.c ?? {})) {
        if (vueFound) return;
        if (module && /** @type {any} */ (module).l !== false) offerVue(/** @type {any} */ (module).exports);
      }
    }

    /**
     * 安全加载模块：Webpack 4 在模块执行抛错时不会自动清除 require.c[id] 中的半成品空对象，
     * 这里负责回滚，确保不会破坏站点后续对该模块的正常加载。
     * @param {string} id @param {(exported: any) => any} pick
     */
    function load(id, pick) {
      const cache = require?.c;
      const hadCache = Boolean(cache && Object.hasOwn(cache, id));
      try {
        return pick(require(id));
      } catch (error) {
        if (!hadCache && cache?.[id]?.l === false) {
          try {
            delete cache[id];
          } catch {
            /* 只读缓存忽略 */
          }
        }
        report('webpack.load', error);
        return null;
      }
    }

    function releaseSourceCaches() {
      shortSources.clear();
      panelCandidates.clear();
    }

    // ---- 首屏：包装异步 chunk，捕获运行时与 Vue ----

    /** @param {any} chunk */
    function wrapChunk(chunk) {
      const modules = chunk?.[1];
      if ((require && vueFound) || !modules || typeof modules !== 'object') return;
      for (const key of Object.keys(modules)) {
        const factory = modules[key];
        if (typeof factory !== 'function' || originalFactories.has(factory)) continue;
        const wrapped = /** @this {any} */ function (/** @type {any} */ module, /** @type {any} */ _, /** @type {any} */ req) {
          try {
            capture(req);
          } catch (error) {
            report('webpack.capture', error);
          }
          const result = factory.apply(this, arguments);
          try {
            offerVue(module?.exports);
          } catch (error) {
            report('webpack.vue', error);
          }
          return result;
        };
        originalFactories.set(wrapped, factory);
        modules[key] = wrapped;
      }
    }

    /** @param {any} queue */
    function hookQueue(queue) {
      if (!Array.isArray(queue) || hookedQueues.has(queue)) return;
      hookedQueues.add(queue);
      queue.forEach(wrapChunk);
      // 运行时稍后会用自己的回调替换 push，因此用访问器接住替换后的函数，并缓存包装实例保持引用稳定
      let push = queue.push;
      /** @type {Function | null} */
      let cachedTarget = null;
      /** @type {Function | null} */
      let cachedWrapper = null;
      Object.defineProperty(queue, 'push', {
        configurable: true,
        enumerable: false,
        get() {
          const target = push;
          if (target !== cachedTarget || !cachedWrapper) {
            cachedTarget = target;
            cachedWrapper = disguise(
              /** @this {any} */ function () {
                const chunks = Array.from(arguments);
                chunks.forEach(wrapChunk);
                return target.apply(this, chunks);
              },
              target,
              'push'
            );
          }
          return cachedWrapper;
        },
        set(next) {
          if (typeof next === 'function') push = next;
        },
      });
    }

    function webpack5Queues() {
      return Object.keys(window)
        .filter((key) => key.startsWith('webpackChunk'))
        .map((key) => /** @type {any} */ (window)[key])
        .filter(Array.isArray);
    }

    function install() {
      const w = /** @type {any} */ (window);
      w.webpackJsonp = w.webpackJsonp || [];
      hookQueue(w.webpackJsonp);
      webpack5Queues().forEach(hookQueue);
    }

    /** 脚本注入晚于站点启动时，主动推入一个探测 chunk 取得运行时，用完立即自清模块表痕迹 */
    function probe() {
      if (!require) {
        const id = `_${Math.random().toString(36).slice(2, 10)}`;
        const w = /** @type {any} */ (window);
        const cleanup = (/** @type {any} */ req) => {
          capture(req);
          try {
            delete req?.m?.[id];
            delete req?.c?.[id];
          } catch {
            /* 只读表忽略 */
          }
        };
        try {
          w.webpackJsonp?.push([[id], { [id]: (/** @type {any} */ _m, /** @type {any} */ _e, /** @type {any} */ req) => cleanup(req) }, [[id]]]);
          for (const queue of webpack5Queues()) {
            if (require) break;
            hookQueue(queue);
            queue.push([[id], {}, cleanup]);
          }
        } catch (error) {
          report('webpack.probe', error);
        }
      }
      if (require && !vueFound) findLoadedVue();
    }

    // ---- 空闲或点击时：按源码特征查找模块 ----

    const needs = {
      review: () => !reviewModule,
      panel: () => !panel && !panelSearchDone,
    };

    /** @param {() => boolean} pending */
    function* search(pending) {
      if (pending === needs.panel) {
        for (const id of panelCandidates) panel ??= load(id, pickPanel);
        for (const module of Object.values(require.c ?? {})) {
          if (panel) break;
          panel = pickPanel(/** @type {any} */ (module)?.exports);
        }
        if (panel) {
          panelSearchDone = true;
          releaseSourceCaches();
          return;
        }
      }

      const allIds = Object.keys(require.m);
      for (const id of allIds) {
        if (!pending()) return;
        if (seen.has(id)) continue;
        seen.add(id);
        const factory = require.m[id];
        const realFactory = typeof factory === 'function' ? (originalFactories.get(factory) ?? factory) : null;
        const source = realFactory ? Function.prototype.toString.call(realFactory) : '';
        if (!panelSearchDone && source.length < MAX_KEPT_SOURCE) shortSources.set(id, source);

        if (
          !reviewModule &&
          source.includes(STORE$1.syncUnderlines) &&
          FINGERPRINT.reviewModule.every((s) => source.includes(s))
        ) {
          reviewModule = load(id, pickReviewModule);
        }
        if (source.includes(FINGERPRINT.panelScope)) {
          panelCandidates.add(id);
          if (pending === needs.panel) panel ??= load(id, pickPanel);
        }
        if (rawPanelId === null && source.includes(`'${FINGERPRINT.panelComponent}'`)) rawPanelId = id;
        yield;
      }

      // 全部模块已扫描完毕且不存在原始面板组件名时，无需保留短源码表
      if (seen.size >= allIds.length && (panel || rawPanelId === null)) {
        releaseSourceCaches();
      }

      // 作用域哈希随站点构建变化。此时沿「组件脚本 → 转发模块 → 组件入口」的引用链反查
      if (pending === needs.panel) {
        if (!panel && rawPanelId !== null) {
          for (const wrapperId of referrers(rawPanelId, WRAPPER_SOURCE)) {
            for (const entryId of referrers(wrapperId, MAX_KEPT_SOURCE)) {
              const entrySource = shortSources.get(entryId);
              // 仅对标准短小的组件导出包装模块求值，跳过无导出的纯副作用入口
              if (!entrySource?.includes('Object(') || !entrySource.includes('exports')) continue;
              panel = load(entryId, pickPanel);
              if (panel) break;
            }
            if (panel) break;
            yield;
          }
        }
        // 无论是否找到原生面板，二跳反查结束后立即释放全部源码缓存，避免长驻内存
        panelSearchDone = true;
        releaseSourceCaches();
      }
    }

    /** @param {string} id @param {number} limit */
    function referrers(id, limit) {
      const refs = [`(0x${Number(id).toString(16)})`, `(${id})`];
      return [...shortSources].filter(([, s]) => s.length < limit && refs.some((r) => s.includes(r))).map(([key]) => key);
    }

    /** 立即查找，用于读者正在等待结果的场合 @param {keyof typeof needs} what */
    function resolveNow(what) {
      probe();
      if (!require?.m || !needs[what]()) return;
      for (const _ of search(needs[what])) if (!needs[what]()) break;
      if (panel || panelSearchDone) releaseSourceCaches();
    }

    /** 进行中的分片查找 @type {Map<string, Promise<void>>} */
    const running = new Map();

    /**
     * 分片查找：浏览器空闲时在不超过单帧预算的前提下推进；
     * 主线程繁忙因超时触发（timeRemaining <= 1）时每次最多推进 2 个模块即让出主线程，避免抢占滚动帧。
     * @param {keyof typeof needs} what @returns {Promise<void>}
     */
    function resolveIdly(what) {
      probe();
      if (!require?.m || !needs[what]()) return Promise.resolve();
      const existing = running.get(what);
      if (existing) return existing;

      const steps = search(needs[what]);
      /** @type {Promise<void>} */
      const task = new Promise((resolve) => {
        const slice = (/** @type {{ timeRemaining(): number }} */ deadline) => {
          const remaining = deadline.timeRemaining();
          const isIdle = remaining > 1;
          const end = isIdle ? performance.now() + Math.min(remaining - 1, MAX_IDLE_SLICE_MS) : Infinity;
          let count = 0;
          while (isIdle ? performance.now() < end : count < BUSY_MAX_STEPS) {
            count++;
            if (steps.next().done || !needs[what]()) {
              if (panel || panelSearchDone) releaseSourceCaches();
              running.delete(what);
              resolve();
              return;
            }
          }
          whenIdle(slice, SLICE_TIMEOUT_MS);
        };
        whenIdle(slice, SLICE_TIMEOUT_MS);
      });
      running.set(what, task);
      return task;
    }

    return {
      install,
      probe,
      resolveNow,
      resolveIdly,
      /** 由阅读器实例反查到的构造器。页面上可能不止一份 Vue，因此每次都转交，由接收方去重 @param {any} VueCtor */
      acceptVue(VueCtor) {
        if (!isVueConstructor(VueCtor)) return;
        vueFound = true;
        onVue(VueCtor);
      },
      get ready() { return Boolean(require && vueFound); },
      get runtimeFound() { return Boolean(require); },
      get vueFound() { return vueFound; },
      get reviewModule() { return reviewModule; },
      get panel() { return panel; },
      /** 仅供诊断与测试确认源码缓存是否已释放 */
      get cachedSources() { return shortSources.size; },
    };
  }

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

  const WIDTH_PRESETS = [
    { id: '800px', label: '800', desc: '紧凑' },
    { id: '1000px', label: '1000', desc: '官方默认' },
    { id: '1120px', label: '1120', desc: '适中' },
    { id: '1280px', label: '1280', desc: '宽屏推荐' },
    { id: '1440px', label: '1440', desc: '大屏舒展' },
    { id: '85%', label: '85%', desc: '随窗口变化' },
  ];

  /** @type {Record<WidthUnit, { min: number, max: number, fallback: number }>} */
  const WIDTH_LIMITS = {
    px: { min: 560, max: 2400, fallback: 1240 },
    '%': { min: 40, max: 96, fallback: 85 },
  };

  const OPACITY_LIMITS = { min: 0.2, max: 0.95 };

  /** @type {Readonly<Settings>} */
  const DEFAULTS = Object.freeze({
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
  function normalizeHex(value, fallback) {
    if (typeof value !== 'string') return fallback;
    const s = value.trim().replace(/^#?/, '#');
    if (/^#[0-9a-f]{6}$/i.test(s)) return s.toUpperCase();
    if (/^#[0-9a-f]{3}$/i.test(s)) return `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}`.toUpperCase();
    return fallback;
  }

  /**
   * @param {unknown} raw @param {WidthUnit} unit @param {number} [fallback]
   */
  function clampWidth(raw, unit, fallback = WIDTH_LIMITS[unit].fallback) {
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
  function sanitize(raw) {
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
  function widthCss(s) {
    return s.widthMode === CUSTOM_ID ? `${s.customWidthVal}${s.customWidthUnit}` : s.widthMode;
  }

  /**
   * @typedef {{ transition?: boolean, lazy?: boolean }} ChangeMeta
   *   transition 表示这次变化适合用渐变呈现；lazy 表示连续拖动中的高频预览，订阅者可按帧合并界面更新
   * @typedef {(changed: Set<string>, settings: Settings, meta: ChangeMeta) => void} Listener
   */

  /** 沿用 1.x 的键名，升级后设置不丢失 */
  const STORAGE_KEY = 'wr_style_thoughts_settings_v1';
  const SAVE_DELAY = 280;

  /** @param {Settings} a @param {Settings} b */
  function diffKeys(a, b) {
    const changed = new Set();
    for (const key of /** @type {(keyof Settings)[]} */ (Object.keys(b))) {
      const va = a[key];
      const vb = b[key];
      if (va === vb) continue;
      if (typeof va !== 'object' || JSON.stringify(va) !== JSON.stringify(vb)) changed.add(key);
    }
    return changed;
  }

  /**
   * 设置的唯一数据源。界面、其他标签页、导入与重置都只通过它改动设置，
   * 订阅者根据变化的字段决定要做什么，因此不会出现「改了设置却忘记刷新」的情况。
   * @param {Storage | null} storage
   */
  function createSettingsStore(storage) {
    /** @type {Set<Listener>} */
    const listeners = new Set();
    let current = load();
    let saveTimer = 0;

    function load() {
      try {
        return sanitize(JSON.parse(storage?.getItem(STORAGE_KEY) || '{}'));
      } catch (error) {
        report('settings.load', error);
        return sanitize({});
      }
    }

    function save() {
      clearTimeout(saveTimer);
      saveTimer = 0;
      try {
        storage?.setItem(STORAGE_KEY, JSON.stringify(current));
      } catch (error) {
        report('settings.save', error);
      }
    }

    /** 立即写入尚未保存的改动 */
    function flush() {
      if (saveTimer) save();
    }

    /** @param {Settings} next @param {ChangeMeta} meta */
    function commit(next, meta) {
      const changed = diffKeys(current, next);
      if (!changed.size) return false;
      current = next;
      for (const listener of listeners) {
        try {
          listener(changed, current, meta);
        } catch (error) {
          report('settings.listener', error);
        }
      }
      return true;
    }

    return {
      get: () => current,

      /**
       * @param {Partial<Settings>} patch
       * @param {ChangeMeta} [options] lazy 用于拖动等连续变化，合并写入与界面重算
       */
      patch(patch, { lazy = false, ...meta } = {}) {
        const changed = commit(sanitize({ ...current, ...patch }), { ...meta, lazy });
        if (!lazy) {
          if (changed || saveTimer) save();
        } else if (changed) {
          clearTimeout(saveTimer);
          saveTimer = window.setTimeout(save, SAVE_DELAY);
        }
      },

      /** 整套替换，用于导入与恢复默认。缺少的字段取默认值，而不是沿用当前设置 @param {unknown} data */
      replace(data) {
        commit(sanitize(data), { transition: true });
        save();
      },

      /** 其他标签页写入后同步过来，不再回写 @param {string | null} json */
      acceptExternal(json) {
        if (!json) return;
        try {
          commit(sanitize(JSON.parse(json)), {});
        } catch (error) {
          report('settings.external', error);
        }
      },

      /** @param {Listener} listener */
      subscribe(listener) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },

      flush,
    };
  }

  const siteCss = `
html[data-wrp-theme='light'] { color-scheme: light; }
html[data-wrp-theme='dark'] { color-scheme: dark; }
html[data-wrp-theme],
:is(html[data-wrp-theme], #wrp) body,
:is(html[data-wrp-theme], #wrp) .readerContent,
:is(html[data-wrp-theme], #wrp) .wr_horizontalReader .wr_horizontalReader_app_content,
:is(html[data-wrp-theme], #wrp) .wr_horizontalReader .readerChapterContent_container {
  background-color: var(--wrp-outer-bg) !important;
}
:is(html[data-wrp-theme], #wrp) .readerContent .app_content,
:is(html[data-wrp-theme], #wrp) .wr_horizontalReader .readerChapterContent,
:is(html[data-wrp-theme], #wrp) .wrp-neutral-block {
  background-color: var(--wrp-bg) !important;
}
:is(html[data-wrp-theme], #wrp) body,
:is(html[data-wrp-theme], #wrp) .app_content,
:is(html[data-wrp-theme], #wrp) .wr_horizontalReader_app_content,
:is(html[data-wrp-theme], #wrp) .readerChapterContent,
:is(html[data-wrp-theme], #wrp) .readerContentHeader,
:is(html[data-wrp-theme], #wrp) .readerHeader,
:is(html[data-wrp-theme], #wrp) .chapterContentError {
  color: var(--wrp-text) !important;
}
:is(html[data-wrp-theme], #wrp) .renderTargetContainer .renderTargetContent pre {
  background-color: var(--wrp-card-bg) !important;
  color: var(--wrp-text) !important;
  border: 1px solid var(--wrp-border) !important;
}
:is(html[data-wrp-theme], #wrp) .readerChapterContent .renderTargetContainer_needPay::after,
:is(html[data-wrp-theme], #wrp) .wr_horizontalReader .readerFooter_needPay::before {
  background: linear-gradient(180deg, transparent, var(--wrp-bg) 42%, var(--wrp-bg)) !important;
}
:is(html[data-wrp-theme], #wrp) .readerTopBar {
  background-color: var(--wrp-topbar-bg) !important;
  border-bottom-color: var(--wrp-border) !important;
}
html[data-wrp-mode='horizontal']:is(html[data-wrp-theme], #wrp) .readerTopBar {
  border-bottom-color: transparent !important;
  background-color: var(--wrp-outer-bg) !important;
}
:is(html[data-wrp-theme], #wrp) .readerTopBar_title_chapter { color: var(--wrp-text) !important; }
:is(html[data-wrp-theme], #wrp) :is(.readerTopBar_title_link, .readerTopBar_switcher, .readerTopBar_link),
:is(html[data-wrp-theme], #wrp) .readerTopBar_addToShelf_wrapper,
:is(html[data-wrp-theme], #wrp) .readerTopBar_addToShelf_wrapper :is(svg, path, span) {
  color: var(--wrp-text-sec) !important;
  fill: var(--wrp-text-sec) !important;
}
:is(html[data-wrp-theme], #wrp) :is(.readerTopBar_title_link, .readerTopBar_switcher, .readerTopBar_link):hover,
:is(html[data-wrp-theme], #wrp) .readerTopBar_addToShelf_wrapper:hover,
:is(html[data-wrp-theme], #wrp) .readerTopBar_addToShelf_wrapper:hover :is(svg, path, span) {
  color: var(--wrp-text) !important;
  fill: var(--wrp-text) !important;
}
:is(html[data-wrp-theme], #wrp) .readerTopBar_link_sep { background-color: var(--wrp-border-strong) !important; }
:is(html[data-wrp-theme], #wrp) :is(.readerControls_item:not(.active), .readerControls_fontSize) {
  box-sizing: border-box !important;
  border: 1px solid var(--wrp-border) !important;
  background-color: var(--wrp-btn-bg) !important;
  box-shadow: var(--wrp-shadow) !important;
  color: var(--wrp-text) !important;
}
:is(html[data-wrp-theme], #wrp) :is(.readerControls_item:not(.active), .readerControls_fontSize):hover {
  border-color: var(--wrp-border-strong) !important;
  background-color: var(--wrp-btn-hover) !important;
}
:is(html[data-wrp-theme], #wrp) .readerControls_item:not(.active):active {
  background-color: var(--wrp-btn-active) !important;
}
html[data-wrp-invert-icons] .readerControls_item:not(.active) .icon,
html[data-wrp-invert-icons] .wrp-button svg,
html[data-wrp-invert-icons] .readerControls_fontSize :is(.icon, .iconLeft, .iconRight),
html[data-wrp-invert-icons] .readerChapterContent .reader_footer_note {
  filter: invert(0.86) hue-rotate(180deg) !important;
}
:is(html[data-wrp-theme], #wrp) :is(.readerFooter, .readerFooter_desc) { color: var(--wrp-text-sec) !important; }
:is(html[data-wrp-theme], #wrp) .readerFooter_last_page { background-color: var(--wrp-subtle-fill) !important; }
:is(html[data-wrp-theme], #wrp) .readerFooter_button:not(.blue) {
  border: 1px solid var(--wrp-border) !important;
  background-color: var(--wrp-btn-bg) !important;
  box-shadow: var(--wrp-shadow) !important;
  color: var(--wrp-accent) !important;
}
:is(html[data-wrp-theme], #wrp) .readerFooter_button:not(.blue):hover {
  background-color: var(--wrp-btn-hover) !important;
}
:is(html[data-wrp-theme], #wrp) :is(.readerFooter_ending_recommend, .readerMemberCardTipsNew, .readerLoginGuide) {
  border: 1px solid var(--wrp-border) !important;
  background-color: var(--wrp-card-bg) !important;
}
:is(html[data-wrp-theme], #wrp) .readerFooter_ending_title { color: var(--wrp-text) !important; }
:is(html[data-wrp-theme], #wrp) .readerFooter_ending_time { color: var(--wrp-text-muted) !important; }
:is(html[data-wrp-theme], #wrp) :is(
  .readerCatalog,
  .readerNotePanel,
  .font-panel-content,
  .font-panel-content_sticky,
  .reader_float_panel_container[data-v-1358ac80],
  .reviews_panel .reader_float_panel_container,
  .readerBottomSettingPanel,
  .readerBottomBar_content
) {
  background-color: var(--wrp-panel-bg) !important;
  box-shadow: var(--wrp-panel-shadow) !important;
  color: var(--wrp-text) !important;
}
:is(html[data-wrp-theme], #wrp) .font-panel-content-arrow { border-left-color: var(--wrp-panel-bg) !important; }
:is(html[data-wrp-theme], #wrp) :is(
  .font-panel-content-fonts-item:not(.selected),
  .font-panel-content-fonts-tab-selected,
  .reader_float_reviews_panel_item_top_container,
  .reader_float_reviews_panel_item_bottom_container
) {
  background-color: var(--wrp-card-bg) !important;
  color: var(--wrp-text) !important;
}
:is(html[data-wrp-theme], #wrp) :is(
  .readerCatalog_bookInfo_title,
  .readerCatalog_list_item:not(.readerCatalog_list_item_selected, .readerCatalog_list_item_disabled),
  .sectionListItem_title,
  .font-panel-content-title,
  .font-panel-content-fonts-tab-item.selected,
  .reader_float_panel_header_title,
  .reader_float_reviews_panel_item_content,
  .reader_float_panel_reviewDetail_operator_textarea
) {
  color: var(--wrp-text) !important;
}
:is(html[data-wrp-theme], #wrp) :is(
  .readerCatalog_bookInfo_author,
  .readerCatalog_searchBar_cancel,
  .font-panel-content-fonts-tab-item:not(.selected),
  .reader_float_reviews_panel_item_header_name,
  .reader_float_panel_reviewDetail .ck.ck-content
) {
  color: var(--wrp-text-sec) !important;
}
:is(html[data-wrp-theme], #wrp) :is(
  .readerCatalog_bookInfo_updateTime,
  .readerCatalog_list_item_meta,
  .reader_float_reviews_panel_item_bottom_item
) {
  color: var(--wrp-text-muted) !important;
}
:is(html[data-wrp-theme], #wrp) :is(.readerCatalog_list_item_inner, .readerCatalog_actions_inner)::after,
:is(html[data-wrp-theme], #wrp) .sectionListItem_divider {
  border-color: var(--wrp-border) !important;
}
:is(html[data-wrp-theme], #wrp) :is(
  .readerCatalog_searchBar_inner,
  .readerCatalog_searchBar_left,
  .reader_float_panel_reviewDetail_operator_textarea_container
) {
  background-color: var(--wrp-subtle-fill) !important;
}
html[data-wrp-theme]::-webkit-scrollbar,
html[data-wrp-theme] :is(body, pre, textarea, .readerCatalog_list, .readerNotePanel_bottom, .reader_float_panel_container, .reviews_panel [class*='list'], .readerReviewDetailPanel)::-webkit-scrollbar {
  width: 8px;
  height: 8px;
}
html[data-wrp-theme]::-webkit-scrollbar-track,
html[data-wrp-theme] :is(body, pre, textarea, .readerCatalog_list, .readerNotePanel_bottom, .reader_float_panel_container, .reviews_panel [class*='list'], .readerReviewDetailPanel)::-webkit-scrollbar-track {
  background: transparent;
}
html[data-wrp-theme]::-webkit-scrollbar-thumb,
html[data-wrp-theme] :is(body, pre, textarea, .readerCatalog_list, .readerNotePanel_bottom, .reader_float_panel_container, .reviews_panel [class*='list'], .readerReviewDetailPanel)::-webkit-scrollbar-thumb {
  border-radius: 99px;
  background: var(--wrp-scrollbar);
}
html[data-wrp-theme]::-webkit-scrollbar-thumb:hover,
html[data-wrp-theme] :is(body, pre, textarea, .readerCatalog_list, .readerNotePanel_bottom, .reader_float_panel_container, .reviews_panel [class*='list'], .readerReviewDetailPanel)::-webkit-scrollbar-thumb:hover {
  background: var(--wrp-scrollbar-hover);
}
@supports not selector(::-webkit-scrollbar) {
  html[data-wrp-theme] { scrollbar-color: var(--wrp-scrollbar) transparent; }
}
@media (min-width: 768px) {
  html[data-wrp-mode='scroll'] {
    --wrp-page-width: min(var(--wrp-scroll-width, 1000px), calc(100vw - 104px));
    
    overflow-y: scroll;
  }
  html[data-wrp-mode='scroll'] .readerContent .app_content,
  html[data-wrp-mode='scroll'] .readerTopBar,
  html[data-wrp-mode='scroll'] .navBar_inner,
  html[data-wrp-mode='scroll'] .readerContent .readerMemberCardTips,
  html[data-wrp-mode='scroll'] .readerContent .readerMemberCardTipsNew,
  html[data-wrp-mode='scroll'] .readerReviewDetailPanel {
    width: var(--wrp-page-width) !important;
    max-width: var(--wrp-page-width) !important;
  }
  
  html[data-wrp-mode='scroll'] .readerControls {
    right: max(14px, calc((100vw - var(--wrp-page-width)) / 2 - 68px)) !important;
    left: auto !important;
    margin-left: 0 !important;
  }
  html[data-wrp-mode='scroll'] :is(.readerCatalog, .readerNotePanel) {
    right: max(70px, calc((100vw - var(--wrp-page-width)) / 2)) !important;
    left: auto !important;
    margin-left: 0 !important;
  }
}
.wrp-thoughts {
  position: absolute;
  z-index: 3;
  inset: 0;
  contain: layout style;
  pointer-events: none;
}
.wrp-thoughts svg {
  position: absolute;
  width: 100%;
  height: 100%;
  overflow: visible;
}
.wrp-thoughts path {
  fill: none;
  stroke: var(--wrp-thought-line, rgba(120, 126, 136, 0.58));
  stroke-dasharray: 4 3;
  stroke-width: 1;
}
.wrp-hit {
  position: absolute;
  box-sizing: border-box;
  border-bottom: 1.5px solid var(--wrp-thought-line-hover, #1b88ee);
  background-color: var(--wrp-border, rgba(27, 136, 238, 0.08));
  cursor: pointer;
  pointer-events: auto;
}
.wrp-button {
  --wrp-icon: #858c96;
  --wrp-icon-strong: #212832;
  position: relative;
  cursor: pointer;
}
body:not(.wr_whiteTheme) .wrp-button { --wrp-icon: #8a8c90; --wrp-icon-strong: #e3e3e4; }
.wrp-button svg {
  width: 23px;
  height: 23px;
  fill: none;
  stroke: var(--wrp-icon);
  stroke-linecap: round;
  stroke-linejoin: round;
  stroke-width: 1.7;
}
.wrp-button path + path { stroke-width: 2.9; }
.wrp-button:is(:hover, [aria-expanded='true']) svg { stroke: var(--wrp-icon-strong); }
.wrp-tip {
  position: absolute;
  top: 50%;
  left: calc(100% + 6px);
  color: var(--wrp-icon);
  font-size: 12px;
  line-height: 1;
  pointer-events: none;
  transform: translateY(-50%);
  visibility: hidden;
  white-space: nowrap;
}
.wrp-button[data-tip='left'] .wrp-tip { right: calc(100% + 6px); left: auto; }
.wrp-button:is(:hover, :focus-visible) .wrp-tip { visibility: visible; }
.wrp-button:focus-visible {
  outline: 2px solid var(--wrp-text, #1b88ee) !important;
  outline-offset: 2px;
}
.wrp-badge {
  position: absolute;
  top: -2px;
  right: -2px;
  box-sizing: border-box;
  min-width: 16px;
  height: 16px;
  padding: 0 4px;
  border-radius: 99px;
  background: var(--wrp-accent, #1b88ee);
  color: var(--wrp-on-accent, #fff);
  font: 600 10px/16px system-ui, sans-serif;
  font-variant-numeric: tabular-nums;
  pointer-events: none;
}
.wrp-badge:empty { display: none; }
html[data-wrp-crossfade]::view-transition { pointer-events: none; }
html[data-wrp-crossfade]::view-transition-old(root),
html[data-wrp-crossfade]::view-transition-new(root) {
  animation-duration: 0.24s;
}
`;

  const SVG_NS$1 = 'http://www.w3.org/2000/svg';
  const DRAG_TOLERANCE = 6;
  const JITTER_TOLERANCE = 3;
  const SMOOTH_SCROLL_GUARD_MS = 420;
  const MAX_HIT_POOL = 12;
  /** 顶栏以下才算「看得到」 */
  const VISIBLE_TOP = 80;

  /**
   * 正文上的想法划线层。
   *
   * 整章划线画在一个 SVG 路径里，不随想法数量增加节点；层本身不接收指针事件。
   * 指针移动时用几何信息判断落在哪一处想法上，只为那一处临时放上可点击的热区。
   * 这样正文里的脚注、插图、链接和选词工具栏都不会被划线层挡住。
   */
  class ThoughtLayer {
    /**
     * @param {{
     *   getContainer(): HTMLElement | null,
     *   onOpen(group: Group, event: MouseEvent | null): void,
     *   isSelecting(): boolean,
     *   paged?: boolean,
     * }} options paged 双栏模式：整屏都看得见，不需要滚动；页面上可能另有盖住正文的层，点击改在外层判断
     */
    constructor({ getContainer, onOpen, isSelecting, paged = false }) {
      this.paged = paged;
      this.getContainer = getContainer;
      this.onOpen = onOpen;
      this.isSelecting = isSelecting;

      /** @type {Geometry} */
      this.geometry = EMPTY_GEOMETRY;
      /** @type {HTMLElement | null} */
      this.container = null;
      /** @type {Group | null} */
      this.active = null;
      /** 当前高亮由键盘选中。滚动会让静止的指针触发移动事件，此时不能改掉键盘的选择 */
      this.pinned = false;
      this.pointer = { x: 0, y: 0 };
      /** @type {EventTarget | null} */
      this.pointerTarget = null;
      this.pressed = { x: 0, y: 0 };
      this.#scrollingUntil = 0;

      this.root = document.createElement('div');
      this.root.className = 'wrp-thoughts';
      const svg = document.createElementNS(SVG_NS$1, 'svg');
      svg.setAttribute('aria-hidden', 'true');
      this.path = document.createElementNS(SVG_NS$1, 'path');
      svg.append(this.path);
      this.root.append(svg);

      this.track = perFrame(() => this.#updateFromPointer());
      this.root.addEventListener('click', (event) => this.#onClick(event));
    }

    /** 离屏复用的热区节点池，避免鼠标扫过正文时频繁创建与销毁 DOM 元素 @type {HTMLDivElement[]} */
    #pool = [];
    /** 当前挂载的热区节点 @type {HTMLDivElement[]} */
    #activeHits = [];
    /** 键盘平滑滚动保护截止时间戳 */
    #scrollingUntil = 0;
    /** 当前容器内是否存在脚注、链接、按钮或插图；不存在时整章可 0 次调用 elementsFromPoint */
    #hasNativeTargets = false;
    /** 容器结构变动监听：动态插入脚注或工具栏时刷新 #hasNativeTargets @type {MutationObserver | null} */
    #targetObserver = null;

    #refreshNativeTargets() {
      this.#hasNativeTargets = Boolean(this.container?.querySelector(`${SEL.nativeInteractive}, ${SEL.image}`));
    }

    /** @param {PointerEvent} event */
    #onPointer = (event) => {
      if (event.type === 'pointerdown') {
        this.pressed = { x: event.clientX, y: event.clientY };
        this.#scrollingUntil = 0;
      } else if (event.buttons) {
        // 按住拖动是在选字，不要在途中改变指针下的元素
        return;
      } else if (this.pinned) {
        const moved = Math.hypot(event.clientX - this.pointer.x, event.clientY - this.pointer.y);
        if (moved === 0 || (performance.now() < this.#scrollingUntil && moved <= JITTER_TOLERANCE)) return;
      }
      this.pinned = false;
      this.pointer = { x: event.clientX, y: event.clientY };
      this.pointerTarget = event.target;
      // 触屏没有悬停阶段，必须在合成 click 之前放好热区
      if (event.type === 'pointerdown') this.#updateFromPointer();
      else this.track.schedule();
    };

    /** @param {PointerEvent} event */
    #onLeave = (event) => {
      // 触屏抬起手指时先触发 pointerleave 再触发 click，热区要留到点击之后；
      // 手指转为滚动时浏览器会改发 pointercancel
      if (event.type === 'pointerleave' && event.pointerType === 'touch') return;
      this.track.cancel();
      if (!this.pinned) this.setActive(null);
    };

    /** 读者自己滚动后，下一次键盘跳转应从当前视野重新开始 */
    #onWheel = () => {
      this.#scrollingUntil = 0;
      this.pinned = false;
    };

    #onScrollEnd = () => {
      this.#scrollingUntil = 0;
    };

    #updateFromPointer() {
      if (!this.root.isConnected) return;
      const { x, y } = this.pointer;
      const box = this.root.getBoundingClientRect();
      const group = hitTest(this.geometry, x - box.left, y - box.top);
      this.setActive(group && this.#nativeTargetAt(x, y, group) ? null : group);
    }

    /**
     * 判断单个元素是否属于正文自带的可交互目标（脚注、链接、按钮或行内小插图）。
     * @param {Element} el @param {number} maxImageHeight
     */
    #isNativeInteractive(el, maxImageHeight) {
      if (this.root.contains(el) || !this.container?.contains(el)) return false;
      if (el.closest(SEL.nativeInteractive)) return true;
      // 整页背景图也是 img，只有与文字行差不多高的插图才算可点击目标
      return el.matches(SEL.image) && el.getBoundingClientRect().height <= maxImageHeight;
    }

    /**
     * 该位置是否有正文自带的可点击元素。
     * 1. 若本章容器内根本没有脚注、链接、按钮或插图，直接返回 false（整章 0 次 elementsFromPoint）。
     * 2. 划线层为 pointer-events: none：当事件目标不是 .wrp-hit 时，event.target 已是指针正下方的正文元素，直接检查它。
     * 3. 仅当本章存在可交互元素且指针正停在 .wrp-hit 热区上方时，才用 elementsFromPoint 穿透检查热区下方。
     * @param {number} x @param {number} y @param {Group} group
     */
    #nativeTargetAt(x, y, group) {
      if (!this.#hasNativeTargets) return false;
      let maxLineHeight = 0;
      for (const r of group.rects) if (r.h > maxLineHeight) maxLineHeight = r.h;
      const maxImageHeight = maxLineHeight * 1.5;

      const direct = this.pointerTarget;
      if (direct instanceof Element && !direct.classList.contains('wrp-hit')) {
        return this.#isNativeInteractive(direct, maxImageHeight);
      }
      return document.elementsFromPoint(x, y).some((el) => this.#isNativeInteractive(el, maxImageHeight));
    }

    /** 双栏模式下先于站点收到点击。只有确实落在划线上时才拦下 @param {MouseEvent} event */
    #onClickCapture = (event) => {
      if (event.button !== 0 || !this.#isPageSurface(/** @type {Element} */ (event.target))) return;
      this.pointer = { x: event.clientX, y: event.clientY };
      this.pointerTarget = event.target;
      this.#updateFromPointer();
      if (this.active) this.#tryOpen(event);
    };

    /**
     * 点在正文本身或盖住整页的透明层上，才算点在划线上；选字工具条、站点自己的划线等小块元素照常交给站点。
     * @param {Element} target
     */
    #isPageSurface(target) {
      if (target.classList.contains('wrp-hit') || target.querySelector('canvas') || target instanceof HTMLCanvasElement) return true;
      const box = target.getBoundingClientRect();
      const page = this.root.getBoundingClientRect();
      return box.width * box.height > page.width * page.height * 0.4;
    }

    /** @param {MouseEvent} event */
    #onClick(event) {
      const target = /** @type {Element} */ (event.target);
      if (!this.active || !target.classList.contains('wrp-hit')) return;
      this.#tryOpen(event);
    }

    /** @param {MouseEvent} event */
    #tryOpen(event) {
      if (!this.active) return;
      const dragged = Math.hypot(event.clientX - this.pressed.x, event.clientY - this.pressed.y) > DRAG_TOLERANCE;
      if (dragged || this.isSelecting()) return;
      event.stopPropagation();
      this.onOpen(this.active, event);
    }

    /** @returns {boolean} 正文容器尚不存在时返回 false */
    attach() {
      const container = this.getContainer();
      if (!container) return false;
      if (this.root.parentElement === container) return true;
      this.detach();
      this.container = container;
      container.append(this.root);
      this.#refreshNativeTargets();
      this.#targetObserver = new MutationObserver((records) => {
        if (records.some((r) => !this.root.contains(r.target))) this.#refreshNativeTargets();
      });
      this.#targetObserver.observe(container, { childList: true, subtree: true });
      for (const type of /** @type {const} */ (['pointermove', 'pointerdown'])) {
        container.addEventListener(type, this.#onPointer, { passive: true });
      }
      if (this.paged) container.addEventListener('click', this.#onClickCapture, true);
      container.addEventListener('pointerleave', this.#onLeave);
      container.addEventListener('pointercancel', this.#onLeave);
      container.addEventListener('wheel', this.#onWheel, { passive: true });
      window.addEventListener('scrollend', this.#onScrollEnd, { passive: true });
      return true;
    }

    detach() {
      this.track.cancel();
      this.setActive(null);
      this.#scrollingUntil = 0;
      this.pointerTarget = null;
      this.#hasNativeTargets = false;
      this.#targetObserver?.disconnect();
      this.#targetObserver = null;
      this.container?.removeEventListener('pointermove', this.#onPointer);
      this.container?.removeEventListener('pointerdown', this.#onPointer);
      this.container?.removeEventListener('click', this.#onClickCapture, true);
      this.container?.removeEventListener('pointerleave', this.#onLeave);
      this.container?.removeEventListener('pointercancel', this.#onLeave);
      this.container?.removeEventListener('wheel', this.#onWheel);
      window.removeEventListener('scrollend', this.#onScrollEnd);
      this.container = null;
      this.root.remove();
    }

    /** @param {Geometry} geometry */
    render(geometry) {
      const keep = this.active?.id;
      this.setActive(null);
      this.geometry = geometry;
      this.#refreshNativeTargets();
      this.path.setAttribute('d', toPath(geometry.segments));
      if (keep) this.setActive(geometry.byId.get(keep) ?? null);
    }

    /** @param {Group | null} group */
    setActive(group) {
      if (this.active === group) return;
      this.active = group;
      const rects = group?.rects ?? [];
      const active = this.#activeHits;

      // 多出的热区移出文档并放回复用池，保证非激活态 DOM 零多余节点
      while (active.length > rects.length) {
        const hit = /** @type {HTMLDivElement} */ (active.pop());
        hit.remove();
        if (this.#pool.length < MAX_HIT_POOL) this.#pool.push(hit);
      }

      for (let i = 0; i < rects.length; i++) {
        const { x, y, w, h } = rects[i];
        let hit = active[i];
        if (!hit) {
          hit = this.#pool.pop() ?? document.createElement('div');
          hit.className = 'wrp-hit';
          active.push(hit);
          this.root.append(hit);
        }
        const { style } = hit;
        style.left = `${x}px`;
        style.top = `${y}px`;
        style.width = `${w}px`;
        style.height = `${h}px`;
      }
    }

    /**
     * 跳到相邻的一处想法。已有选中项时按顺序前后移动，否则从当前视野开始找。
     * @param {1 | -1} direction @returns {Group | null} 没有更多时返回 null
     */
    step(direction) {
      if (!this.root.isConnected) return null;
      const { groups } = this.geometry;
      const top = this.root.getBoundingClientRect().top;
      const anchor = window.innerHeight * 0.35;
      const y = (/** @type {Group} */ g) => top + g.rects[0].y;

      let index;
      if (this.paged) {
        index = this.active ? groups.indexOf(this.active) + direction : direction > 0 ? 0 : groups.length - 1;
      } else if (this.active && (this.pinned || (y(this.active) > 0 && y(this.active) < window.innerHeight))) {
        index = groups.indexOf(this.active) + direction;
      } else if (direction > 0) {
        index = groups.findIndex((g) => y(g) >= VISIBLE_TOP);
      } else {
        index = groups.findLastIndex((g) => y(g) < VISIBLE_TOP);
      }
      const group = groups[index];
      if (!group) return null;

      if (!this.paged) {
        const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
        this.#scrollingUntil = reduced ? 0 : performance.now() + SMOOTH_SCROLL_GUARD_MS;
        window.scrollTo({ top: window.scrollY + y(group) - anchor, behavior: reduced ? 'auto' : 'smooth' });
      }
      this.setActive(group);
      this.pinned = true;
      return group;
    }
  }

  /** @param {ReaderVm} vm */
  const myUnderlines = (vm) =>
    (vm.notesListInCurrentChapter ?? []).map((/** @type {any} */ note) => ({ ...note, id: note.id || note.bookmarkId }));

  const isNarrow = () => window.innerWidth < 980;

  /**
   * 把微信读书的「热门想法」面板挂到滚动阅读器上，并对齐双栏模式下的全部事件绑定。
   * @param {ReaderVm} vm
   * @param {any} options 面板的 Vue 组件选项
   * @param {{ onHide(): void }} handlers
   */
  function mountNativePanel(vm, options, { onHide }) {
    const Ctor = vm.$options?._base?.extend?.(options);
    if (!Ctor) return null;

    const panel = new Ctor({
      parent: vm,
      store: vm.$store,
      router: vm.$router,
      propsData: { isSingleSectionMode: isNarrow(), underlines: myUnderlines(vm) },
    });
    let destroyed = false;
    /** @type {ReturnType<typeof setTimeout> | undefined} */
    let underlineTimer;

    const syncUnderlines = () => {
      if (destroyed || vm._isDestroyed || panel._isDestroyed) return;
      panel.underlines = myUnderlines(vm);
    };

    /** @type {Record<string, (...args: any[]) => void>} */
    const events = {
      hide: onHide,
      aiChat: (text) => vm.showAiChatPanel?.(text),
      updateBookmark: (bookmark, style, color) => vm.updateBookmark?.(bookmark, style, color),
      deleteReview: () => vm.syncMyNote?.({ bookmark: 'sync', review: 'sync' }),
      sendReview: () => vm.syncMyNote?.({ bookmark: '', review: 'append' }),
      search: (payload) => {
        if (payload?.contentObjs?.length) vm.dictQuery?.(payload.contentObjs);
      },
      delUnderline: (ids, objs) => {
        vm.removeBookmark?.(ids);
        if (objs?.length) vm.highLightObjs?.(objs);
      },
      underline: (objs, style, color) => {
        if (typeof vm.underlineObjs !== 'function') return;
        vm.underlineObjs(objs, style, color);
        clearTimeout(underlineTimer);
        underlineTimer = setTimeout(() => {
          if (destroyed || vm._isDestroyed) return;
          vm.clearHighLight?.();
          syncUnderlines();
        }, 220);
      },
    };
    for (const [name, handler] of Object.entries(events)) panel.$on(name, handler);

    panel.$mount();
    (document.querySelector(SEL.floatHost) ?? document.body).append(panel.$el);

    return {
      syncUnderlines,
      /** @param {any} data */
      show(data) {
        if (destroyed) return;
        panel.isSingleSectionMode = isNarrow();
        syncUnderlines();
        panel.show(data);
      },
      destroy() {
        destroyed = true;
        clearTimeout(underlineTimer);
        try {
          panel.$destroy();
          panel.$el?.remove();
        } catch (error) {
          report('nativePanel.destroy', error);
        }
      },
    };
  }

  /**
   * @typedef {import('../match/imported.js').Source} ImportedSource
   * @typedef {(
   *   | { kind: 'searching' | 'direct' }
   *   | { kind: 'matched', book: import('../match/library.js').Book, done: number, total: number }
   *   | { kind: 'none', reason: import('../match/imported.js').Unmatched, book?: import('../match/library.js').Book }
   * )} Origin 自己导入的书，想法来自哪里
   * @typedef {{ phase: 'off' | 'waiting' | 'loading' | 'ready' | 'failed', count: number, origin: Origin | null }} ThoughtStatus
   */
  /**
   * @typedef {{
   *   api: import('./api.js').ThoughtsApi,
   *   imported: import('../match/imported.js').ImportedThoughts,
   *   webpack: import('../reader/webpack.js').WebpackBridge,
   *   isEnabled(): boolean,
   *   onStatus(status: ThoughtStatus): void,
   *   showDrawer(data: { reviews: any[], total: number, excerpt: string, onClose(): void }): void,
   *   closeDrawer(): void,
   *   perf: Record<string, number>,
   * }} ControllerDeps
   */

  const RETRY_DELAYS_MS$1 = [2000, 6000];
  const TOAST_DELAY_MS$1 = 450;

  /** 24 章、10 分钟：足够覆盖来回翻阅，又不会长期看不到新想法 @type {ChapterCache<Range[]>} */
  const rangeCache = new ChapterCache(24, 10 * 60 * 1000);

  /**
   * 取出当前章节排版后的文字对象。
   * 它们保存在阅读器的闭包里，但 findNearestObjByOffset 会把整个数组传给实例方法
   * binaryFindObjIndex，临时替换后者即可拿到引用，用完立即还原。
   * @param {ReaderVm} vm @returns {any[]}
   */
  function readContentObjs(vm) {
    const native = vm.binaryFindObjIndex;
    if (typeof vm.findNearestObjByOffset !== 'function' || typeof native !== 'function') return [];
    /** @type {unknown} */
    let captured;
    vm.binaryFindObjIndex = function (/** @type {unknown} */ objs) {
      captured = objs;
      return native.apply(this, arguments);
    };
    try {
      vm.findNearestObjByOffset(0);
    } catch {
      /* 章节尚未就绪 */
    } finally {
      vm.binaryFindObjIndex = native;
    }
    return Array.isArray(captured) ? captured : [];
  }

  /** @type {{ kind: 'native', ranges: Range[] }} */
  const NOTHING = { kind: 'native', ranges: [] };

  /** 文字对象在原书里的位置范围 @param {any[]} objs @returns {Range | null} */
  function offsetsOf(objs) {
    const first = objs[0]?.offset;
    const last = objs.at(-1);
    const range = { start: first, end: last?.offset + (last?.text?.length || 1) };
    return Number.isFinite(range.start) && Number.isFinite(range.end) ? range : null;
  }

  /** @param {any} entry */
  const reviewId = (entry) => entry?.reviewId || entry?.review?.reviewId;

  /** 一个滚动阅读器对应一个控制器，负责它的想法加载、划线与面板 */
  class ThoughtsController {
    /** @param {ReaderVm} vm @param {ControllerDeps} deps */
    constructor(vm, deps) {
      this.vm = vm;
      this.deps = deps;
      this.disposed = false;
      /** @type {ThoughtStatus} */
      this.status = { phase: 'waiting', count: 0, origin: null };

      /** 本章的想法：位置，或者（按原文匹配时）书城版的划线原文 @type {{ kind: 'native', ranges: Range[] } | ImportedSource} */
      this.source = NOTHING;
      /** 按原文匹配时，每处划线对应书城版的哪一处 @type {Map<string, import('../match/locate.js').Quote>} */
      this.quotes = new Map();
      /** 还有原文没取回来，再次加载时需要继续 */
      this.unfinished = false;
      /** 已加载的「书籍|章节」。不同书的章节号会重复，不能只看章节号 @type {string | null} */
      this.loadedKey = null;
      this.retries = 0;
      /** @type {ReturnType<typeof setTimeout> | undefined} */
      this.retryTimer = undefined;
      /** 进行中的请求；被取代后其结果一律丢弃 @type {{ key: string, controller: AbortController } | null} */
      this.loading = null;
      /** @type {AbortController | null} */
      this.opening = null;
      /** @type {import('../util/async.js').Handle | null} */
      this.idle = null;
      /** @type {ReturnType<typeof mountNativePanel>} */
      this.panel = null;
      /** @type {{ timer: ReturnType<typeof setTimeout> | undefined, visible: boolean }} */
      this.toast = { timer: undefined, visible: false };

      this.layer = new ThoughtLayer({
        getContainer: () => vm.$refs?.renderTargetContainer ?? null,
        onOpen: (group, event) => this.open(group, event),
        isSelecting: () => Boolean(vm.hasSelection?.()),
      });
      this.draw = perFrame(() => this.#draw());
      /** 排版不变时几何信息可以复用 @type {import('./geometry.js').Geometry | null} */
      this.geometry = null;

      this.unwatch = [
        vm.$watch(() => this.chapterKey, () => this.#onChapterChange(), { immediate: true }),
        vm.$watch('renderContentsVersion', () => this.relayouted()),
        vm.$watch('chapterContentState', (/** @type {string} */ state) => {
          if (state === 'DONE') this.relayouted();
        }),
        vm.$watch('notesListInCurrentChapter', () => this.panel?.syncUnderlines()),
      ];
    }

    get chapterUid() {
      // 导入的书章节号可能从 0 开始
      return this.vm.currentChapter?.chapterUid ?? (this.vm.currentChapterUid || null);
    }

    get chapterKey() {
      const { bookId } = this.vm;
      const uid = this.chapterUid;
      return bookId && uid != null ? `${bookId}|${uid}` : null;
    }

    get isLaidOut() {
      return this.vm.chapterContentState === 'DONE';
    }

    /** @param {ThoughtStatus['phase']} phase @param {number} [count] */
    #setStatus(phase, count = 0) {
      const origin = phase === 'off' ? null : this.#origin();
      const { status } = this;
      if (status.phase === phase && status.count === count && JSON.stringify(status.origin) === JSON.stringify(origin)) return;
      this.status = { phase, count, origin };
      this.deps.onStatus(this.status);
    }

    /** @returns {Origin | null} */
    #origin() {
      const { source } = this;
      if (!isImportedBook(this.vm)) return null;
      if (source.kind === 'matched') return { kind: 'matched', book: source.book, done: source.done, total: source.total };
      if (source.kind === 'none') return source;
      return { kind: source.kind === 'direct' ? 'direct' : 'searching' };
    }

    /** 换章或换书：丢弃上一章的请求、面板与划线，控制器本身继续复用 */
    #onChapterChange() {
      this.#cancelLoading();
      this.#cancelOpening();
      this.#closePanels();
      this.retries = 0;
      this.loadedKey = null;
      this.source = NOTHING;
      this.geometry = null;
      this.layer.render(EMPTY_GEOMETRY);
      this.#setStatus(this.deps.isEnabled() ? 'waiting' : 'off');
      this.#loadWhenIdle();
    }

    /** 正文重新排版后调用：旧的几何信息全部作废 */
    relayouted() {
      this.geometry = null;
      if (this.loadedKey === this.chapterKey && this.loadedKey) this.draw.schedule();
      else this.#loadWhenIdle();
    }

    /** 开关切换后调用 */
    enabledChanged() {
      if (this.deps.isEnabled()) {
        this.load();
        return;
      }
      this.#cancelLoading();
      this.layer.render(EMPTY_GEOMETRY);
      this.#setStatus('off');
    }

    /** 首屏优先：等正文排版完成，再于浏览器空闲时加载 */
    #loadWhenIdle() {
      this.idle?.cancel();
      this.idle = null;
      if (this.disposed || !this.isLaidOut || !this.deps.isEnabled()) return;
      this.idle = whenIdle(() => {
        this.idle = null;
        this.load();
      }, 360);
    }

    #cancelLoading() {
      clearTimeout(this.retryTimer);
      this.loading?.controller.abort();
      this.loading = null;
    }

    /** @param {{ fresh?: boolean }} [options] fresh 忽略缓存，用于手动重试或更换书目 */
    async load({ fresh = false } = {}) {
      const key = this.chapterKey;
      if (this.disposed || !key || !this.deps.isEnabled()) return;
      if (this.loading?.key === key && !fresh) return;
      if (fresh) {
        this.retries = 0;
        this.loadedKey = null;
        rangeCache.delete(key);
        this.deps.imported.forget(this.vm.bookId);
        this.#cancelOpening();
        this.#closePanels();
        this.source = NOTHING;
        this.geometry = null;
        this.layer.render(EMPTY_GEOMETRY);
      }
      if (this.loadedKey === key && !this.unfinished) {
        this.draw.schedule();
        return;
      }

      this.#cancelLoading();
      const cached = rangeCache.get(key);
      if (cached) {
        this.#accept(key, { kind: 'native', ranges: cached });
        return;
      }
      // 按原文匹配需要正文，排版完成后会再次触发加载
      const objs = isImportedBook(this.vm) ? readContentObjs(this.vm) : null;
      if (objs && !objs.length) return;

      const request = { key, controller: new AbortController() };
      this.loading = request;
      this.#setStatus('loading');
      const startedAt = performance.now();
      try {
        await this.deps.webpack.resolveIdly('review');
        if (this.loading !== request) return;
        if (objs) {
          await this.#loadImported(request, objs);
          return;
        }
        const listing = this.deps.api.listRanges(this.vm, /** @type {any} */ (this.chapterUid), request.controller);
        // 必须在 listRanges 之后：它会先注册想法模块，「我的想法」的 action 才存在
        this.deps.api.syncMine(this.vm);
        const list = await listing;
        if (this.loading !== request) return;
        const ranges = /** @type {Range[]} */ (list.map((item) => parseRange(item?.range)).filter(Boolean));
        rangeCache.set(key, ranges);
        this.#accept(key, { kind: 'native', ranges });
      } catch (error) {
        if (this.loading !== request) return;
        report('thoughts.load', error);
        this.#scheduleRetry();
      } finally {
        if (this.loading === request) this.loading = null;
        this.deps.perf.syncMs = Math.round(performance.now() - startedAt);
      }
    }

    /**
     * 自己导入的书：由 match/imported.js 决定想法从哪里来，边取边画
     * @param {{ key: string, controller: AbortController }} request @param {any[]} objs
     */
    async #loadImported(request, objs) {
      const { vm } = this;
      this.deps.api.syncMine(vm);
      const box = vm.$refs?.renderTargetContainer?.getBoundingClientRect();
      const focus = box?.height ? Math.min(1, Math.max(0, (window.innerHeight / 3 - box.top) / box.height)) : 0;
      const chapter = { bookId: String(vm.bookId), chapterUid: this.chapterUid, ...readBookMeta(vm), objs, focus };
      const source = await this.deps.imported.load(chapter, request.controller.signal, (partial) => {
        if (this.loading === request) this.#accept(request.key, partial, true);
      });
      if (this.loading === request) this.#accept(request.key, source);
    }

    /** @param {string} key @param {ThoughtsController['source']} source @param {boolean} [unfinished] */
    #accept(key, source, unfinished = false) {
      this.loadedKey = key;
      this.unfinished = unfinished;
      this.retries = 0;
      this.source = source;
      this.geometry = null;
      this.draw.schedule();
    }

    #scheduleRetry() {
      const delay = RETRY_DELAYS_MS$1[this.retries++];
      if (delay === undefined) {
        this.#setStatus('failed');
        return;
      }
      this.retryTimer = setTimeout(() => this.load(), delay);
    }

    #draw() {
      if (this.disposed || !this.deps.isEnabled() || !this.isLaidOut || !this.layer.attach()) return;
      const startedAt = performance.now();
      if (!this.loadedKey) return;
      if (!this.geometry) {
        const { vm, source } = this;
        const quotes = source.kind === 'matched' ? source.quotes : [];
        const ranges = 'ranges' in source ? source.ranges : [];
        const objs = quotes.length || ranges.length ? readContentObjs(vm) : [];
        if ((quotes.length || ranges.length) && !objs.length) return; // 排版尚未就绪，等下一次通知
        this.quotes.clear();
        const rectsOf = (/** @type {any[]} */ slice) => {
          const rects = slice?.length ? vm.getRectsByContentObjs(slice) : null;
          return Array.isArray(rects) ? rects : [];
        };
        this.geometry =
          source.kind === 'matched'
            ? buildGeometry(this.#placeQuotes(objs, source), ({ start, end }) => rectsOf(objs.slice(start, end)))
            : buildGeometry(ranges, ({ start, end }) => rectsOf(vm.findObjsInOffsetRange(objs, start, end)));
      }
      this.layer.render(this.geometry);
      this.#setStatus('ready', this.geometry.groups.length);
      this.deps.perf.drawMs = Number((performance.now() - startedAt).toFixed(2));

      // 趁空闲把原生面板找出来，第一次点击就不必等待
      this.deps.webpack.resolveIdly('panel');
    }

    /**
     * 把书城版的划线放到导入的正文里。这里的范围是文字对象的下标，与 range 的坐标无关。
     * @param {any[]} objs @param {Extract<ImportedSource, { kind: 'matched' }>} source @returns {Range[]}
     */
    #placeQuotes(objs, { quotes, anchors }) {
      const index = indexText(objs);
      return locateQuotes(index.text, quotes, anchors).map(({ quote, from, to }) => {
        const range = toObjRange(index, from, to, quote.text);
        const id = `${range.start}-${range.end}`;
        if (!this.quotes.has(id)) this.quotes.set(id, quote);
        return range;
      });
    }

    /** @param {1 | -1} direction */
    step(direction) {
      return this.layer.step(direction);
    }

    /** 打开当前高亮的想法 */
    openActive() {
      if (this.layer.active) this.open(this.layer.active, null);
    }

    #clearHighlight() {
      if (this.vm._isDestroyed) return;
      this.vm.clearHighLight?.();
      this.vm.clearHighLightDom?.();
    }

    #hideToast() {
      clearTimeout(this.toast.timer);
      if (this.toast.visible) this.vm.$hideToast?.();
      this.toast.visible = false;
    }

    #cancelOpening() {
      this.opening?.abort();
      this.opening = null;
      this.#hideToast();
    }

    #closePanels() {
      this.panel?.destroy();
      this.panel = null;
      this.deps.closeDrawer();
    }

    #ensurePanel() {
      if (this.panel) return this.panel;
      this.deps.webpack.resolveNow('panel');
      if (!this.deps.webpack.panel) return null;
      try {
        this.panel = mountNativePanel(this.vm, this.deps.webpack.panel, { onHide: () => this.#clearHighlight() });
      } catch (error) {
        report('nativePanel.mount', error); // 退回到脚本自带的想法浮层
      }
      return this.panel;
    }

    /** @param {Group} group @param {MouseEvent | null} event */
    async open(group, event) {
      const { vm } = this;
      const chapterUid = this.chapterUid;
      const all = readContentObjs(vm);
      const quote = this.quotes.get(group.id);
      const objs = quote ? all.slice(group.start, group.end) : vm.findObjsInOffsetRange(all, group.start, group.end);
      if (this.disposed || chapterUid == null || !objs?.length) return;
      // 滚动阅读器的文字对象不带章节号，补上后原生面板的「加载更多 / 写想法 / 删除」才能工作
      for (const obj of objs) if (obj) obj.chapterUid ??= chapterUid;

      vm.clearSelection?.();
      vm.highLightObjs?.(objs);
      const anchor = this.#anchorRect(group, event);

      this.#cancelOpening();
      const controller = new AbortController();
      this.opening = controller;
      this.toast.timer = setTimeout(() => {
        if (!vm.$toast) return;
        this.toast.visible = true;
        vm.$toast('加载想法中...', REVIEWS_TIMEOUT_MS);
      }, TOAST_DELAY_MS$1);

      try {
        const panel = this.#ensurePanel();
        const here = quote ? offsetsOf(objs) : group;
        const range = here ? `${here.start}-${here.end}` : '';
        /** @type {Awaited<ReturnType<import('./api.js').ThoughtsApi['listReviews']>>} */
        const data = quote
          ? await this.deps.imported.reviews(quote, controller.signal)
          : await this.deps.api.listReviews(vm, chapterUid, range, controller);
        // 已被新的点击或换章取代，界面由后者负责
        if (this.opening !== controller) return;
        this.#hideToast();

        const reviews = this.#mergeReviews(here, chapterUid, data.pageReviews ?? []);
        const total = data.totalCount || reviews.length;
        if (panel) {
          panel.show({
            reviewList: reviews,
            objs,
            rects: [anchor],
            maxIdx: data.maxIdx || (data.pageReviews ?? []).length,
            hasMore: data.hasMore || 0,
            range: data.range || range,
            totalCount: total,
            onSendReviewSucc: () => {
              vm.syncMyNote?.({ bookmark: '', review: 'append' });
              this.deps.api.syncMine(vm);
            },
          });
        } else {
          this.deps.showDrawer({
            reviews,
            total,
            excerpt: objs.map((/** @type {any} */ o) => o?.text ?? '').join(''),
            onClose: () => this.#clearHighlight(),
          });
        }
      } catch (error) {
        if (this.opening !== controller) return;
        report('thoughts.open', error);
        this.#hideToast();
        this.#clearHighlight();
        const timedOut = error instanceof Error && error.name === 'TimeoutError';
        vm.$toast?.(timedOut ? '加载书友想法超时，请稍后重试' : '加载书友想法失败，请稍后重试');
      } finally {
        if (this.opening === controller) this.opening = null;
      }
    }

    /** 我在该范围内的想法排在前面，并去重 @param {Range | null} range @param {string | number} chapterUid @param {any[]} others */
    #mergeReviews(range, chapterUid, others) {
      const mine = this.deps.api.mine(this.vm).filter((entry) => {
        const own = parseRange(entry?.review?.range);
        return range && own && Number(entry.review.chapterUid) === Number(chapterUid) && overlaps(range, own);
      });
      const seen = new Set();
      return [...mine, ...others].filter((entry) => {
        const id = reviewId(entry);
        if (!id) return true;
        return !seen.has(id) && seen.add(id);
      });
    }

    /** 面板要对准的那一行，坐标相对视口 @param {Group} group @param {MouseEvent | null} event */
    #anchorRect(group, event) {
      const box = this.layer.root.getBoundingClientRect();
      const y = event ? event.clientY - box.top : group.rects[0].y;
      const distance = (/** @type {import('./geometry.js').Rect} */ r) => Math.abs(r.y + r.h / 2 - y);
      const line = group.rects.reduce((best, r) => (distance(r) < distance(best) ? r : best));
      const left = box.left + line.x;
      const top = Math.max(36, Math.min(window.innerHeight - 56, box.top + line.y));
      const { w, h } = line;
      return { x: left, y: top, w, h, left, top, width: w, height: h, right: left + w, bottom: top + h };
    }

    dispose() {
      this.disposed = true;
      for (const stop of this.unwatch) stop();
      this.idle?.cancel();
      this.draw.cancel();
      this.#cancelLoading();
      this.#cancelOpening();
      this.#closePanels();
      this.layer.detach();
    }
  }

  /**
   * 画布文字账本：正文画布上此刻有哪些字、画在哪里。
   *
   * 双栏阅读器没有交出排版数据的入口，但它要显示的每个字都必须经过 fillText。
   * 这里把画上去的字记下来，擦掉的划去，得到的就是读者眼前的内容，与阅读器内部怎么实现无关。
   * 只有需要时（读自己导入的书的双栏模式）才开始记账，其余情况下每次绘制只多一次空值判断。
   *
   * @typedef {{
   *   text: string, x: number, y: number, sx: number, sy: number,
   *   font: string, spacing: string, baseline: CanvasTextBaseline, align: CanvasTextAlign,
   * }} Run 一次 fillText。x、y 为画布像素坐标，sx、sy 为当时的缩放
   */

  /** 正常一屏不过两三千字，超过这个数说明漏记了擦除 */
  const MAX_RUNS = 20000;

  /** @type {WeakMap<HTMLCanvasElement, { runs: Run[], seen: Set<string> }>} */
  let ledgers = new WeakMap();
  /** @type {(() => void) | null} */
  let onChange = null;

  /** @param {Run} run */
  const keyOf = ({ x, y, text }) => `${x.toFixed(1)}|${y.toFixed(1)}|${text}`;

  /** @param {HTMLCanvasElement} canvas */
  function wipe(canvas) {
    if (!ledgers.get(canvas)?.runs.length) return;
    ledgers.delete(canvas);
    onChange?.();
  }

  /** 正文画布，或尚未放进页面的画布（可能先画好再整张贴上去） @param {CanvasRenderingContext2D} ctx */
  const isRelevant = (ctx) => (isBookContext(ctx) ? !ctx.canvas.closest(SEL.offstage) : ctx.canvas.isConnected === false);

  /** @param {HTMLCanvasElement} canvas @param {Run} run */
  function add(canvas, run) {
    let ledger = ledgers.get(canvas);
    if (!ledger) ledgers.set(canvas, (ledger = { runs: [], seen: new Set() }));
    // 有的重绘不先擦除，直接在原位再画一遍
    const key = keyOf(run);
    if (ledger.seen.has(key)) return;
    ledger.seen.add(key);
    ledger.runs.push(run);
    if (ledger.runs.length > MAX_RUNS) ledger.runs.splice(0, ledger.runs.length - MAX_RUNS);
  }

  /** @param {CanvasRenderingContext2D} ctx @param {unknown} text @param {number} x @param {number} y */
  function record(ctx, text, x, y) {
    if (typeof text !== 'string' || !text.trim() || !isRelevant(ctx)) return;
    const m = ctx.getTransform();
    add(ctx.canvas, {
      text,
      x: m.a * x + m.c * y + m.e,
      y: m.b * x + m.d * y + m.f,
      sx: m.a,
      sy: m.d,
      font: ctx.font,
      spacing: ctx.letterSpacing || '0px',
      baseline: ctx.textBaseline,
      align: ctx.textAlign,
    });
    onChange?.();
  }

  /**
   * 把一块画布整张或部分贴到另一块上，字也跟着过去
   * @param {CanvasRenderingContext2D} ctx @param {any[]} args drawImage 的参数
   */
  function copy(ctx, args) {
    const source = args[0];
    const runs = source instanceof HTMLCanvasElement ? ledgers.get(source)?.runs : null;
    if (!runs?.length || !isRelevant(ctx)) return;
    const { width, height } = source;
    const [sx, sy, sw, sh, dx, dy, dw, dh] =
      args.length >= 9 ? args.slice(1) : [0, 0, width, height, args[1], args[2], args[3] ?? width, args[4] ?? height];
    const m = ctx.getTransform();
    const kx = (dw / sw) * m.a;
    const ky = (dh / sh) * m.d;
    for (const run of runs) {
      if (run.x < sx || run.x > sx + sw || run.y < sy || run.y > sy + sh) continue;
      add(ctx.canvas, { ...run, x: m.a * dx + m.e + (run.x - sx) * kx, y: m.d * dy + m.f + (run.y - sy) * ky, sx: run.sx * kx, sy: run.sy * ky });
    }
    onChange?.();
  }

  /** @param {HTMLCanvasElement} canvas @param {import('./canvas-erase.js').Region} region 擦掉的区域 */
  function erase(canvas, { left, top, right, bottom }) {
    const ledger = ledgers.get(canvas);
    if (!ledger?.runs.length) return;
    const kept = ledger.runs.filter((r) => r.x < left || r.x > right || r.y < top || r.y > bottom);
    if (kept.length === ledger.runs.length) return;
    ledgers.set(canvas, { runs: kept, seen: new Set(kept.map(keyOf)) });
    onChange?.();
  }

  const eraser = { wipe, erase, copy };

  /** @param {() => void} listener 内容变化时调用，一次绘制会触发很多次，由调用者合并 */
  function startLedger(listener) {
    onChange = listener;
    watchErase(eraser);
    setTextRecorder((ctx, text, x, y) => {
      try {
        record(ctx, text, x, y);
      } catch (error) {
        report('textLedger', error); // 记账出错不能影响站点绘制
      }
    });
  }

  function stopLedger() {
    onChange = null;
    unwatchErase(eraser);
    setTextRecorder(null);
    // 停止期间的擦除不会被记下来，旧账不能再用
    ledgers = new WeakMap();
  }

  /** @param {HTMLCanvasElement} canvas @returns {readonly Run[]} */
  const runsOn = (canvas) => ledgers.get(canvas)?.runs ?? [];

  /**
   * 把画布文字账本还原成读者眼前这一屏的正文：按阅读顺序排列，并知道每个字在哪里。
   *
   * @typedef {{ text: string, x: number, y: number, w: number, h: number }} Glyph 坐标相对视口
   * @typedef {{ text: string, x?: number, y?: number, w?: number, h?: number, line?: number }} PageObj
   *   没有坐标的是段落之间的换行与单词之间的空格
   * @typedef {{ objs: PageObj[], container: HTMLElement, canvases: number }} Page
   */

  /** 虚线与文字下沿的距离，按字号计 */
  const UNDERLINE_GAP = 0.24;

  /** @type {CanvasRenderingContext2D | null} */
  let ruler = null;
  /** @type {Map<string, { ascent: number, descent: number, widths: Map<string, number> }>} */
  const fonts = new Map();

  /** 用与正文相同的字体设置测量。离屏画布不会被当作正文 @param {import('./text-ledger.js').Run} run */
  function metricsOf({ font, spacing, baseline }) {
    const key = `${font}|${spacing}|${baseline}`;
    ruler ??= document.createElement('canvas').getContext('2d');
    const ctx = /** @type {CanvasRenderingContext2D} */ (ruler);
    ctx.font = font;
    ctx.textBaseline = baseline;
    if ('letterSpacing' in ctx) ctx.letterSpacing = spacing;
    let metrics = fonts.get(key);
    if (!metrics) {
      const m = ctx.measureText('国');
      if (fonts.size > 60) fonts.clear();
      fonts.set(key, (metrics = { ascent: m.actualBoundingBoxAscent, descent: m.actualBoundingBoxDescent, widths: new Map() }));
    }
    const { widths } = metrics;
    return {
      ...metrics,
      /** @param {string} text */
      width(text) {
        let w = widths.get(text);
        if (w === undefined) {
          w = ctx.measureText(text).width;
          if (widths.size > 5000) widths.clear();
          widths.set(text, w);
        }
        return w;
      },
    };
  }

  /**
   * 一块画布上的字，拆成单个字符。整行一次画出的，用测量结果推算每个字的位置。
   * @param {HTMLCanvasElement} canvas @param {DOMRect} view 只取这个范围内的，预先画好但在画面之外的页不算
   * @returns {Glyph[]}
   */
  function glyphsOn(canvas, view) {
    const box = canvas.getBoundingClientRect();
    if (box.right <= view.left || box.left >= view.right || box.bottom <= view.top || box.top >= view.bottom) return [];
    const kx = box.width / canvas.width;
    const ky = box.height / canvas.height;
    /** @type {Glyph[]} */
    const glyphs = [];
    for (const run of runsOn(canvas)) {
      const { ascent, descent, width } = metricsOf(run);
      const total = width(run.text);
      const shift = run.align === 'center' ? total / 2 : run.align === 'right' || run.align === 'end' ? total : 0;
      const left = box.left + (run.x - shift * run.sx) * kx;
      const y = box.top + (run.y - ascent * run.sy) * ky;
      const h = (ascent + descent) * run.sy * ky;
      const middle = y + h / 2;
      if (middle < view.top || middle > view.bottom) continue;
      const scale = run.sx * kx;
      const chars = [...run.text];
      let done = '';
      for (const text of chars) {
        const from = chars.length > 1 && done ? width(done) : 0;
        done += text;
        const w = ((chars.length > 1 ? width(done) : total) - from) * scale;
        const x = left + from * scale;
        if (x + w / 2 < view.left || x + w / 2 > view.right) continue;
        const last = glyphs[glyphs.length - 1];
        // 用错开半像素重画一遍来加粗的字体
        if (last && last.text === text && Math.abs(last.x - x) < h * 0.25 && Math.abs(last.y - y) < h * 0.25) continue;
        glyphs.push({ text, x, y, w, h });
      }
    }
    return glyphs;
  }

  /** 字母与数字之间的空隙是词的分隔；汉字之间的空隙只是两端对齐造成的 @param {string} text */
  const isLatin = (text) => /^[\p{Script=Latin}\p{N}]/u.test(text);

  /** 换到了下一行。上标、注号只是略微错开，不算 @param {Glyph} glyph @param {Glyph} before */
  const wraps = (glyph, before) =>
    glyph.y > before.y + before.h * 0.9 || (glyph.x <= before.x && glyph.y + glyph.h / 2 > before.y + before.h);

  /** 纯几何部分，便于单独测试 @param {Glyph[]} glyphs 按绘制先后 @param {number} middle 左右两页的分界 @returns {PageObj[]} */
  function arrange(glyphs, middle) {
    /** 自上而下连续画出的一段。突然跳回上方，说明换了一栏或换了一页 @type {Glyph[][]} */
    const blocks = [];
    /** @type {Glyph | null} */
    let previous = null;
    for (const glyph of glyphs) {
      const jumpsBack = previous && (glyph.y + glyph.h / 2 < previous.y - previous.h * 0.3 || (glyph.x < previous.x && glyph.y + glyph.h / 2 < previous.y + previous.h));
      if (!previous || jumpsBack) blocks.push([]);
      blocks[blocks.length - 1].push(glyph);
      previous = glyph;
    }

    const placed = blocks.map((block) => {
      const left = Math.min(...block.map((g) => g.x));
      const right = Math.max(...block.map((g) => g.x + g.w));
      // 窗口较窄时只显示一栏，文字会横跨中线
      const isWide = left < middle - 40 && right > middle + 40;
      return { block, right, column: !isWide && left >= middle - 8 ? 1 : 0, top: block[0].y };
    });
    placed.sort((a, b) => a.column - b.column || a.top - b.top);

    /** @type {PageObj[]} */
    const objs = [];
    let line = 0;
    for (const { block, right } of placed) {
      if (objs.length) {
        objs.push({ text: '\n' });
        line++;
      }
      block.forEach((glyph, i) => {
        const before = block[i - 1];
        if (before && wraps(glyph, before)) {
          line++;
          // 上一行没有写满，说明段落到此结束
          const isFull = before.x + before.w >= right - before.h * 1.2;
          if (!isFull) objs.push({ text: '\n' });
          else if (isLatin(before.text) && isLatin(glyph.text)) objs.push({ text: ' ' });
        } else if (before && isLatin(before.text) && isLatin(glyph.text) && glyph.x - before.x - before.w > glyph.h * 0.12) {
          objs.push({ text: ' ' });
        }
        objs.push({ ...glyph, line });
      });
    }
    return objs;
  }

  /** @returns {Page | null} 当前显示的正文；还没有画出文字时返回 null */
  function readPage() {
    const root = document.querySelector(`.${SEL.horizontalClass}`);
    if (!root) return null;
    const canvases = [...root.querySelectorAll('canvas')].filter((c) => runsOn(c).length > 0 && isShown(c));
    if (!canvases.length) return null;

    const spread = canvases[0].closest(SEL.spread);
    const container = spread && canvases.every((c) => spread.contains(c)) ? spread : root;
    const box = container.getBoundingClientRect();
    const view = new DOMRect(
      Math.max(0, box.left),
      Math.max(0, box.top),
      Math.min(window.innerWidth, box.right) - Math.max(0, box.left),
      Math.min(window.innerHeight, box.bottom) - Math.max(0, box.top)
    );
    const glyphs = dropCovered(place(canvases))
      .sort((a, b) => a.box.left - b.box.left || a.box.top - b.box.top)
      .flatMap(({ canvas }) => glyphsOn(canvas, view));
    if (!glyphs.length) return null;
    return { objs: arrange(glyphs, view.left + view.width / 2), container: /** @type {HTMLElement} */ (container), canvases: canvases.length };
  }

  /**
   * 一段文字占据的矩形，每行一个，下沿留出画虚线的位置
   * @param {PageObj[]} objs @param {{ left: number, top: number }} origin
   */
  function rectsOfObjs(objs, origin) {
    /** @type {Map<number, { x: number, right: number, y: number, bottom: number }>} */
    const lines = new Map();
    for (const { x, y, w, h, line } of objs) {
      if (x === undefined || y === undefined || w === undefined || h === undefined || line === undefined) continue;
      const bottom = y + h * (1 + UNDERLINE_GAP);
      const known = lines.get(line);
      if (known) {
        known.x = Math.min(known.x, x);
        known.right = Math.max(known.right, x + w);
        known.y = Math.min(known.y, y);
        known.bottom = Math.max(known.bottom, bottom);
      } else {
        lines.set(line, { x, right: x + w, y, bottom });
      }
    }
    return [...lines.values()].map((l) => ({ x: l.x - origin.left, y: l.y - origin.top, w: l.right - l.x, h: l.bottom - l.y }));
  }

  /** 连续翻页时不发请求，停下来才查 */
  const LOAD_DELAY_MS = 260;
  /** 翻页动画、字体加载可能让文字在画完之后再移动，稍后按最终位置重新对准一次 */
  const SETTLE_MS = 420;
  const RETRY_DELAYS_MS = [2000, 6000];
  const REDRAW_AFTER_MS = 800;
  /** 这么久还没有文字，多半是封面或插图页 */
  const BLANK_AFTER_MS = 2500;
  const TOAST_DELAY_MS = 450;
  const TOAST_MS = 15000;

  /** @param {import('../reader/page-text.js').Page | null} page */
  function layoutOf(page) {
    if (!page) return '';
    const { left, top } = page.container.getBoundingClientRect();
    let hash = 0;
    for (const { text, x = 0, y = 0 } of page.objs) {
      hash = (Math.imul(hash, 31) + (text.codePointAt(0) ?? 0) + Math.round((x - left) * 2) * 7 + Math.round((y - top) * 2) * 13) | 0;
    }
    return `${page.objs.length}|${hash}`;
  }

  /**
   * 双栏模式下，自己导入的书的想法。
   *
   * 普通书由微信读书自己显示。导入的书它不显示，而双栏阅读器没有交出排版数据的入口，
   * 所以这里从画布上读出当前这一屏的文字与位置，按原文匹配，再把虚线叠在上面。
   * 翻页、改字号、改窗口大小会重新绘制画布；预先画好的页则只是移动或显隐，所以也留意阅读器里的节点变化。
   *
   * 对外的方法与滚动模式的 ThoughtsController 相同，面板与快捷键不必区分。
   */
  class PagedThoughtsController {
    /**
     * @param {() => any} getVm 双栏阅读器实例，可能取不到
     * @param {import('./controller.js').ControllerDeps} deps
     */
    constructor(getVm, deps) {
      this.getVm = getVm;
      this.deps = deps;
      this.disposed = false;
      /** @type {ThoughtStatus} */
      this.status = { phase: 'waiting', count: 0, origin: null };
      /** @type {import('../reader/page-text.js').Page | null} */
      this.page = null;
      /** 当前这一屏的归一化文字，用来判断是不是翻了页 */
      this.text = '';
      /** 文字与位置的指纹，相同则不必重画 */
      this.layout = '';
      /** @type {PageSource | null} */
      this.source = null;
      /** source 是否已经对应当前这一屏，而不只是用旧数据先画 */
      this.settled = false;
      /** @type {Map<string, Quote>} */
      this.quotes = new Map();
      this.retries = 0;
      /** @type {AbortController | null} */
      this.loading = null;
      /** @type {AbortController | null} */
      this.opening = null;
      /** @type {ReturnType<typeof setTimeout> | undefined} */
      this.loadTimer = undefined;
      /** @type {ReturnType<typeof setTimeout> | undefined} */
      this.settleTimer = undefined;

      this.layer = new ThoughtLayer({
        getContainer: () => this.page?.container ?? null,
        onOpen: (group, event) => this.open(group, event),
        isSelecting: () => Boolean(getVm()?.hasSelection?.()) || !(getSelection()?.isCollapsed ?? true),
        paged: true,
      });
      this.refresh = perFrame(() => {
        this.#sync();
        clearTimeout(this.settleTimer);
        this.settleTimer = setTimeout(() => this.#sync(), SETTLE_MS);
        clearTimeout(this.blankTimer);
        if (!this.page) this.blankTimer = setTimeout(() => this.#declareBlank(), BLANK_AFTER_MS);
      });
      /** @type {ReturnType<typeof setTimeout> | undefined} */
      this.blankTimer = undefined;
      this.observer = new MutationObserver((records) => {
        if (records.some((r) => !this.layer.root.contains(r.target))) this.refresh.schedule();
      });
      /** @type {ReturnType<typeof setTimeout> | undefined} */
      this.redrawTimer = undefined;
      if (!deps.isEnabled()) {
        this.#setStatus('off');
        return;
      }
      this.#start();
      // 通常站点随后就会绘制；脚本注入得晚、页面已经画好时，才需要请它再画一遍
      this.redrawTimer = setTimeout(() => !this.page && this.#redraw(), REDRAW_AFTER_MS);
    }

    #start() {
      startLedger(this.refresh.schedule);
      const root = document.querySelector(`.${SEL.horizontalClass}`);
      if (root) this.observer.observe(root, { subtree: true, childList: true, attributes: true, attributeFilter: ['style', 'class', 'hidden'] });
    }

    get bookId() {
      return bookIdOf(this.getVm());
    }

    #declareBlank() {
      if (this.page || !this.deps.isEnabled()) return;
      this.source = { kind: 'none', reason: 'short' };
      this.#setStatus('ready');
    }

    /** 请阅读器再画一遍 */
    #redraw() {
      try {
        this.getVm()?.draw?.();
      } catch (error) {
        report('paged.redraw', error);
      }
      this.refresh.schedule();
    }

    /** @param {ThoughtStatus['phase']} phase @param {number} [count] */
    #setStatus(phase, count = 0) {
      const origin = phase === 'off' ? null : this.#origin();
      const { status } = this;
      if (status.phase === phase && status.count === count && JSON.stringify(status.origin) === JSON.stringify(origin)) return;
      this.status = { phase, count, origin };
      this.deps.onStatus(this.status);
    }

    /** @returns {Origin} */
    #origin() {
      const { source } = this;
      if (source?.kind === 'none') return source;
      if (source?.kind === 'direct') return { kind: 'direct' };
      if (source?.kind === 'matched') return { kind: 'matched', book: source.book, done: source.done, total: source.total };
      return { kind: 'searching' };
    }

    /** 画布内容变化后调用：读出这一屏，翻了页就重新加载，否则只需重新对准 */
    #sync() {
      if (this.disposed) return;
      if (!this.deps.isEnabled()) {
        this.#setStatus('off');
        return;
      }
      const startedAt = performance.now();
      this.page = readPage();
      const layout = layoutOf(this.page);
      if (layout && layout === this.layout && this.layer.root.isConnected) return; // 只是无关的节点变化
      this.layout = layout;
      const text = this.page ? indexText(this.page.objs).text : '';
      if (text !== this.text) {
        this.text = text;
        this.#cancelLoading();
        this.#cancelOpening();
        this.deps.closeDrawer();
        this.retries = 0;
        this.settled = false;
        this.source = this.page && this.deps.imported.peekPage(this.bookId, this.page.objs);
        if (text) this.loadTimer = setTimeout(() => this.load(), LOAD_DELAY_MS);
      }
      this.#draw();
      this.deps.perf.drawMs = Number((performance.now() - startedAt).toFixed(2));
    }

    #draw() {
      const { page, source } = this;
      this.quotes.clear();
      if (!page || !this.layer.attach()) {
        this.layer.render(EMPTY_GEOMETRY);
        if (source?.kind !== 'none') this.#setStatus('waiting');
        return;
      }
      let count = 0;
      if (source && source.kind !== 'none' && source.quotes.length) {
        const origin = this.layer.root.getBoundingClientRect();
        const ranges = this.#placeQuotes(page.objs, source);
        const geometry = buildGeometry(ranges, ({ start, end }) => rectsOfObjs(page.objs.slice(start, end), origin), { inTextOrder: true });
        this.layer.render(geometry);
        count = geometry.groups.length;
      } else {
        this.layer.render(EMPTY_GEOMETRY);
      }
      if (count || this.settled) this.#setStatus('ready', count);
      else if (this.status.phase !== 'failed') this.#setStatus(this.loading ? 'loading' : 'waiting');
    }

    /** @param {import('../reader/page-text.js').PageObj[]} objs @param {Exclude<PageSource, { kind: 'none' }>} source */
    #placeQuotes(objs, { quotes, anchors }) {
      const index = indexText(objs);
      const located = locateQuotes(index.text, quotes, anchors);
      const found = new Set(located.map((l) => l.quote));
      located.push(...locateAtEdges(index.text, quotes.filter((q) => !found.has(q))));
      return located.map(({ quote, from, to }) => {
        const range = toObjRange(index, from, to, quote.text);
        const id = `${range.start}-${range.end}`;
        if (!this.quotes.has(id)) this.quotes.set(id, quote);
        return range;
      });
    }

    #cancelLoading() {
      clearTimeout(this.loadTimer);
      this.loading?.abort();
      this.loading = null;
    }

    /** @param {{ fresh?: boolean }} [options] fresh 忽略缓存，用于手动重试或更换书目 */
    async load({ fresh = false } = {}) {
      if (this.disposed || !this.page || !this.text || !this.deps.isEnabled()) return;
      if (!fresh && (this.loading || this.settled)) return;
      this.#cancelLoading();
      const { bookId, page } = this;
      if (fresh) {
        this.retries = 0;
        this.deps.imported.forget(bookId);
        this.#cancelOpening();
        this.deps.closeDrawer();
        this.source = null;
        this.settled = false;
        this.layer.render(EMPTY_GEOMETRY);
      }

      const controller = new AbortController();
      this.loading = controller;
      if (!this.status.count || fresh) this.#setStatus('loading');
      const vm = this.getVm();
      const startedAt = performance.now();
      try {
        const request = { bookId, chapterUid: chapterUidOf(vm), ...readBookMeta(vm), objs: page.objs };
        const source = await this.deps.imported.loadPage(request, controller.signal, (partial) => {
          if (this.loading !== controller) return;
          this.source = partial;
          this.#draw();
        });
        if (this.loading !== controller) return;
        this.loading = null;
        this.source = source;
        this.settled = true;
        this.retries = 0;
        this.#draw();
      } catch (error) {
        if (this.loading !== controller) return;
        this.loading = null;
        report('paged.load', error);
        this.#scheduleRetry();
      } finally {
        this.deps.perf.syncMs = Math.round(performance.now() - startedAt);
      }
    }

    #scheduleRetry() {
      const delay = RETRY_DELAYS_MS[this.retries++];
      if (delay === undefined) this.#setStatus('failed');
      else this.loadTimer = setTimeout(() => this.load(), delay);
    }

    /** 开关切换后调用 */
    enabledChanged() {
      if (this.deps.isEnabled()) {
        this.#start();
        this.text = '';
        this.layout = '';
        this.#redraw();
        return;
      }
      this.#stop();
      this.layer.render(EMPTY_GEOMETRY);
      this.#setStatus('off');
    }

    #stop() {
      stopLedger();
      this.observer.disconnect();
      this.refresh.cancel();
      clearTimeout(this.settleTimer);
      clearTimeout(this.redrawTimer);
      clearTimeout(this.blankTimer);
      this.#cancelLoading();
      this.#cancelOpening();
    }

    /** @param {1 | -1} direction */
    step(direction) {
      return this.layer.step(direction);
    }

    /** 打开当前高亮的想法 */
    openActive() {
      if (this.layer.active) this.open(this.layer.active, null);
    }

    #cancelOpening() {
      this.opening?.abort();
      this.opening = null;
    }

    /** @param {Group} group @param {MouseEvent | null} _event */
    async open(group, _event) {
      const quote = this.quotes.get(group.id);
      if (this.disposed || !quote) return;
      this.#cancelOpening();
      const controller = new AbortController();
      this.opening = controller;
      const vm = this.getVm();
      let toasted = false;
      const toast = setTimeout(() => {
        toasted = Boolean(vm?.$toast);
        vm?.$toast?.('加载想法中...', TOAST_MS);
      }, TOAST_DELAY_MS);
      // 浮层打开期间，让这一处保持高亮
      this.layer.pinned = true;
      try {
        const { pageReviews, totalCount } = await this.deps.imported.reviews(quote, controller.signal);
        if (this.opening !== controller) return;
        this.deps.showDrawer({
          reviews: pageReviews,
          total: totalCount,
          excerpt: quote.text,
          onClose: () => {
            this.layer.pinned = false;
            this.layer.setActive(null);
          },
        });
      } catch (error) {
        if (this.opening !== controller) return;
        report('paged.open', error);
        this.layer.pinned = false;
        const timedOut = error instanceof Error && error.name === 'TimeoutError';
        vm?.$toast?.(timedOut ? '加载书友想法超时，请稍后重试' : '加载书友想法失败，请稍后重试');
        toasted = false;
      } finally {
        clearTimeout(toast);
        if (toasted) vm?.$hideToast?.();
        if (this.opening === controller) this.opening = null;
      }
    }

    /** 只有数量，不含正文 */
    diagnostics() {
      const canvases = [...document.querySelectorAll(`.${SEL.horizontalClass} canvas`)];
      return {
        reader: Boolean(this.getVm()),
        canvases: canvases.length,
        withText: canvases.filter((c) => runsOn(/** @type {HTMLCanvasElement} */ (c)).length > 0).length,
        used: this.page?.canvases ?? 0,
        glyphs: this.page?.objs.length ?? 0,
      };
    }

    dispose() {
      this.disposed = true;
      this.#stop();
      this.deps.closeDrawer();
      this.layer.detach();
    }
  }

  /**
   * 创建元素。内容一律作为文本写入，站点数据不会被当成 HTML 解析。
   * @template {keyof HTMLElementTagNameMap} K
   * @param {K} tag
   * @param {Record<string, any>} [props]
   * @param {...(Node | string | null | undefined | false)} children
   * @returns {HTMLElementTagNameMap[K]}
   */
  function h(tag, props = {}, ...children) {
    const el = document.createElement(tag);
    for (const [key, value] of Object.entries(props)) {
      if (value === undefined || value === false) continue;
      if (key.startsWith('on')) {
        el.addEventListener(key.slice(2), value);
      } else if (
        key !== 'style' &&
        key !== 'list' &&
        key !== 'role' &&
        !key.startsWith('aria') &&
        !key.startsWith('data-') &&
        key in el
      ) {
        /** @type {any} */ (el)[key] = value;
      } else {
        el.setAttribute(key, value === true ? '' : String(value));
      }
    }
    el.append(.../** @type {(Node | string)[]} */ (children.filter((c) => c || c === '')));
    return el;
  }

  /**
   * 创建轻点空白关闭的遮罩层。要求按下与抬起均落在遮罩自身上，
   * 避免在面板内拖动滑块或框选导入文字滑出边界松手时误关面板。
   * @param {() => void} onDismiss
   */
  function createBackdrop(onDismiss) {
    let pressedOnSelf = false;
    const backdrop = h('div', {
      className: 'backdrop',
      onpointerdown: (/** @type {PointerEvent} */ event) => {
        pressedOnSelf = event.target === backdrop;
      },
      onclick: (/** @type {MouseEvent} */ event) => {
        if (event.target !== backdrop) return;
        // detail === 0 兼容键盘触发或脚本直接调用 click()
        if (pressedOnSelf || event.detail === 0) onDismiss();
        pressedOnSelf = false;
      },
    });
    return backdrop;
  }

  const SVG_NS = 'http://www.w3.org/2000/svg';

  /** @param {string[]} paths @param {string} [viewBox] */
  function icon(paths, viewBox = '0 0 24 24') {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', viewBox);
    svg.setAttribute('aria-hidden', 'true');
    for (const d of paths) {
      const path = document.createElementNS(SVG_NS, 'path');
      path.setAttribute('d', d);
      svg.append(path);
    }
    return svg;
  }

  const ICONS = {
    palette: [
      'M12 3a9 9 0 1 0 0 18c1 0 1.6-.7 1.6-1.6 0-.45-.2-.8-.45-1.1-.27-.3-.42-.65-.42-1.1 0-.9.7-1.6 1.6-1.6h1.9A4.8 4.8 0 0 0 21 10.8C21 6.5 17 3 12 3Z',
      'M7.6 12.4v.01M9.2 8.2v.01M13.8 7.2v.01M17.2 10v.01',
    ],
    sun: ['M8 5.2a2.8 2.8 0 1 0 0 5.6 2.8 2.8 0 0 0 0-5.6Z', 'M8 1v1.4M8 13.6V15M1 8h1.4M13.6 8H15M3 3l1 1M12 12l1 1M13 3l-1 1M4 12l-1 1'],
    moon: ['M13.6 9.8A6 6 0 0 1 6.2 2.4a6 6 0 1 0 7.4 7.4Z'],
  };

  const LABEL = '阅读样式';

  /**
   * 右侧按钮栏里的入口按钮，沿用站点的按钮类名，外观与悬停效果和原生按钮一致。
   * @param {{ onClick(): void, isHorizontal(): boolean }} options
   */
  function createEntryButton({ onClick, isHorizontal }) {
    const badge = h('span', { className: 'wrp-badge' });
    const tip = h('span', { className: 'wrp-tip', 'aria-hidden': 'true' }, LABEL);

    /** 右侧放不下时标签改到左侧，不会被窗口边缘截断 */
    function placeTip() {
      const fits = button.getBoundingClientRect().right + tip.offsetWidth + 8 <= document.documentElement.clientWidth;
      button.dataset.tip = !isHorizontal() && fits ? 'right' : 'left';
    }

    const button = h(
      'button',
      {
        type: 'button',
        className: 'readerControls_item wrp-button',
        'aria-label': LABEL,
        'aria-haspopup': 'dialog',
        'aria-expanded': 'false',
        'data-wr-ignore': '1',
        onpointerenter: placeTip,
        onfocus: placeTip,
        onclick: (/** @type {Event} */ event) => {
          event.stopPropagation();
          onClick();
        },
      },
      icon(ICONS.palette),
      badge,
      tip
    );

    return {
      element: button,
      /** 按钮栏被站点重建后重新挂上 */
      mount() {
        const bar = document.querySelector(SEL.controls);
        if (bar && button.parentElement !== bar) bar.append(button);
      },
      remove: () => button.remove(),
      /** @param {number} count */
      setCount(count) {
        badge.textContent = count > 99 ? '99+' : count ? String(count) : '';
      },
      /** @param {boolean} open */
      setExpanded(open) {
        button.setAttribute('aria-expanded', String(open));
      },
      get isMounted() { return button.isConnected; },
    };
  }

  const FOCUSABLE =
    'button:not(:disabled), input:not(:disabled), textarea:not(:disabled), select:not(:disabled), summary, [href], [tabindex]:not([tabindex="-1"])';

  /** @param {HTMLElement} el */
  function isTabbable(el) {
    if (el.closest('[hidden]')) return false;
    const closedDetails = el.closest('details:not([open])');
    if (closedDetails && closedDetails.querySelector(':scope > summary') !== el) return false;
    return true;
  }

  /**
   * 将 Tab / Shift+Tab 焦点约束在弹窗内部，防止焦点穿过遮罩逃逸到下层阅读页。
   * @param {HTMLElement} container
   * @param {KeyboardEvent} event
   * @param {Element | null} activeElement
   */
  function trapFocus(container, event, activeElement) {
    if (event.key !== 'Tab' || event.altKey || event.ctrlKey || event.metaKey) return;
    const items = /** @type {HTMLElement[]} */ ([...container.querySelectorAll(FOCUSABLE)]).filter(isTabbable);
    if (!items.length) {
      event.preventDefault();
      return;
    }
    const first = items[0];
    const last = items[items.length - 1];
    if (event.shiftKey) {
      if (activeElement === first || activeElement === container || !activeElement) {
        event.preventDefault();
        last.focus();
      }
    } else if (activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  const EXCERPT_LIMIT = 90;

  /** 划线常从标点后一个字开始，也可能把前一句的标点带进来 @param {string} text */
  function toExcerpt(text) {
    const trimmed = text.trim().replace(/^[，。、；：！？”’」』）]+/, '');
    return trimmed.length > EXCERPT_LIMIT ? `${trimmed.slice(0, EXCERPT_LIMIT)}…` : trimmed;
  }

  /** 取不到原生面板时使用的想法浮层 @param {import('./host.js').UiHost} host */
  function createDrawer(host) {
    /** @type {{ drawer: HTMLElement, nodes: HTMLElement[], onClose(): void, returnFocus: HTMLElement | null } | null} */
    let open = null;

    function close() {
      if (!open) return false;
      const { drawer, nodes, onClose, returnFocus } = open;
      const hadFocus = drawer.contains(host.activeElement);
      open = null;
      nodes.forEach((node) => node.remove());
      onClose();
      if (hadFocus && returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
      return true;
    }

    return {
      close,
      /** @param {{ reviews: any[], total: number, excerpt: string, onClose(): void }} data */
      show({ reviews, total, excerpt, onClose }) {
        const returnFocus = open?.returnFocus ?? /** @type {HTMLElement | null} */ (host.activeElement ?? document.activeElement);
        close();
        const items = reviews.map((entry) => {
          const review = entry?.review ?? entry ?? {};
          const likes = entry?.likesCount || review.likesCount || 0;
          return h(
            'li',
            {},
            h('div', { className: 'by' }, h('span', {}, review.author?.name || '微信读书书友'), h('span', {}, likes ? `${likes} 赞` : '')),
            h('p', {}, review.content || '')
          );
        });
        const drawer = h(
          'div',
          {
            className: 'drawer',
            role: 'dialog',
            'aria-modal': 'true',
            'aria-label': '热门想法',
            tabIndex: -1,
            onkeydown: (/** @type {KeyboardEvent} */ event) => trapFocus(drawer, event, host.activeElement),
          },
          h(
            'div',
            { className: 'head' },
            h('h2', {}, `热门想法 ${total}`),
            h('button', { type: 'button', className: 'close', 'aria-label': '关闭', onclick: close }, '×')
          ),
          excerpt && h('blockquote', {}, toExcerpt(excerpt)),
          items.length
            ? h('ul', { className: 'drawer-list' }, ...items)
            : h('p', { className: 'note', style: 'padding: 18px' }, '这里还没有公开的想法')
        );
        const backdrop = createBackdrop(close);
        open = { drawer, nodes: [backdrop, drawer], onClose, returnFocus };
        host.mount(backdrop);
        host.mount(drawer);
        drawer.focus({ preventScroll: true });
      },
    };
  }

  const css = `
:host {
  all: initial;
  position: fixed;
  z-index: 999990;
  top: 0;
  left: 0;
  color-scheme: light;
  --paper: var(--wrp-panel-bg, #fbfbfc);
  --raised: var(--wrp-card-bg, #fff);
  --sunken: var(--wrp-subtle-fill, #f0f1f3);
  --ink: var(--wrp-ui-text, #1f252e);
  --ink-2: var(--wrp-ui-text-sec, #555d68);
  --rule: var(--wrp-border, rgba(31, 37, 46, 0.1));
  --rule-strong: var(--wrp-border-strong, rgba(31, 37, 46, 0.18));
  --lift: var(--wrp-panel-shadow, 0 14px 44px rgba(0, 0, 0, 0.16));
  --songti: 'Songti SC', 'Noto Serif CJK SC', 'Source Han Serif SC', STSong, SimSun, serif;
}
:host([data-dark]) { color-scheme: dark; }
.panel,
.drawer,
.guides {
  color: var(--ink);
  font: 13px/1.5 system-ui, -apple-system, 'PingFang SC', 'Microsoft YaHei', sans-serif;
}
:host([data-native='night']) {
  color-scheme: dark;
  --paper: var(--wrp-panel-bg, #262628);
  --raised: var(--wrp-card-bg, #313134);
  --sunken: var(--wrp-subtle-fill, #1f1f21);
  --ink: var(--wrp-ui-text, #e9ebef);
  --ink-2: var(--wrp-ui-text-sec, #b0b4bb);
  --rule: var(--wrp-border, rgba(255, 255, 255, 0.12));
  --rule-strong: var(--wrp-border-strong, rgba(255, 255, 255, 0.22));
}
*,
*::before,
*::after { box-sizing: border-box; }
[hidden] { display: none !important; }
button,
input,
textarea { margin: 0; color: inherit; font: inherit; }
button { padding: 0; border: 0; background: none; cursor: pointer; }
:focus-visible { outline: 2px solid var(--ink); outline-offset: 2px; }
.visually-hidden {
  position: absolute;
  overflow: hidden;
  width: 1px;
  height: 1px;
  clip-path: inset(50%);
  white-space: nowrap;
}
.backdrop { position: fixed; inset: 0; }
.panel {
  position: fixed;
  overflow: hidden auto;
  overscroll-behavior: contain;
  contain: layout style paint;
  scrollbar-width: thin;
  width: 336px;
  max-width: calc(100vw - 28px);
  max-height: calc(100vh - 28px);
  border-radius: 12px;
  background: var(--paper);
  box-shadow: 0 0 0 1px var(--rule), var(--lift);
  user-select: none;
}
.panel:focus,
.drawer:focus { outline: none; }
.panel[data-open] { animation: open 0.14s ease-out; }
@keyframes open {
  from { opacity: 0; transform: translateY(6px); }
}
.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 10px 10px 18px;
}
h2 { margin: 0; font-size: 15px; font-weight: 600; }
.close {
  width: 30px;
  height: 30px;
  border-radius: 50%;
  color: var(--ink-2);
  font-size: 19px;
  line-height: 1;
}
.close:hover { background: var(--sunken); color: var(--ink); }
section,
details { padding: 13px 18px; border-top: 1px solid var(--rule); }
summary { color: var(--ink-2); cursor: pointer; }
summary:hover { color: var(--ink); }
.row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-height: 28px;
}
.row + .row { margin-top: 8px; }
.note { margin: 2px 0 0; color: var(--ink-2); font-size: 12px; line-height: 1.45; }
.label { font-weight: 600; }
.value { color: var(--ink-2); font-variant-numeric: tabular-nums; }
.papers {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 10px;
  margin: 0;
  padding: 4px 18px 16px;
  border: 0;
}
.papers label {
  position: relative;
  display: grid;
  height: 44px;
  border: 1px solid color-mix(in srgb, var(--swatch-ink) 26%, var(--swatch));
  border-radius: 6px;
  background: var(--swatch) border-box;
  color: var(--swatch-ink);
  cursor: pointer;
  font: 15px/1 var(--songti);
  letter-spacing: 0.04em;
  outline: 2px solid transparent;
  outline-offset: 2px;
  place-items: center;
}
.papers label:hover { outline-color: var(--rule-strong); }
.papers label:has(:checked) { outline-color: var(--ink); }
.papers label:has(:focus-visible) { outline-style: double; outline-width: 4px; outline-color: var(--ink); }
.papers label[data-paper='default'] {
  border: 1px solid #8a8c90;
  background: linear-gradient(90deg, #fff 50%, #1c1c1d 50%) border-box;
  color: #e4e7ec;
}
.papers label[data-paper='default'] span {
  background: linear-gradient(90deg, #1f252e 50%, #e4e7ec 50%);
  background-clip: text;
  color: transparent;
}
.papers label[data-paper='custom'] {
  border: 1px solid #7d828a;
  background: linear-gradient(100deg, #ffa7a7, #f6b575, #c8cb74, #80daac, #63d6f1, #a1c3ff, #e4adf1) border-box;
  color: #1f252e;
}
.papers svg {
  position: absolute;
  top: 4px;
  right: 4px;
  width: 11px;
  height: 11px;
  fill: none;
  stroke: currentcolor;
  stroke-linecap: round;
  stroke-linejoin: round;
  stroke-width: 1.6;
}
.papers svg + svg { right: 18px; }
.inks { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.ink {
  display: flex;
  align-items: center;
  height: 32px;
  border: 1px solid var(--rule-strong);
  border-radius: 6px;
  background: var(--raised);
}
.ink:focus-within { border-color: var(--ink); }
.ink input[type='color'] {
  width: 30px;
  height: 100%;
  padding: 0;
  border: 0;
  border-right: 1px solid var(--rule);
  border-radius: 5px 0 0 5px;
  appearance: none;
  background: none;
  cursor: pointer;
}
.ink input[type='color']::-webkit-color-swatch-wrapper { padding: 0; }
.ink input[type='color']::-webkit-color-swatch { border: 0; border-radius: 5px 0 0 5px; }
.ink input[type='color']::-moz-color-swatch { border: 0; border-radius: 5px 0 0 5px; }
.ink input[type='text'] {
  flex: 1;
  width: 0;
  padding: 0 4px 0 8px;
  border: 0;
  outline: 0;
  background: none;
  font-variant-numeric: tabular-nums;
}
.ink span { padding-right: 9px; color: var(--ink-2); font-size: 12px; }
.contrast { margin-top: 8px; }
.contrast .value b { color: var(--ink); font-weight: 600; }
.segments {
  display: flex;
  margin: 0;
  padding: 0;
  border: 1px solid var(--rule-strong);
  border-radius: 6px;
  background: var(--raised);
}
.segments label {
  flex: 1;
  padding: 0 11px;
  cursor: pointer;
  font-variant-numeric: tabular-nums;
  line-height: 28px;
  text-align: center;
  white-space: nowrap;
}
.segments label + label { border-left: 1px solid var(--rule); }
.segments label:first-of-type { border-radius: 5px 0 0 5px; }
.segments label:last-of-type { border-radius: 0 5px 5px 0; }
.segments label:hover { background: var(--sunken); }
.segments label:has(:checked) { background: var(--ink); color: var(--paper); }
.segments label:has(:focus-visible) { outline: 2px solid var(--ink); outline-offset: 2px; }
.segments label[data-clipped]:not(:has(:checked)) { color: var(--ink-2); }
.widths label { padding: 0; }
.switch {
  position: relative;
  flex: none;
  width: 38px;
  height: 22px;
  border: 1px solid var(--ink-2);
  border-radius: 99px;
  appearance: none;
  background: transparent;
  cursor: pointer;
  transition: background-color 0.16s;
}
.switch::before {
  position: absolute;
  top: 3px;
  left: 3px;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: var(--ink-2);
  content: '';
  transition: transform 0.16s, background-color 0.16s;
}
.switch:checked { border-color: var(--ink); background: var(--ink); }
.switch:checked::before { background: var(--paper); transform: translateX(16px); }
.switch:disabled { cursor: default; opacity: 0.45; }
.ruler {
  position: relative;
  height: 52px;
  margin: 8px 0 12px;
  border-radius: 6px;
  background: var(--sunken);
  box-shadow: inset 0 0 0 1px var(--rule);
  cursor: ew-resize;
  touch-action: none;
}
.ruler:has(:focus-visible) { outline: 2px solid var(--ink); outline-offset: 2px; }
.ruler-page {
  position: absolute;
  top: 7px;
  bottom: 0;
  left: 50%;
  width: calc(var(--share) * 100%);
  background: var(--wrp-bg, var(--raised));
  box-shadow: 0 0 0 1px var(--rule-strong);
  pointer-events: none;
  transform: translateX(-50%);
}
.ruler-page::before {
  position: absolute;
  background: repeating-linear-gradient(var(--rule-strong) 0 1px, transparent 1px 8px);
  content: '';
  inset: 12px 14% 0;
}
.ruler-page i {
  position: absolute;
  top: 50%;
  width: 4px;
  height: 20px;
  border-radius: 2px;
  background: var(--ink);
  transform: translateY(-50%);
}
.ruler-page i:first-child { left: -2px; }
.ruler-page i:last-child { right: -2px; }
.width-input { display: flex; gap: 8px; }
.number {
  width: 74px;
  height: 30px;
  padding: 0 8px;
  border: 1px solid var(--rule-strong);
  border-radius: 6px;
  appearance: textfield;
  background: var(--raised);
  font-variant-numeric: tabular-nums;
}
.number::-webkit-inner-spin-button { display: none; }
.guides {
  position: fixed;
  z-index: -1;
  top: 0;
  bottom: 0;
  border-right: 1.5px dashed var(--ink);
  border-left: 1.5px dashed var(--ink);
  pointer-events: none;
}
.guides output {
  position: absolute;
  top: 88px;
  left: 50%;
  padding: 5px 14px;
  border-radius: 99px;
  background: var(--ink);
  color: var(--paper);
  font-variant-numeric: tabular-nums;
  transform: translateX(-50%);
}
.range {
  flex: 1;
  height: 22px;
  appearance: none;
  background: none;
  cursor: pointer;
}
.range::-webkit-slider-runnable-track { height: 2px; background: var(--rule-strong); }
.range::-moz-range-track { height: 2px; background: var(--rule-strong); }
.range::-webkit-slider-thumb {
  width: 16px;
  height: 16px;
  margin-top: -7px;
  border-radius: 50%;
  appearance: none;
  background: var(--ink);
}
.range::-moz-range-thumb { width: 16px; height: 16px; border: 0; border-radius: 50%; background: var(--ink); }
.button {
  flex: 1;
  height: 32px;
  padding: 0 12px;
  border: 1px solid var(--rule-strong);
  border-radius: 6px;
  background: var(--raised);
}
.button:hover:not(:disabled) { background: var(--sunken); }
.button:disabled { cursor: default; opacity: 0.45; }
.link {
  color: var(--ink-2);
  text-decoration: underline;
  text-decoration-color: var(--rule-strong);
  text-underline-offset: 3px;
}
.link:hover { color: var(--ink); text-decoration-color: currentcolor; }
.link[data-strong] { color: var(--ink); font-weight: 600; }
.links { display: flex; flex-wrap: wrap; gap: 6px 14px; }
.import { margin-top: 10px; }
.import textarea {
  display: block;
  width: 100%;
  height: 64px;
  margin-bottom: 8px;
  padding: 8px;
  border: 1px solid var(--rule-strong);
  border-radius: 6px;
  background: var(--raised);
  font-size: 12px;
  resize: none;
  user-select: text;
}
.origin { margin: 8px 0 12px; padding: 10px 12px; border-radius: 6px; background: var(--sunken); }
.origin + .row { margin-top: 0; }
.origin-name { flex: 1; overflow: hidden; min-width: 0; color: var(--ink); text-align: right; text-overflow: ellipsis; white-space: nowrap; }
.origin .note:empty { display: none; }
.picker { margin-top: 10px; }
.origin-search { display: flex; gap: 8px; }
.origin-search .button { flex: none; }
.origin-search input {
  flex: 1;
  height: 32px;
  min-width: 0;
  margin: 0;
  padding: 0 10px;
  border: 1px solid var(--rule-strong);
  border-radius: 6px;
  background: var(--raised);
  color: inherit;
  font: inherit;
  user-select: text;
}
.origin-search input::-webkit-search-cancel-button { appearance: none; }
.books { overflow-y: auto; overscroll-behavior: contain; max-height: 176px; margin: 8px -4px; padding: 0; list-style: none; }
.books:empty { display: none; }
.books button {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  width: 100%;
  padding: 6px 4px;
  border-radius: 4px;
  text-align: left;
  gap: 10px;
}
.books button:hover { background: var(--raised); }
.books span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.books small { flex: none; overflow: hidden; max-width: 40%; color: var(--ink-2); font-size: 12px; text-overflow: ellipsis; white-space: nowrap; }
.picker .links { margin-top: 8px; }
kbd { font: inherit; font-variant-numeric: tabular-nums; }
.keys { display: grid; margin: 10px 0 12px; color: var(--ink-2); font-size: 12px; grid-template-columns: auto 1fr; gap: 2px 12px; }
.keys dd { margin: 0; }
.drawer {
  position: fixed;
  top: 80px;
  right: 82px;
  display: flex;
  flex-direction: column;
  contain: layout style paint;
  width: 400px;
  max-width: calc(100vw - 28px);
  max-height: calc(100vh - 128px);
  border-radius: 12px;
  animation: open 0.14s ease-out;
  background: var(--paper);
  box-shadow: 0 0 0 1px var(--rule), var(--lift);
}
.drawer-list { overflow-y: auto; overscroll-behavior: contain; margin: 0; padding: 0 18px 8px; list-style: none; }
.drawer blockquote {
  margin: 0;
  padding: 0 18px 14px;
  border-bottom: 1px solid var(--rule);
  color: var(--ink-2);
  font: 14px/1.7 var(--songti);
}
.drawer li { padding: 14px 0; }
.drawer li + li { border-top: 1px solid var(--rule); }
.drawer .by { display: flex; justify-content: space-between; margin-bottom: 4px; color: var(--ink-2); font-size: 12px; }
.drawer li p { margin: 0; font-size: 14.5px; line-height: 1.65; overflow-wrap: anywhere; white-space: pre-wrap; }
@media (max-width: 520px) {
  .panel,
  .drawer {
    inset: auto 0 0 !important;
    width: 100%;
    max-width: none;
    max-height: 78vh;
    border-radius: 12px 12px 0 0;
  }
}
@media (prefers-reduced-motion: reduce) {
  *,
  *::before { animation: none !important; transition: none !important; }
}
`;

  /**
   * 优先复用页面已有的 CSP nonce，确保在收紧 style-src 的环境下仍可挂载样式节点。
   * @returns {string}
   */
  function detectNonce() {
    const el = document.querySelector('style[nonce], script[nonce]');
    return (el instanceof HTMLElement || el instanceof HTMLStyleElement || el instanceof HTMLScriptElement ? el.nonce : '') || el?.getAttribute('nonce') || '';
  }

  /**
   * 编译可复用的构造式样式表（Constructable Stylesheet）。不支持时返回 null 并回退到 <style>。
   * @param {string} css
   * @returns {CSSStyleSheet | null}
   */
  function compileSheet(css) {
    try {
      if (typeof CSSStyleSheet !== 'function' || !('adoptedStyleSheets' in Document.prototype)) return null;
      const sheet = new CSSStyleSheet();
      if (typeof sheet.replaceSync !== 'function') return null;
      sheet.replaceSync(css);
      return sheet;
    } catch {
      return null;
    }
  }

  /** 这些事件不再传给站点，否则会触发它的「点击空白处收起」「按键翻页」等行为 */
  const ISOLATED = [
    'mousedown', 'mouseup', 'click', 'dblclick', 'contextmenu',
    'pointerdown', 'pointerup', 'touchstart', 'touchend', 'wheel',
    'keydown', 'keyup', 'keypress',
  ];

  const PASSIVE_EVENTS = new Set(['touchstart', 'touchend', 'wheel']);

  /** 首次打开界面时编译一次样式表，不占用 document-start 启动时间，且反复进出阅读页无需重复解析 CSS */
  /** @type {CSSStyleSheet | null | undefined} */
  let panelSheet;

  /**
   * 脚本自有界面的宿主。首次用到时才创建。
   * @param {(event: KeyboardEvent) => void} onKeydown
   */
  function createUiHost(onKeydown) {
    /** @type {HTMLElement | null} */
    let host = null;
    /** @type {ShadowRoot | null} */
    let root = null;
    let darkTheme = false;
    let nativeDay = true;

    function syncHostAttrs() {
      if (!host) return;
      host.setAttribute('data-native', nativeDay ? 'day' : 'night');
      host.toggleAttribute('data-dark', darkTheme);
    }

    function ensure() {
      if (!host || !root) {
        host = h('div', { id: 'wrp-ui', 'data-wr-ignore': '1' });
        root = host.attachShadow({ mode: 'open' });
        if (panelSheet === undefined) panelSheet = compileSheet(css);
        if (panelSheet && 'adoptedStyleSheets' in root) {
          root.adoptedStyleSheets = [panelSheet];
        } else {
          const nonce = detectNonce();
          root.append(h('style', { ...(nonce ? { nonce } : {}), textContent: css }));
        }
        syncHostAttrs();
        host.addEventListener('keydown', onKeydown);
        for (const type of ISOLATED) {
          host.addEventListener(type, (event) => event.stopPropagation(), { passive: PASSIVE_EVENTS.has(type) });
        }
      }
      // 挂在 <html> 而不是 <body> 上，避免受 body 的滤镜、变换影响定位
      if (!host.isConnected) document.documentElement.append(host);
      return root;
    }

    return {
      /** @param {Node} node */
      mount(node) {
        ensure().append(node);
      },
      /** @param {boolean} isDay */
      setNativeMode(isDay) {
        nativeDay = isDay;
        syncHostAttrs();
      },
      /** @param {boolean} isDark */
      setThemeDark(isDark) {
        darkTheme = isDark;
        syncHostAttrs();
      },
      remove() {
        host?.remove();
        host = null;
        root = null;
      },
      get activeElement() { return root?.activeElement ?? null; },
    };
  }

  /**
   * 「对应书目」：读自己导入的书时出现，说明想法来自书城里的哪一本，并可以更换。
   *
   * @typedef {import('../match/library.js').Book} Book
   * @typedef {import('../thoughts/controller.js').ThoughtStatus} ThoughtStatus
   * @typedef {{
   *   suggest(): string,
   *   search(keyword: string, signal: AbortSignal): Promise<Book[]>,
   *   choose(choice: Book | 'auto' | 'off'): void,
   * }} BookLibrary suggest 给出搜索框的初始内容
   */

  const REASONS = {
    off: '已关闭这本书的想法。',
    unreadable: '读不到这一章的文字，无法匹配。',
    short: '这一页文字太少，翻到正文后会自动查找。',
    notfound: '书城里没有找到同一本书，翻到后面会继续查找，也可以手动选择。',
    chapter: '对应的书里没有这部分内容，翻到其他章节会继续显示。',
  };

  /** @param {{ library: BookLibrary, onResize(): void }} deps */
  function createOriginPicker({ library, onResize }) {
    const name = h('span', { className: 'value origin-name' });
    const change = h('button', { type: 'button', className: 'link', 'aria-expanded': 'false', onclick: () => toggle(Boolean(picker.hidden)) }, '更换');
    const note = h('p', { className: 'note' });

    const keyword = h('input', { type: 'search', placeholder: '书名或作者', 'aria-label': '在书城里搜索', maxLength: 60 });
    const books = h('ul', { className: 'books' });
    const hint = h('p', { className: 'note', role: 'status' });
    const form = h(
      'form',
      {
        className: 'origin-search',
        onsubmit: (/** @type {SubmitEvent} */ event) => {
          event.preventDefault();
          search();
        },
      },
      keyword,
      h('button', { type: 'submit', className: 'button' }, '搜索')
    );
    const picker = h(
      'div',
      { className: 'picker', hidden: true },
      form,
      hint,
      books,
      h(
        'div',
        { className: 'links' },
        h('button', { type: 'button', className: 'link', onclick: () => choose('auto') }, '自动匹配'),
        h('button', { type: 'button', className: 'link', onclick: () => choose('off') }, '不显示这本书的想法')
      )
    );
    const element = h(
      'div',
      { className: 'origin', hidden: true },
      h('div', { className: 'row' }, h('span', {}, '对应书目'), name, change),
      note,
      picker
    );

    /** @type {AbortController | null} */
    let searching = null;

    /** @param {boolean} open */
    function toggle(open) {
      searching?.abort();
      searching = null;
      picker.hidden = !open;
      change.textContent = open ? '收起' : '更换';
      change.setAttribute('aria-expanded', String(open));
      books.replaceChildren();
      hint.textContent = '';
      if (open) {
        keyword.value = library.suggest();
        keyword.focus({ preventScroll: true });
        if (keyword.value) search();
      }
      onResize();
      if (open) picker.scrollIntoView({ block: 'nearest' });
    }

    /** @param {Book | 'auto' | 'off'} choice */
    function choose(choice) {
      toggle(false);
      change.focus({ preventScroll: true });
      library.choose(choice);
    }

    async function search() {
      const text = keyword.value.trim();
      searching?.abort();
      if (!text) return;
      const controller = new AbortController();
      searching = controller;
      hint.textContent = '正在搜索';
      try {
        const results = await library.search(text, controller.signal);
        if (searching !== controller) return;
        hint.textContent = results.length ? '' : '没有找到，换个书名试试。';
        books.replaceChildren(
          ...results.map((book) =>
            h(
              'li',
              {},
              h('button', { type: 'button', onclick: () => choose({ id: book.id, title: book.title, author: book.author }) }, h('span', {}, book.title), h('small', {}, book.author))
            )
          )
        );
      } catch {
        if (searching !== controller) return;
        books.replaceChildren();
        hint.textContent = '搜索失败，请稍后再试。';
      }
      onResize();
      picker.scrollIntoView({ block: 'nearest' });
    }

    return {
      element,
      /** 面板关闭时收起 */
      reset: () => !picker.hidden && toggle(false),
      /** @param {ThoughtStatus} status */
      sync({ phase, origin }) {
        const wasHidden = element.hidden;
        const before = note.textContent;
        element.hidden = !origin;
        if (origin) {
          const book = 'book' in origin ? origin.book : undefined;
          name.textContent = origin.kind === 'direct' ? '微信读书直接提供' : book ? `《${book.title}》` : '';
          name.title = book ? [book.title, book.author].filter(Boolean).join('，') : '';
          note.textContent = noteOf(phase, origin);
        }
        if (wasHidden !== element.hidden || Boolean(before) !== Boolean(note.textContent)) onResize();
      },
    };
  }

  /** @param {ThoughtStatus['phase']} phase @param {NonNullable<ThoughtStatus['origin']>} origin */
  function noteOf(phase, origin) {
    if (origin.kind === 'none') return REASONS[origin.reason];
    if (origin.kind === 'matched') {
      return origin.done < origin.total ? `正在核对划线 ${origin.done} / ${origin.total}` : '按正文匹配，与这个版本文字不同的地方不会显示。';
    }
    return origin.kind === 'searching' && phase === 'loading' ? '正在用正文查找书城里的同一本书。' : '';
  }

  const platform = /** @type {any} */ (navigator).userAgentData?.platform ?? navigator.platform ?? '';
  const isMac = /Mac|iPhone|iPad|iPod/i.test(platform);
  const ALT = isMac ? '⌥ ' : 'Alt + ';

  /** @typedef {'panel' | 'next' | 'previous' | 'open' | 'escape'} Action */

  /** 用物理键位匹配：macOS 上 Option 加字母会输入特殊字符，event.key 不可靠 @type {Record<string, Action>} */
  const BINDINGS = { KeyW: 'panel', KeyJ: 'next', KeyK: 'previous', Enter: 'open' };

  /** @type {[string, string][]} */
  const SHORTCUT_LABELS = [
    [`${ALT}W`, '打开或关闭这个面板'],
    [`${ALT}J，${ALT}K`, '跳到下一处、上一处想法'],
    [`${ALT}Enter`, '打开选中的想法'],
  ];

  const NON_TEXT_INPUTS = new Set(['range', 'checkbox', 'radio', 'color', 'button', 'submit', 'reset']);

  /** @param {EventTarget | undefined} target */
  function isTyping(target) {
    if (!(target instanceof HTMLElement)) return false;
    if (target instanceof HTMLInputElement) return !NON_TEXT_INPUTS.has(target.type);
    return target.matches('textarea, select') || target.isContentEditable || Boolean(target.closest('.ck-content'));
  }

  /**
   * 把按键事件翻译成动作；不是快捷键，或读者正在输入文字时返回 null。
   * @param {KeyboardEvent} event @returns {Action | null}
   */
  function matchShortcut(event) {
    if (event.isComposing || event.ctrlKey || event.metaKey || event.shiftKey) return null;
    if (event.key === 'Escape') return event.altKey ? null : 'escape';
    if (!event.altKey || isTyping(event.composedPath()[0])) return null;
    return BINDINGS[event.code] ?? null;
  }

  /** 站点按钮栏等占用的横向空间，与 site.css 中的 --wrp-page-width 一致 */
  const RESERVED = 104;
  const SNAP_PX = 14;

  /** 当前窗口能容纳的最大页面宽度 */
  const availableWidth = () => window.innerWidth - RESERVED;

  /** @param {number} value @param {WidthUnit} unit */
  const toPixels = (value, unit) => (unit === '%' ? (window.innerWidth * value) / 100 : value);

  /**
   * 页面标尺：整条代表浏览器窗口，中间的纸代表正文页面。拖动时在真实页面上画出边线，
   * 松手后才重新排版。键盘操作由隐藏的 range 输入承担。
   * @param {{ onPreview(text: string): void, onCommit(value: number, unit: WidthUnit): void, mountGuides(node: HTMLElement): void }} options
   */
  function createWidthRuler({ onPreview, onCommit, mountGuides }) {
    let value = 1240;
    /** @type {WidthUnit} */
    let unit = 'px';

    const page = h('div', { className: 'ruler-page' }, h('i'), h('i'));
    const input = h('input', { type: 'range', className: 'visually-hidden', 'aria-label': '页面宽度' });
    const element = h('div', { className: 'ruler' }, page, input);

    const size = h('output');
    const guides = h('div', { className: 'guides', hidden: true }, size);

    function paint() {
      const pixels = Math.min(toPixels(value, unit), availableWidth());
      page.style.setProperty('--share', String(pixels / window.innerWidth));
      input.value = String(value);
      input.setAttribute('aria-valuetext', `${value}${unit}`);
      guides.style.width = `${pixels}px`;
      guides.style.left = `${(document.documentElement.clientWidth - pixels) / 2}px`;
      size.textContent = unit === '%' ? `${value}%，${Math.round(pixels)}px` : `${value}px`;
    }

    /** @param {number} next */
    function preview(next) {
      const { min, max } = WIDTH_LIMITS[unit];
      value = Math.max(min, Math.min(max, next));
      if (!guides.isConnected) mountGuides(guides);
      guides.hidden = false;
      paint();
      onPreview(`${value}${unit}`);
    }

    function commit() {
      guides.hidden = true;
      onCommit(value, unit);
    }

    /** @param {PointerEvent} event */
    function valueAt(event) {
      const box = element.getBoundingClientRect();
      const half = Math.abs(event.clientX - (box.left + box.width / 2));
      const pixels = Math.min((half / (box.width / 2)) * window.innerWidth, availableWidth());
      if (unit === '%') return Math.round((pixels / window.innerWidth) * 100);
      const preset = WIDTH_PRESETS.map((p) => parseInt(p.id, 10)).find((w) => w > 100 && Math.abs(w - pixels) < SNAP_PX);
      return preset ?? Math.round(pixels / 10) * 10;
    }

    element.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      element.setPointerCapture(event.pointerId);
      preview(valueAt(event));
    });
    element.addEventListener('pointermove', (event) => {
      if (element.hasPointerCapture(event.pointerId)) preview(valueAt(event));
    });
    element.addEventListener('pointerup', commit);
    element.addEventListener('pointercancel', commit);

    input.addEventListener('input', () => preview(Number(input.value)));
    input.addEventListener('change', commit);

    return {
      element,
      /** @param {number} nextValue @param {WidthUnit} nextUnit */
      set(nextValue, nextUnit) {
        value = nextValue;
        unit = nextUnit;
        const { min, max } = WIDTH_LIMITS[unit];
        Object.assign(input, { min, max, step: unit === '%' ? 1 : 10 });
        paint();
      },
      hideGuides() {
        guides.hidden = true;
      },
    };
  }

  const CONFIRM_MS = 4000;
  const FEEDBACK_MS = 1800;
  const MARGIN = 14;
  const MAX_IMPORT_LENGTH = 4096;

  const COLOR_KEYS = ['themeId', 'customBg', 'customText', 'followDayNight', 'day', 'night', 'buttonBlendMode', 'keepBookColors'];
  const WIDTH_KEYS = ['widthMode', 'customWidthVal', 'customWidthUnit'];
  const THOUGHT_KEYS = ['scrollThoughtsEnabled', 'thoughtLineOpacity'];

  /** @param {Set<string> | undefined} changed @param {string[]} keys */
  const touches = (changed, keys) => !changed || keys.some((k) => changed.has(k));

  /** @param {string} label @param {Node} control @param {string} [note] */
  const row = (label, control, note) =>
    h(
      'label',
      { className: 'row' },
      h('span', {}, h('span', {}, label), h('p', { className: 'note' }, note)),
      control
    );

  /** @param {(checked: boolean) => void} onchange */
  const toggle = (onchange) => {
    const input = h('input', {
      type: 'checkbox',
      role: 'switch',
      className: 'switch',
      onchange: () => onchange(input.checked),
    });
    return input;
  };

  /**
   * 一组单选项。使用原生 radio，方向键切换与读屏朗读都由浏览器提供。
   * @param {{ name: string, label: string, className: string, options: { value: string, content: (Node | string)[], attrs?: Record<string, string> }[], onpick(value: string): void }} config
   */
  function radios({ name, label, className, options, onpick }) {
    const inputs = options.map(({ value }) =>
      h('input', { type: 'radio', className: 'visually-hidden', name, value, onchange: () => onpick(value) })
    );
    const element = h(
      'fieldset',
      { className },
      h('legend', { className: 'visually-hidden' }, label),
      ...options.map(({ content, attrs }, i) => h('label', attrs, inputs[i], ...content))
    );
    return {
      element,
      labels: /** @type {HTMLLabelElement[]} */ ([...element.querySelectorAll('label')]),
      /** @param {string | null} value */
      set(value) {
        for (const input of inputs) input.checked = input.value === value;
      },
    };
  }

  /**
   * 设置面板。只负责呈现设置与发出修改，不直接改动页面。
   * @param {{
   *   host: import('./host.js').UiHost,
   *   store: import('../settings/store.js').SettingsStore,
   *   anchor: HTMLElement,
   *   isNativeDay(): boolean,
   *   isHorizontal(): boolean,
   *   getThoughts(): ThoughtStatus,
   *   isImported(): boolean,
   *   library: import('./origin.js').BookLibrary,
   *   onStep(direction: 1 | -1): void,
   *   onRetry(): void,
   *   getDiagnostics(): string,
   *   onToggle(open: boolean): void,
   * }} deps
   */
  function createPanel(deps) {
    const { host, store, anchor } = deps;
    const settings = () => store.get();
    const slot = () => activeSlot(settings(), deps.isNativeDay());
    /** @param {Partial<Slot>} change @param {{ lazy?: boolean, transition?: boolean }} [options] */
    const patchColors = (change, options) =>
      store.patch(patchSlot(settings(), deps.isNativeDay(), change), options);

    // ---------- 配色 ----------

    const papers = radios({
      name: 'paper',
      label: '纸张配色',
      className: 'papers',
      options: [
        { value: NATIVE_ID, content: [h('span', {}, '原生默认')], attrs: { 'data-paper': NATIVE_ID, title: '不改动微信读书的颜色' } },
        ...PAPERS.map((p) => ({
          value: p.id,
          content: [p.name],
          attrs: { 'data-paper': p.id, title: p.desc, style: `--swatch:${p.bg};--swatch-ink:${p.text}` },
        })),
        { value: CUSTOM_ID, content: ['自定义'], attrs: { 'data-paper': CUSTOM_ID, title: '使用下方自选的纸色与字色' } },
      ],
      onpick: (themeId) => patchColors({ themeId }, { transition: true }),
    });

    /**
     * 颜色输入。以当前显示的配色为起点：在预设上只改其中一色时，另一色沿用该预设。
     * @param {'bg' | 'text'} part @param {string} label
     */
    function inkInput(part, label) {
      /** @param {string} hex @param {boolean} lazy */
      const pick = (hex, lazy) => {
        const base = colorsOf(slot()) ?? { bg: slot().customBg, text: slot().customText };
        const next = { ...base, [part]: hex };
        patchColors({ themeId: CUSTOM_ID, customBg: next.bg, customText: next.text }, { lazy });
      };
      const swatch = h('input', {
        type: 'color',
        'aria-label': `选择${label}`,
        oninput: () => pick(swatch.value, true),
        onchange: () => store.flush(),
      });
      const text = h('input', {
        type: 'text',
        maxLength: 7,
        spellcheck: false,
        'aria-label': `${label}色值`,
        onchange: () => {
          const hex = normalizeHex(text.value, null);
          if (hex) pick(hex, false);
          else sync();
        },
      });
      return {
        element: h('div', { className: 'ink' }, swatch, text, h('span', { 'aria-hidden': 'true' }, label)),
        /** @param {string} hex */
        set(hex) {
          swatch.value = hex.toLowerCase();
          text.value = hex;
        },
      };
    }
    const paperInput = inkInput('bg', '纸色');
    const inkInputField = inkInput('text', '字色');

    const contrastValue = h('span', { className: 'value', role: 'status' });
    const contrastFix = h(
      'button',
      {
        type: 'button',
        className: 'link',
        onclick: () => {
          const { bg, text } = /** @type {{ bg: string, text: string }} */ (colorsOf(slot()));
          // 目标略高于标准线，避免取整后恰好差一点
          const fixed = rgbToHex(fitToBackgrounds(hexToRgb(text), [hexToRgb(bg)], AA + 0.2));
          patchColors({ themeId: CUSTOM_ID, customBg: bg, customText: fixed });
        },
      },
      '调到清晰'
    );
    const contrastRow = h('div', { className: 'row contrast' }, contrastValue, contrastFix);

    const follow = toggle((on) => store.patch(patchFollow(settings(), deps.isNativeDay(), on)));
    const followNote = h('p', { className: 'note' });

    const blend = radios({
      name: 'blend',
      label: '按钮样式',
      className: 'segments',
      options: [
        { value: 'tinted', content: ['微浮雕'] },
        { value: 'flat', content: ['融入纸面'] },
      ],
      onpick: (value) =>
        store.patch({ buttonBlendMode: /** @type {'tinted' | 'flat'} */ (value) }, { transition: true }),
    });
    const blendRow = h('div', { className: 'row' }, h('span', {}, '按钮样式'), blend.element);

    const bookColors = toggle((on) => store.patch({ keepBookColors: on }, { transition: true }));
    const bookColorsRow = row('保留原书彩色', bookColors, '标题等彩色文字不统一成字色');

    // ---------- 宽度 ----------

    const widthValue = h('span', { className: 'value' });
    const ruler = createWidthRuler({
      mountGuides: (node) => host.mount(node),
      onPreview: (text) => {
        widthValue.textContent = text;
      },
      onCommit: (value, unit) =>
        store.patch({ widthMode: CUSTOM_ID, customWidthVal: value, customWidthUnit: unit }),
    });
    const widths = radios({
      name: 'width',
      label: '常用宽度',
      className: 'segments widths',
      options: WIDTH_PRESETS.map((p) => ({ value: p.id, content: [p.label], attrs: { title: p.desc } })),
      onpick: (id) =>
        store.patch({ widthMode: id, customWidthVal: parseInt(id, 10), customWidthUnit: id.endsWith('%') ? '%' : 'px' }),
    });
    const number = h('input', {
      type: 'number',
      className: 'number',
      'aria-label': '自定义宽度',
      onchange: () => {
        const { customWidthUnit, customWidthVal } = settings();
        const value = clampWidth(number.value, customWidthUnit, customWidthVal);
        number.value = String(value); // 超出范围或清空时立即显示实际采用的值
        store.patch({ widthMode: CUSTOM_ID, customWidthVal: value });
      },
    });
    const unit = radios({
      name: 'unit',
      label: '宽度单位',
      className: 'segments',
      options: [
        { value: 'px', content: ['px'] },
        { value: '%', content: ['%'] },
      ],
      onpick: (next) => {
        // 换单位时按当前窗口折算，页面实际宽度基本不变
        const { customWidthVal, customWidthUnit } = settings();
        const pixels = Math.min(toPixels(customWidthVal, customWidthUnit), availableWidth());
        const to = /** @type {'px' | '%'} */ (next);
        const value = to === '%' ? (pixels / window.innerWidth) * 100 : Math.round(pixels / 10) * 10;
        store.patch({ widthMode: CUSTOM_ID, customWidthUnit: to, customWidthVal: clampWidth(value, to) });
      },
    });
    const widthBody = h(
      'div',
      {},
      ruler.element,
      widths.element,
      h('div', { className: 'row', style: 'margin-top:10px' }, h('span', {}, '自定义'), h('div', { className: 'width-input' }, number, unit.element))
    );
    const widthNote = h('p', { className: 'note' }, '双栏模式的宽度由微信读书控制，切到上下滚动后可调整。');

    // ---------- 书友想法 ----------

    const thoughts = toggle((on) => store.patch({ scrollThoughtsEnabled: on }));
    const thoughtStatus = h('span', { className: 'value', role: 'status' });
    const retry = h('button', { type: 'button', className: 'link', onclick: deps.onRetry }, '重新加载');
    const steps = [
      h('button', { type: 'button', className: 'button', onclick: () => deps.onStep(-1) }, '上一处'),
      h('button', { type: 'button', className: 'button', onclick: () => deps.onStep(1) }, '下一处'),
    ];
    const opacity = h('input', {
      type: 'range',
      className: 'range',
      min: String(OPACITY_LIMITS.min * 100),
      max: String(OPACITY_LIMITS.max * 100),
      step: '1',
      'aria-label': '虚线浓度',
      oninput: () => store.patch({ thoughtLineOpacity: Number(opacity.value) / 100 }, { lazy: true }),
      onchange: () => store.flush(),
    });
    const opacityValue = h('span', { className: 'value' });
    const origin = createOriginPicker({ library: deps.library, onResize: () => isOpen && place() });
    const thoughtBody = h(
      'div',
      {},
      origin.element,
      h('div', { className: 'row' }, h('span', {}, '虚线浓度'), opacity, opacityValue),
      h('div', { className: 'row' }, ...steps)
    );

    // ---------- 其他 ----------

    /** @type {WeakMap<HTMLButtonElement, ReturnType<typeof setTimeout>>} */
    const feedbackTimers = new WeakMap();

    /** 点击后短暂显示结果，再恢复原来的文字；连点时重置计时避免提前跳回 @param {HTMLButtonElement} button @param {string} text */
    function feedback(button, text) {
      const original = button.dataset.label ?? (button.dataset.label = button.textContent ?? '');
      clearTimeout(feedbackTimers.get(button));
      button.textContent = text;
      feedbackTimers.set(
        button,
        setTimeout(() => {
          feedbackTimers.delete(button);
          button.textContent = original;
        }, FEEDBACK_MS)
      );
    }

    /** @param {HTMLButtonElement} button @param {string} text */
    async function copy(button, text) {
      try {
        await navigator.clipboard.writeText(text);
        feedback(button, '已复制');
      } catch {
        feedback(button, '复制失败，请检查剪贴板权限');
      }
    }

    const importText = h('textarea', {
      placeholder: '粘贴导出的设置',
      'aria-label': '粘贴导出的设置',
      maxLength: MAX_IMPORT_LENGTH,
    });
    const importError = h('p', { className: 'note', role: 'alert' });
    const importApply = h(
      'button',
      {
        type: 'button',
        className: 'button',
        onclick: () => {
          try {
            const raw = importText.value.trim();
            if (!raw || raw.length > MAX_IMPORT_LENGTH) throw new Error();
            const data = JSON.parse(raw);
            if (!data || typeof data !== 'object' || Array.isArray(data) || !('schemaVersion' in data)) {
              throw new Error();
            }
            store.replace(data);
            importText.value = '';
            importError.textContent = '';
            importBox.hidden = true;
          } catch {
            importError.textContent = '这不是导出的设置，请重新复制完整内容。';
          }
        },
      },
      '导入'
    );
    const importBox = h('div', { className: 'import', hidden: true }, importText, importApply, importError);

    const exportButton = h(
      'button',
      { type: 'button', className: 'link', onclick: () => copy(exportButton, JSON.stringify(settings())) },
      '导出设置'
    );
    const importButton = h(
      'button',
      {
        type: 'button',
        className: 'link',
        onclick: () => {
          importBox.hidden = !importBox.hidden;
          importError.textContent = '';
          if (!importBox.hidden) importText.focus();
        },
      },
      '导入设置'
    );
    /** @type {ReturnType<typeof setTimeout> | undefined} */
    let confirmTimer;
    function clearResetConfirm() {
      clearTimeout(confirmTimer);
      confirmTimer = undefined;
      resetButton.removeAttribute('data-strong');
      resetButton.textContent = '恢复默认';
    }
    const resetButton = h(
      'button',
      {
        type: 'button',
        className: 'link',
        onclick: () => {
          const confirming = resetButton.hasAttribute('data-strong');
          clearTimeout(confirmTimer);
          if (confirming) {
            clearResetConfirm();
            store.replace(DEFAULTS);
          } else {
            resetButton.setAttribute('data-strong', '');
            resetButton.textContent = '再点一次，恢复默认';
            confirmTimer = setTimeout(clearResetConfirm, CONFIRM_MS);
          }
        },
      },
      '恢复默认'
    );
    const diagnosticsButton = h(
      'button',
      { type: 'button', className: 'link', onclick: () => copy(diagnosticsButton, deps.getDiagnostics()) },
      '复制诊断信息'
    );

    // ---------- 组装 ----------

    const element = h(
      'div',
      {
        className: 'panel',
        role: 'dialog',
        'aria-modal': 'true',
        'aria-label': '阅读样式',
        tabIndex: -1,
        onkeydown: (/** @type {KeyboardEvent} */ event) => trapFocus(element, event, host.activeElement),
      },
      h(
        'div',
        { className: 'head' },
        h('h2', {}, '阅读样式'),
        h('button', { type: 'button', className: 'close', title: '关闭（Esc）', 'aria-label': '关闭', onclick: () => close() }, '×')
      ),
      papers.element,
      h(
        'section',
        {},
        h('div', { className: 'inks' }, paperInput.element, inkInputField.element),
        contrastRow,
        h('label', { className: 'row' }, h('span', {}, h('span', {}, '日夜分开配色'), followNote), follow),
        blendRow,
        bookColorsRow
      ),
      h('section', {}, h('div', { className: 'row' }, h('span', { className: 'label' }, '页面宽度'), widthValue), widthBody, widthNote),
      h(
        'section',
        {},
        h('div', { className: 'row' }, h('label', { className: 'label', htmlFor: 'wrp-thoughts' }, '书友想法'), h('span', { className: 'value', style: 'flex:1' }, thoughtStatus, ' ', retry), Object.assign(thoughts, { id: 'wrp-thoughts' })),
        thoughtBody
      ),
      h(
        'details',
        { ontoggle: () => place() },
        h('summary', {}, '快捷键与备份'),
        h('dl', { className: 'keys' }, ...SHORTCUT_LABELS.flatMap(([keys, text]) => [h('dt', {}, h('kbd', {}, keys)), h('dd', {}, text)])),
        h('div', { className: 'links' }, exportButton, importButton, resetButton, diagnosticsButton),
        importBox
      )
    );
    const backdrop = createBackdrop(() => close());
    let isOpen = false;
    let lastIconSignature = '';

    function syncColors() {
      const s = settings();
      const isDay = deps.isNativeDay();
      const current = slot();
      const colors = colorsOf(current);
      const isNative = current.themeId === NATIVE_ID;

      papers.set(current.themeId);
      const iconSig = s.followDayNight ? `${s.day.themeId}|${s.night.themeId}` : 'off';
      if (iconSig !== lastIconSignature) {
        lastIconSignature = iconSig;
        for (const label of papers.labels) {
          // 日夜分开时，在两张纸上分别标出太阳和月亮；未变化时跳过 SVG 销毁重建
          label.querySelectorAll('svg').forEach((svg) => svg.remove());
          if (!s.followDayNight) continue;
          const id = label.dataset.paper;
          if (id === s.day.themeId) label.append(icon(ICONS.sun, '0 0 16 16'));
          if (id === s.night.themeId) label.append(icon(ICONS.moon, '0 0 16 16'));
        }
      }

      paperInput.set(colors?.bg ?? current.customBg);
      inkInputField.set(colors?.text ?? current.customText);
      contrastRow.hidden = !colors;
      if (colors) {
        const ratio = contrast(hexToRgb(colors.bg), hexToRgb(colors.text));
        const verdict = ratio >= AA ? '清晰' : ratio >= 3 ? '偏淡' : '很难看清';
        contrastValue.replaceChildren('对比度 ', h('b', {}, ratio.toFixed(1)), `，${verdict}`);
        contrastFix.hidden = ratio >= AA;
      }

      follow.checked = s.followDayNight;
      followNote.textContent = s.followDayNight
        ? `跟随微信读书的日夜按钮，现在是${isDay ? '日间' : '夜间'}`
        : '日间和夜间用同一套';

      blend.set(s.buttonBlendMode);
      blendRow.hidden = isNative;
      bookColors.checked = s.keepBookColors;
      bookColorsRow.hidden = isNative; // 「原生默认」本来就是原书颜色
    }

    function syncWidth() {
      const s = settings();
      const horizontal = deps.isHorizontal();
      widthBody.hidden = horizontal;
      widthNote.hidden = !horizontal;
      widthValue.hidden = horizontal;

      const css = widthCss(s);
      const value = parseInt(css, 10);
      const activeUnit = css.endsWith('%') ? '%' : 'px';
      const clipped = toPixels(value, activeUnit) > availableWidth();
      widthValue.textContent = clipped ? `窗口最多容纳 ${availableWidth()}px` : css;
      ruler.set(value, activeUnit);
      widths.set(s.widthMode);
      WIDTH_PRESETS.forEach((p, i) => {
        widths.labels[i].toggleAttribute('data-clipped', !p.id.endsWith('%') && parseInt(p.id, 10) > availableWidth());
      });
      number.value = String(value);
      unit.set(activeUnit);
    }

    function syncThoughts() {
      const s = settings();
      const status = deps.getThoughts();
      const { phase, count } = status;
      // 双栏模式下的普通书由微信读书自己显示想法，脚本只管导入的书
      const paged = deps.isHorizontal();
      const native = paged && !deps.isImported();
      const scope = paged ? '本页' : '本章';
      const texts = {
        off: '',
        waiting: '',
        loading: '正在加载',
        // 没有匹配上时，原因写在「对应书目」下面
        ready: count ? `${scope} ${count} 处` : status.origin?.kind === 'none' ? '' : `${scope}还没有想法`,
        failed: '加载失败',
      };
      thoughts.checked = s.scrollThoughtsEnabled;
      thoughts.hidden = native;
      thoughtStatus.textContent = native ? '双栏模式由微信读书提供' : texts[phase];
      retry.hidden = native || phase !== 'failed';
      thoughtBody.hidden = native || !s.scrollThoughtsEnabled;
      origin.sync(status);
      for (const button of steps) button.disabled = !(phase === 'ready' && count);
      opacity.value = String(Math.round(s.thoughtLineOpacity * 100));
      opacityValue.textContent = `${Math.round(s.thoughtLineOpacity * 100)}%`;
    }

    /** @param {Set<string>} [changed] */
    function sync(changed) {
      if (!isOpen) return;
      host.setNativeMode(deps.isNativeDay());
      if (touches(changed, COLOR_KEYS)) syncColors();
      if (touches(changed, WIDTH_KEYS)) syncWidth();
      if (touches(changed, THOUGHT_KEYS)) syncThoughts();
    }

    /** 面板右下角对准入口按钮，并始终完整留在窗口内 */
    function place() {
      const button = anchor.getBoundingClientRect();
      const right = window.innerWidth - button.left + MARGIN;
      const bottom = window.innerHeight - button.bottom;
      const clamp = (/** @type {number} */ v, /** @type {number} */ size, /** @type {number} */ total) =>
        Math.max(MARGIN, Math.min(v, total - size - MARGIN));
      element.style.right = `${clamp(right, element.offsetWidth, window.innerWidth)}px`;
      element.style.bottom = `${clamp(bottom, element.offsetHeight, window.innerHeight)}px`;
    }

    function open() {
      if (isOpen) return;
      isOpen = true;
      host.mount(backdrop);
      host.mount(element);
      sync();
      place();
      element.setAttribute('data-open', '');
      element.focus({ preventScroll: true });
      deps.onToggle(true);
    }

    function close() {
      if (!isOpen) return false;
      const hadFocus = element.contains(host.activeElement);
      isOpen = false;
      clearResetConfirm();
      origin.reset();
      importBox.hidden = true;
      importText.value = '';
      importError.textContent = '';
      ruler.hideGuides();
      element.remove();
      backdrop.remove();
      deps.onToggle(false);
      if (hadFocus) anchor.focus({ preventScroll: true });
      return true;
    }

    return {
      open,
      close,
      toggle: () => (isOpen ? close() : open()),
      sync,
      syncThoughts: () => isOpen && syncThoughts(),
      /** 窗口尺寸变化后调用 */
      resized() {
        if (!isOpen) return;
        syncWidth();
        place();
      },
      get isOpen() { return isOpen; },
    };
  }

  const ROOT_ATTRS = ['data-wrp-theme', 'data-wrp-invert-icons', 'data-wrp-mode'];
  const RESIZE_SETTLE_MS = 160;

  /** @returns {IDBFactory | null} */
  function safeIndexedDB() {
    try {
      return window.indexedDB ?? null;
    } catch {
      return null;
    }
  }

  /** @returns {Storage | null} 隐私模式等情况下访问 localStorage 本身就会抛错 */
  function safeStorage() {
    try {
      return window.localStorage;
    } catch {
      return null;
    }
  }

  /** @param {string} version */
  function startApp(version) {
    const storage = safeStorage();
    const store = createSettingsStore(storage);
    const imported = createImportedThoughts({
      library: createLibrary(),
      bindings: createBindings(storage),
      vault: createVault(safeIndexedDB()),
    });
    /** @type {Record<string, number>} */
    const perf = {};
    /** @type {Map<import('./reader/registry.js').ReaderVm, ThoughtsController>} */
    const controllers = new Map();
    /** 每个滚动阅读器的收尾动作 @type {Map<import('./reader/registry.js').ReaderVm, () => void>} */
    const cleanups = new Map();

    // ---------- 阅读器 ----------

    const webpack = createWebpackBridge((VueCtor) => registry.hookVue(VueCtor));
    const registry = createReaderRegistry({
      onVue: (VueCtor) => webpack.acceptVue(VueCtor),
      onAdd(vm) {
        syncMode();
        if (!isScrollReader(vm)) return;
        const blend = () => vm.$nextTick(() => vm.$el && blendNeutralBlocks(vm.$el));
        cleanups.set(vm, vm.$watch('renderContentsVersion', blend, { immediate: true }));
        if (!isPdfBook(vm)) controllers.set(vm, new ThoughtsController(vm, thoughtDeps));
      },
      onRemove(vm) {
        cleanups.get(vm)?.();
        cleanups.delete(vm);
        controllers.get(vm)?.dispose();
        controllers.delete(vm);
      },
    });
    const relayout = createRelayout(registry.scrollReaders);
    const appearance = createAppearance({
      getSettings: store.get,
      repaint: registry.repaint,
    });

    // 实时集合，读取长度几乎没有开销
    const horizontalReaders = document.getElementsByClassName(SEL.horizontalClass);
    const isHorizontal = () => horizontalReaders.length > 0;
    const syncMode = () => setRootAttr('data-wrp-mode', isHorizontal() ? 'horizontal' : 'scroll');

    // ---------- 界面 ----------

    const host = createUiHost(onKeydown);
    const drawer = createDrawer(host);
    const button = createEntryButton({ onClick: () => getPanel().toggle(), isHorizontal });
    /** 双栏模式下读导入的书时使用。普通书的双栏模式由微信读书自己显示想法 @type {PagedThoughtsController | null} */
    let paged = null;
    const activeControllers = () => (paged ? [paged] : [...controllers.values()]);
    const thoughtStatus = () => activeControllers().at(-1)?.status ?? { phase: /** @type {const} */ ('waiting'), count: 0, origin: null };

    /** 正在读的导入书 */
    function currentImport() {
      const vm = paged ? registry.horizontalReader() : [...controllers.keys()].at(-1);
      return (paged || vm) && isImportedBook(vm) ? { id: bookIdOf(vm), ...readBookMeta(vm) } : null;
    }

    function syncPaged() {
      const vm = registry.horizontalReader();
      const wanted = Boolean(route.bookKey) && isHorizontal() && isImportedBook(vm) && !isPdfBook(vm);
      if (wanted === Boolean(paged)) return;
      paged?.dispose();
      paged = wanted ? new PagedThoughtsController(registry.horizontalReader, thoughtDeps) : null;
      if (!paged) button.setCount(0);
      panel?.syncThoughts();
    }

    function syncHostTheme() {
      host.setNativeMode(isNativeDay());
      host.setThemeDark(appearance.palette ? appearance.palette.isDark : !isNativeDay());
    }

    /** @type {import('./thoughts/controller.js').ControllerDeps} */
    const thoughtDeps = {
      api: createThoughtsApi(webpack),
      imported,
      webpack,
      perf,
      isEnabled: () => store.get().scrollThoughtsEnabled,
      onStatus({ phase, count }) {
        button.setCount(phase === 'ready' ? count : 0);
        panel?.syncThoughts();
      },
      showDrawer: (data) => {
        syncHostTheme();
        drawer.show(data);
      },
      closeDrawer: drawer.close,
    };

    /** 诊断信息会被贴到公开的 Issue 里，不写入书名 */
    function thoughtDiagnostics() {
      const { phase, count, origin } = thoughtStatus();
      if (!origin) return { phase, count };
      const { kind } = origin;
      return {
        phase,
        count,
        imported: { kind, ...('reason' in origin && { reason: origin.reason }), ...imported.diagnostics(), ...(paged && { page: paged.diagnostics() }) },
      };
    }

    /** @param {1 | -1} direction */
    function step(direction) {
      for (const controller of activeControllers()) controller.step(direction);
    }

    /** 首次打开时才创建，不占用页面启动时间 @type {ReturnType<typeof createPanel> | null} */
    let panel = null;
    const getPanel = () =>
      (panel ??= createPanel({
        host,
        store,
        anchor: button.element,
        isNativeDay,
        isHorizontal,
        getThoughts: thoughtStatus,
        isImported: () => isImportedBook(registry.horizontalReader()),
        onStep: step,
        onRetry: () => activeControllers().forEach((c) => c.load({ fresh: true })),
        library: {
          suggest: () => cleanTitle(currentImport()?.title ?? ''),
          search: imported.search,
          choose(choice) {
            const book = currentImport();
            if (!book) return;
            imported.choose(book.id, choice);
            activeControllers().forEach((c) => c.load({ fresh: true }));
          },
        },
        getDiagnostics: () => `\`\`\`json\n${JSON.stringify(diagnose(), null, 2)}\n\`\`\``,
        onToggle: (open) => {
          if (open) syncHostTheme();
          button.setExpanded(open);
        },
      }));

    /** @param {KeyboardEvent} event */
    function onKeydown(event) {
      if (!route.bookKey) return;
      const action = matchShortcut(event);
      if (!action) return;
      if (action === 'escape') {
        if (panel?.close() || drawer.close()) event.preventDefault();
        return;
      }
      event.preventDefault();
      if (action === 'panel') getPanel().toggle();
      else if (action === 'open') activeControllers().forEach((c) => c.openActive());
      else step(action === 'next' ? 1 : -1);
    }

    // ---------- 设置变化 → 页面变化 ----------

    /** 连续拖动取色器或滑块时，将同一帧内的多次 OKLCH 计算、根变量写入与面板同步合并为一次 */
    /** @type {Set<string>} */
    const dirtyLazyKeys = new Set();
    const flushLazyUi = perFrame(() => {
      if (!route.bookKey) {
        dirtyLazyKeys.clear();
        return;
      }
      const keys = new Set(dirtyLazyKeys);
      dirtyLazyKeys.clear();
      appearance.refresh();
      syncHostTheme();
      panel?.sync(keys);
    });

    store.subscribe((changed, settings, { transition, lazy }) => {
      if (!route.bookKey) return;
      const pageWidth = widthCss(settings);
      if (changed.has('scrollThoughtsEnabled')) activeControllers().forEach((c) => c.enabledChanged());
      if (pageWidth !== lastWidth) {
        applyWidth();
        relayout.request();
      }
      if (lazy && !transition) {
        for (const k of changed) dirtyLazyKeys.add(k);
        flushLazyUi.schedule();
        return;
      }
      flushLazyUi.cancel();
      for (const k of dirtyLazyKeys) changed.add(k);
      dirtyLazyKeys.clear();
      appearance.refresh({ transition });
      syncHostTheme();
      panel?.sync(changed);
    });

    let lastWidth = '';
    function applyWidth() {
      lastWidth = widthCss(store.get());
      setRootVar('scroll-width', lastWidth);
    }

    // ---------- 页面生命周期 ----------

    let domReady = false;
    const style = h('style', { id: 'wrp-style', textContent: siteCss });
    /** @type {CSSStyleSheet | null} 仅在严格 CSP 拦截无 nonce 的 <style> 时作为兜底启用 */
    let fallbackSheet = null;

    const checkDom = perFrame(() => {
      if (!route.bookKey) return;
      mountStyle();
      syncMode();
      button.mount();
      registry.refresh();
      syncPaged();
    });

    const dayNightObserver = new MutationObserver(() => {
      appearance.refresh();
      syncHostTheme();
      panel?.sync();
    });
    const headObserver = new MutationObserver(() => {
      if (route.bookKey && !style.isConnected) checkDom.schedule();
    });
    const treeObserver = new MutationObserver((records) => {
      if (!checkDom.pending && affectsShell(records)) checkDom.schedule();
    });

    /** @param {NodeList} nodes */
    const hasShell = (nodes) => {
      for (const node of nodes) {
        if (!(node instanceof Element)) continue;
        if (node.matches(SEL.shell) || (node.firstElementChild && node.querySelector(SEL.shell))) return true;
      }
      return false;
    };

    /** @param {Node} target */
    const isOwnSubtree = (target) =>
      target instanceof Element && Boolean(target.closest('.wrp-thoughts, #wrp-ui'));

    /** 只有阅读器外壳变化时才需要重新检查；脚本自身划线热区等内部变化直接忽略 @param {MutationRecord[]} records */
    function affectsShell(records) {
      const external = records.filter((r) => !isOwnSubtree(r.target));
      if (!external.length) return false;
      if (!style.isConnected || !button.isMounted || !registry.size) return true;
      return external.some((r) => hasShell(r.addedNodes) || hasShell(r.removedNodes));
    }

    function mountStyle() {
      if (!style.isConnected) {
        const nonce = detectNonce();
        if (nonce) style.setAttribute('nonce', nonce);
        (document.head ?? document.documentElement).append(style);
      }
      // 若严格 CSP 阻止了内联 <style> 解析（style.sheet 为 null），降级采用 Constructable Stylesheet
      if (!style.sheet && 'adoptedStyleSheets' in document) {
        fallbackSheet ??= compileSheet(siteCss);
        if (fallbackSheet && !document.adoptedStyleSheets.includes(fallbackSheet)) {
          document.adoptedStyleSheets = [...document.adoptedStyleSheets, fallbackSheet];
        }
      }
    }

    function enterReader() {
      mountStyle();
      applyWidth();
      syncMode();
      appearance.start();
      appearance.refresh();
      syncHostTheme();
      if (!domReady) return;
      if (!webpack.ready) webpack.probe();
      if (document.head) headObserver.observe(document.head, { childList: true });
      dayNightObserver.observe(document.body, { attributes: true, attributeFilter: ['class'] });
      treeObserver.observe(document.body, { childList: true, subtree: true });
      registry.scan();
      button.mount();
      checkDom.schedule();
    }

    function leaveReader() {
      headObserver.disconnect();
      dayNightObserver.disconnect();
      treeObserver.disconnect();
      flushLazyUi.cancel();
      dirtyLazyKeys.clear();
      checkDom.cancel();
      relayout.cancel();
      panel?.close();
      drawer.close();
      paged?.dispose();
      paged = null;
      registry.clear();
      button.remove();
      button.setCount(0);
      host.remove();
      appearance.clear();
      clearRoot(ROOT_ATTRS);
      if (fallbackSheet && 'adoptedStyleSheets' in document) {
        document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => s !== fallbackSheet);
      }
      store.flush();
    }

    const route = watchRoute({
      onChange(bookKey) {
        leaveReader();
        if (bookKey) enterReader();
      },
      onSameBook: checkDom.schedule,
    });

    /** @param {() => void} task 出错时只影响脚本自身，不影响站点 */
    const guarded = (task) => () => {
      try {
        task();
      } catch (error) {
        report('lifecycle', error);
      }
    };

    guarded(installCanvasHook)();
    guarded(webpack.install)();

    // 在 <html> 出现后立即上色，避免先闪一下白底；<body> 出现后再按日夜校正一次
    const paintEarly = guarded(() => {
      if (route.bookKey && !domReady) enterReader();
    });
    if (document.documentElement) paintEarly();
    if (!document.body) {
      const early = new MutationObserver(() => {
        if (!document.body) return;
        early.disconnect();
        paintEarly();
      });
      early.observe(document, { childList: true, subtree: true });
    }

    const onDomReady = guarded(() => {
      domReady = true;
      // 即使当前在书架页也先取得运行时，之后站内进书可以无缝挂载
      if (!webpack.ready) webpack.probe();
      if (route.bookKey) enterReader();
    });
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', onDomReady, { once: true });
    else onDomReady();

    window.addEventListener('keydown', onKeydown);
    window.addEventListener('pagehide', store.flush);
    window.addEventListener('storage', (event) => {
      if (event.key === STORAGE_KEY) store.acceptExternal(event.newValue);
    });

    /** @type {ReturnType<typeof setTimeout> | undefined} */
    let resizeTimer;
    window.addEventListener('resize', () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        panel?.resized();
        if (route.bookKey && !isHorizontal()) relayout.syncResize();
      }, RESIZE_SETTLE_MS);
    });

    // ---------- 诊断 ----------

    /** 各项站点依赖是否就位。不含书名、账号等个人信息 */
    function diagnose() {
      const s = store.get();
      return {
        version,
        browser: navigator.userAgent,
        window: `${window.innerWidth}×${window.innerHeight} @${window.devicePixelRatio}`,
        route: route.bookKey ? 'reader' : 'other',
        mode: route.bookKey ? (isHorizontal() ? 'horizontal' : 'scroll') : null,
        nativeMode: isNativeDay() ? 'day' : 'night',
        site: {
          canvas: canvasHookState(),
          ink: appearance.inkDiagnostics(),
          webpackRuntime: webpack.runtimeFound,
          vue: webpack.vueFound,
          readers: registry.size,
          controlsBar: button.isMounted,
          reviewModule: Boolean(webpack.reviewModule),
          nativePanel: Boolean(webpack.panel),
        },
        thoughts: thoughtDiagnostics(),
        settings: s,
        perf,
        errors: recentErrors(),
      };
    }

    return Object.freeze({
      version,
      get status() { return diagnose(); },
      openSettings: () => getPanel().open(),
    });
  }

  const GLOBAL = '__wrStyleThoughtsEnhancer';
  const w = /** @type {any} */ (window);

  // 同时装了两份脚本时只运行先加载的那份
  if (!w[GLOBAL]) w[GLOBAL] = startApp('3.6.0');

})();
