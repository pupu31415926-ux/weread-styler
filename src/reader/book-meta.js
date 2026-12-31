import { SEL } from '../site.js';
import { bookIdFromPath } from './book-id.js';

/** @typedef {import('./registry.js').ReaderVm} ReaderVm */

/** 往上最多找几层父组件 */
const MAX_DEPTH = 6;

/**
 * 可能带有书籍信息的地方，由近及远：阅读器组件自身、各层父组件、Vuex 的 reader 模块。
 * 双栏模式里负责绘制的组件上未必有这些信息。
 * @param {ReaderVm | null | undefined} vm @returns {any[]}
 */
function sourcesOf(vm) {
  /** @type {any[]} */
  const sources = [];
  for (let node = vm; node && sources.length <= MAX_DEPTH; node = node.$parent) sources.push(node);
  const store = vm?.$store?.state?.reader;
  if (store) sources.push(store);
  return sources;
}

/** @param {any} source @returns {string} */
const idIn = (source) => String(source?.bookId || source?.bookInfo?.bookId || '');

/** 组件自身没有时先看网址：它一定对应当前这本书，而外层组件可能还留着上一本的 @param {ReaderVm | null | undefined} vm */
export function bookIdOf(vm) {
  const own = idIn(vm) || bookIdFromPath(location.pathname);
  return own || sourcesOf(vm).map(idIn).find(Boolean) || '';
}

/** 与当前这本书有关的信息来源，排除还留着别的书的 @param {ReaderVm | null | undefined} vm */
function sourcesOfBook(vm) {
  const id = bookIdOf(vm);
  return sourcesOf(vm).filter((source) => !idIn(source) || idIn(source) === id);
}

/** 自己导入的书 @param {ReaderVm | null | undefined} vm */
export const isImportedBook = (vm) =>
  /^CB_/i.test(bookIdOf(vm)) || sourcesOfBook(vm).some((s) => s.isPrivateUploadBook || s.bookInfo?.isPrivateUploadBook);

/** PDF 的正文是图片，没有文字可以匹配 @param {ReaderVm | null | undefined} vm */
export const isPdfBook = (vm) => sourcesOfBook(vm).some((s) => s.isPDFBookType || s.bookInfo?.format === 'pdf');

/** 双栏模式里左页所在的章节；取不到时为 null @param {ReaderVm | null | undefined} vm @returns {string | number | null} */
export function chapterUidOf(vm) {
  for (const source of sourcesOfBook(vm)) {
    // 导入的书章节号可能从 0 开始；currentChapterUid 为 0 则表示还没有章节
    const uid = source.currentChapter?.chapterUid ?? (source.currentChapterUid || null);
    if (uid !== null && uid !== '') return uid;
  }
  return null;
}

/**
 * 当前这本书的书名、作者与章节标题。组件上没有时，依次从顶栏和标签页标题里取，标题格式为「书名 - 章节 - 作者 - 微信读书」。
 * @param {ReaderVm | null | undefined} vm
 */
export function readBookMeta(vm) {
  const id = bookIdOf(vm);
  const info = sourcesOf(vm).map((s) => s.bookInfo).find((i) => i?.title && (!i.bookId || String(i.bookId) === id));
  const parts = document.title.split(' - ').map((part) => part.trim());
  const isBookTitle = parts.length >= 3 && parts.at(-1) === '微信读书';
  const title = info?.title || document.querySelector(SEL.bookTitle)?.textContent?.trim() || (isBookTitle ? parts[0] : '');
  const author = info?.author || (isBookTitle && parts.length >= 4 ? parts.at(-2) : '');
  const chapter = sourcesOfBook(vm).map((s) => s.currentChapter?.title).find(Boolean) || (isBookTitle && parts.length >= 4 ? parts.slice(1, -2).join(' - ') : '');
  return { title: String(title ?? ''), author: String(author ?? ''), chapterTitle: String(chapter ?? '') };
}
