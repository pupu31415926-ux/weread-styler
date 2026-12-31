import { API, STORE } from '../site.js';
import { withTimeout } from '../util/async.js';
import { report } from '../util/log.js';

/** @typedef {import('../reader/registry.js').ReaderVm} ReaderVm */

export const LIST_TIMEOUT_MS = 12000;
export const REVIEWS_TIMEOUT_MS = 15000;
const PAGE_SIZE = 30;
const SAFE_ID = /^[\w-]{1,128}$/;

/** @param {unknown} id @param {string} label */
export function assertSafeId(id, label) {
  const s = typeof id === 'number' && Number.isFinite(id) ? String(id) : typeof id === 'string' ? id : '';
  if (!SAFE_ID.test(s)) throw new Error(`Invalid ${label}`);
  return s;
}

/**
 * 接口可能以 HTTP 200 携带 errCode 或网关 HTML 登录页返回失败，不能当作「没有想法」处理。
 * @param {Response} response
 */
export async function payload(response) {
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
  if (store._actions?.[STORE.syncUnderlines]) return true;
  webpack.resolveNow('review');
  if (!webpack.reviewModule) return false;
  try {
    const preserveState = Boolean(store.state?.[STORE.module]?.bookUnderline?.listByChapter);
    store.registerModule(STORE.module, webpack.reviewModule(), { preserveState });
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
export function createThoughtsApi(webpack) {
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
        await withTimeout(vm.$store.dispatch(STORE.syncUnderlines, { bookId, chapterUid }), LIST_TIMEOUT_MS, controller);
        list = vm.$store.state[STORE.module]?.bookUnderline?.listByChapter?.[chapterUid];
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
        const request = vm.$store.dispatch(STORE.syncReviews, { bookId, chapterUid, range });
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
          reviews: [{ range, maxIdx: 0, count: PAGE_SIZE, synckey: 0 }],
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
      if (!vm.hasLogin || !store?._actions?.[STORE.syncUserThoughts]) return;
      Promise.resolve()
        .then(() => store.dispatch(STORE.syncUserThoughts, { bookId: vm.bookId }))
        .catch((error) => report('api.syncMine', error));
    },

    /** @param {ReaderVm} vm @returns {any[]} */
    mine: (vm) => vm.$store?.state?.[STORE.module]?.userThoughts?.list ?? [],
  };
}

/** @typedef {ReturnType<typeof createThoughtsApi>} ThoughtsApi */
