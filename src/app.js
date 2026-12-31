import { createAppearance, isNativeDay } from './appearance.js';
import { createBindings } from './match/bindings.js';
import { createImportedThoughts } from './match/imported.js';
import { createLibrary } from './match/library.js';
import { cleanTitle } from './match/title.js';
import { createVault } from './match/vault.js';
import { canvasHookState, installCanvasHook } from './reader/canvas-hook.js';
import { blendNeutralBlocks } from './reader/decorations.js';
import { bookIdOf, isImportedBook, isPdfBook, readBookMeta } from './reader/book-meta.js';
import { createReaderRegistry, isScrollReader } from './reader/registry.js';
import { createRelayout } from './reader/relayout.js';
import { watchRoute } from './reader/route.js';
import { createWebpackBridge } from './reader/webpack.js';
import { widthCss } from './settings/schema.js';
import { createSettingsStore, STORAGE_KEY } from './settings/store.js';
import { SEL } from './site.js';
import siteCss from './styles/site.css';
import { createThoughtsApi } from './thoughts/api.js';
import { ThoughtsController } from './thoughts/controller.js';
import { PagedThoughtsController } from './thoughts/paged-controller.js';
import { createEntryButton } from './ui/button.js';
import { createDrawer } from './ui/drawer.js';
import { h } from './ui/dom.js';
import { createUiHost } from './ui/host.js';
import { createPanel } from './ui/panel.js';
import { matchShortcut } from './ui/shortcuts.js';
import { perFrame } from './util/async.js';
import { recentErrors, report } from './util/log.js';
import { clearRoot, setRootAttr, setRootVar } from './util/root-vars.js';
import { compileSheet, detectNonce } from './util/stylesheet.js';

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
export function startApp(version) {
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
