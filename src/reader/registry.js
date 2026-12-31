import { READER_COMPONENT, SEL } from '../site.js';
import { report } from '../util/log.js';

/** 站点的 Vue 实例没有类型信息，只在这里说明脚本会用到哪些成员 */
/**
 * @typedef {any} ReaderVm
 * 滚动阅读器：bookId、currentChapter、chapterContentState、renderContentsVersion、
 *   drawSomeTexts、clearDrawTexts、findObjsInOffsetRange、getRectsByContentObjs、
 *   resizeToReCollect、computeProgressData、scrollTo、highLightObjs、clearHighLight 等
 * 双栏阅读器：draw、handleClickRange
 */

/** @param {ReaderVm} vm */
export function isScrollReader(vm) {
  return Boolean(
    vm &&
      !vm._isDestroyed &&
      vm.$options?.name === READER_COMPONENT &&
      typeof vm.drawSomeTexts === 'function' &&
      typeof vm.findObjsInOffsetRange === 'function'
  );
}

/** @param {ReaderVm} vm */
export function isHorizontalReader(vm) {
  return Boolean(
    vm && !vm._isDestroyed && typeof vm.draw === 'function' && typeof vm.handleClickRange === 'function'
  );
}

/**
 * 登记页面上的阅读器实例。
 * @param {{ onAdd(vm: ReaderVm): void, onRemove(vm: ReaderVm): void, onVue(ctor: any): void }} handlers
 */
export function createReaderRegistry({ onAdd, onRemove, onVue }) {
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

/** @typedef {ReturnType<typeof createReaderRegistry>} ReaderRegistry */
