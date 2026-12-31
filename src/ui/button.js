import { SEL } from '../site.js';
import { h, icon, ICONS } from './dom.js';

const LABEL = '阅读样式';

/**
 * 右侧按钮栏里的入口按钮，沿用站点的按钮类名，外观与悬停效果和原生按钮一致。
 * @param {{ onClick(): void, isHorizontal(): boolean }} options
 */
export function createEntryButton({ onClick, isHorizontal }) {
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
