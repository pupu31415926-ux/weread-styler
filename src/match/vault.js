import { report } from '../util/log.js';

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
export function createVault(factory) {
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

/** @typedef {ReturnType<typeof createVault>} Vault */
