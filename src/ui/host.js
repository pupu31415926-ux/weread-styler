import css from '../styles/panel.css';
import { compileSheet, detectNonce } from '../util/stylesheet.js';
import { h } from './dom.js';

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
export function createUiHost(onKeydown) {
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

/** @typedef {ReturnType<typeof createUiHost>} UiHost */
