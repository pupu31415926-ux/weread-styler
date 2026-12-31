import { SEL } from '../site.js';
import { report } from '../util/log.js';

/** @typedef {import('../reader/registry.js').ReaderVm} ReaderVm */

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
export function mountNativePanel(vm, options, { onHide }) {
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
