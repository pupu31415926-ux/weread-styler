import { ROUTE } from '../site.js';
import { disguise } from '../util/disguise.js';
import { report } from '../util/log.js';

/**
 * 阅读页路径形如 /web/reader/<书籍>k<章节>，换章只改变 k 之后的部分。
 * 书籍与章节段由十六进制字符组成，较长的编号还会用字母 g 分段（如 c3c323c0813ab7d85g013e27），两段之间用 k 隔开；
 * 限定字符范围可防止含字母 k 的非标准公众号或私传标识被误截断成同一本书。
 * 返回去掉章节后的路径作为书籍标识；不在阅读页时返回空串。
 * @param {string} pathname
 */
export function readerBookKey(pathname) {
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
export function watchRoute({ onChange, onSameBook }) {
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
