import { report } from '../util/log.js';

/**
 * 导入的书对应书城里的哪一本。只保存在本机，自动匹配的结果也记下来，下次打开不必重新查找。
 *
 * @typedef {import('./library.js').Book} Book
 * @typedef {(Book & { manual?: boolean, volumes?: Book[], off?: undefined }) | { off: true }} Binding
 *   off 表示读者选择不显示这本书的想法；volumes 是分卷出版时的其他几本
 */

const STORAGE_KEY = 'wr_style_thoughts_books_v1';
const CAPACITY = 200;
const MAX_TEXT = 120;

/** @param {any} raw @returns {Book | null} */
function toBook(raw) {
  if (typeof raw?.id !== 'string' || !/^[\w-]{1,128}$/.test(raw.id)) return null;
  const text = (/** @type {unknown} */ v) => (typeof v === 'string' ? v.slice(0, MAX_TEXT) : '');
  return { id: raw.id, title: text(raw.title), author: text(raw.author) };
}

/** @param {any} raw @returns {Binding | null} */
function sanitize(raw) {
  if (raw?.off === true) return { off: true };
  const book = toBook(raw);
  if (!book) return null;
  const volumes = /** @type {Book[]} */ (Array.isArray(raw.volumes) ? raw.volumes.map(toBook).filter(Boolean) : []);
  return { ...book, manual: raw.manual === true, ...(volumes.length && { volumes }) };
}

/** @param {Storage | null} storage */
export function createBindings(storage) {
  /** 每次都重新读取，多个标签页之间不会互相覆盖 @returns {Map<string, any>} */
  function load() {
    try {
      const entries = JSON.parse(storage?.getItem(STORAGE_KEY) || '[]');
      return new Map(Array.isArray(entries) ? entries.filter((e) => Array.isArray(e) && typeof e[0] === 'string') : []);
    } catch (error) {
      report('bindings.load', error);
      return new Map();
    }
  }

  /** 写不进存储时，至少在本次访问内有效 @type {Map<string, Binding | null>} */
  const session = new Map();

  return {
    /** @param {string} bookId @returns {Binding | null} */
    get(bookId) {
      return sanitize(load().get(bookId)) ?? session.get(bookId) ?? null;
    },
    /** @param {string} bookId @param {Binding | null} binding 传 null 恢复自动匹配 */
    set(bookId, binding) {
      const clean = binding && sanitize(binding);
      session.delete(bookId);
      const entries = load();
      entries.delete(bookId);
      if (clean) entries.set(bookId, clean);
      try {
        if (!storage) throw new Error('存储不可用');
        storage.setItem(STORAGE_KEY, JSON.stringify([...entries].slice(-CAPACITY)));
      } catch (error) {
        report('bindings.save', error);
        session.set(bookId, clean);
      }
    },
  };
}
