import { FINGERPRINT, STORE } from '../site.js';
import { whenIdle } from '../util/async.js';
import { disguise } from '../util/disguise.js';
import { report } from '../util/log.js';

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
export function isVueConstructor(fn) {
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
        typeof probe.actions?.[STORE.syncUnderlines] === 'function' &&
        typeof probe.actions?.[STORE.syncReviews] === 'function'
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
export function createWebpackBridge(onVue) {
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
        source.includes(STORE.syncUnderlines) &&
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

/** @typedef {ReturnType<typeof createWebpackBridge>} WebpackBridge */
