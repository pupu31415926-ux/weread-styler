import { h } from './dom.js';

/**
 * 「对应书目」：读自己导入的书时出现，说明想法来自书城里的哪一本，并可以更换。
 *
 * @typedef {import('../match/library.js').Book} Book
 * @typedef {import('../thoughts/controller.js').ThoughtStatus} ThoughtStatus
 * @typedef {{
 *   suggest(): string,
 *   search(keyword: string, signal: AbortSignal): Promise<Book[]>,
 *   choose(choice: Book | 'auto' | 'off'): void,
 * }} BookLibrary suggest 给出搜索框的初始内容
 */

const REASONS = {
  off: '已关闭这本书的想法。',
  unreadable: '读不到这一章的文字，无法匹配。',
  short: '这一页文字太少，翻到正文后会自动查找。',
  notfound: '书城里没有找到同一本书，翻到后面会继续查找，也可以手动选择。',
  chapter: '对应的书里没有这部分内容，翻到其他章节会继续显示。',
};

/** @param {{ library: BookLibrary, onResize(): void }} deps */
export function createOriginPicker({ library, onResize }) {
  const name = h('span', { className: 'value origin-name' });
  const change = h('button', { type: 'button', className: 'link', 'aria-expanded': 'false', onclick: () => toggle(Boolean(picker.hidden)) }, '更换');
  const note = h('p', { className: 'note' });

  const keyword = h('input', { type: 'search', placeholder: '书名或作者', 'aria-label': '在书城里搜索', maxLength: 60 });
  const books = h('ul', { className: 'books' });
  const hint = h('p', { className: 'note', role: 'status' });
  const form = h(
    'form',
    {
      className: 'origin-search',
      onsubmit: (/** @type {SubmitEvent} */ event) => {
        event.preventDefault();
        search();
      },
    },
    keyword,
    h('button', { type: 'submit', className: 'button' }, '搜索')
  );
  const picker = h(
    'div',
    { className: 'picker', hidden: true },
    form,
    hint,
    books,
    h(
      'div',
      { className: 'links' },
      h('button', { type: 'button', className: 'link', onclick: () => choose('auto') }, '自动匹配'),
      h('button', { type: 'button', className: 'link', onclick: () => choose('off') }, '不显示这本书的想法')
    )
  );
  const element = h(
    'div',
    { className: 'origin', hidden: true },
    h('div', { className: 'row' }, h('span', {}, '对应书目'), name, change),
    note,
    picker
  );

  /** @type {AbortController | null} */
  let searching = null;

  /** @param {boolean} open */
  function toggle(open) {
    searching?.abort();
    searching = null;
    picker.hidden = !open;
    change.textContent = open ? '收起' : '更换';
    change.setAttribute('aria-expanded', String(open));
    books.replaceChildren();
    hint.textContent = '';
    if (open) {
      keyword.value = library.suggest();
      keyword.focus({ preventScroll: true });
      if (keyword.value) search();
    }
    onResize();
    if (open) picker.scrollIntoView({ block: 'nearest' });
  }

  /** @param {Book | 'auto' | 'off'} choice */
  function choose(choice) {
    toggle(false);
    change.focus({ preventScroll: true });
    library.choose(choice);
  }

  async function search() {
    const text = keyword.value.trim();
    searching?.abort();
    if (!text) return;
    const controller = new AbortController();
    searching = controller;
    hint.textContent = '正在搜索';
    try {
      const results = await library.search(text, controller.signal);
      if (searching !== controller) return;
      hint.textContent = results.length ? '' : '没有找到，换个书名试试。';
      books.replaceChildren(
        ...results.map((book) =>
          h(
            'li',
            {},
            h('button', { type: 'button', onclick: () => choose({ id: book.id, title: book.title, author: book.author }) }, h('span', {}, book.title), h('small', {}, book.author))
          )
        )
      );
    } catch {
      if (searching !== controller) return;
      books.replaceChildren();
      hint.textContent = '搜索失败，请稍后再试。';
    }
    onResize();
    picker.scrollIntoView({ block: 'nearest' });
  }

  return {
    element,
    /** 面板关闭时收起 */
    reset: () => !picker.hidden && toggle(false),
    /** @param {ThoughtStatus} status */
    sync({ phase, origin }) {
      const wasHidden = element.hidden;
      const before = note.textContent;
      element.hidden = !origin;
      if (origin) {
        const book = 'book' in origin ? origin.book : undefined;
        name.textContent = origin.kind === 'direct' ? '微信读书直接提供' : book ? `《${book.title}》` : '';
        name.title = book ? [book.title, book.author].filter(Boolean).join('，') : '';
        note.textContent = noteOf(phase, origin);
      }
      if (wasHidden !== element.hidden || Boolean(before) !== Boolean(note.textContent)) onResize();
    },
  };
}

/** @param {ThoughtStatus['phase']} phase @param {NonNullable<ThoughtStatus['origin']>} origin */
function noteOf(phase, origin) {
  if (origin.kind === 'none') return REASONS[origin.reason];
  if (origin.kind === 'matched') {
    return origin.done < origin.total ? `正在核对划线 ${origin.done} / ${origin.total}` : '按正文匹配，与这个版本文字不同的地方不会显示。';
  }
  return origin.kind === 'searching' && phase === 'loading' ? '正在用正文查找书城里的同一本书。' : '';
}
