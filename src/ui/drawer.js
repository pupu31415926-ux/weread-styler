import { createBackdrop, h } from './dom.js';
import { trapFocus } from './focus.js';

const EXCERPT_LIMIT = 90;

/** 划线常从标点后一个字开始，也可能把前一句的标点带进来 @param {string} text */
function toExcerpt(text) {
  const trimmed = text.trim().replace(/^[，。、；：！？”’」』）]+/, '');
  return trimmed.length > EXCERPT_LIMIT ? `${trimmed.slice(0, EXCERPT_LIMIT)}…` : trimmed;
}

/** 取不到原生面板时使用的想法浮层 @param {import('./host.js').UiHost} host */
export function createDrawer(host) {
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
