/**
 * 仿真书城：搜索、书内搜索、热门划线、目录、划线与想法。
 *
 * 行为按 2026 年 12 月对真实接口的观察编写：
 * - 搜索忽略标点与换段，但错一个字就搜不到，繁体也搜不到；
 * - 没有阅读权限的章节，书内搜索只报数量，不给位置；热门划线则不受限制；
 * - 位置按带标签的原文计算，因此和导入版里的位置完全不同。
 *
 * @typedef {{ text: string, hot?: boolean, reviews?: { reviewId: string, content: string, likes?: number, name?: string, abstract?: string, range?: string }[] }} Mark
 * @typedef {{ title: string, paragraphs: string[], marks?: Mark[] }} StoreChapter
 * @typedef {{ id: string, title: string, author: string, popularity?: number, chapters: Record<number, StoreChapter> }} StoreBook
 */

const OPEN = '<p class="content">';
const CLOSE = '</p>\n';

/** @param {StoreChapter} chapter */
function source({ title, paragraphs }) {
  return [`<h2>${title}</h2>\n`, ...paragraphs.map((p) => `${OPEN}${p}${CLOSE}`)].join('');
}

const isWord = (/** @type {string} */ char) => /[\p{L}\p{N}]/u.test(char);
/** @param {string} text */
const strip = (text) => [...text].filter(isWord).join('').toLowerCase();

/** 去掉标签与标点后的文字，以及每个字在原文里的位置 @param {StoreChapter} chapter */
function searchable(chapter) {
  const html = source(chapter);
  let text = '';
  /** @type {number[]} */
  const at = [];
  for (let i = 0, tag = false; i < html.length; i++) {
    if (html[i] === '<') tag = true;
    else if (html[i] === '>') tag = false;
    else if (!tag && isWord(html[i])) {
      text += html[i].toLowerCase();
      at.push(i);
    }
  }
  return { html, text, at };
}

/**
 * @param {StoreBook[]} books
 * @param {{ batchLimit?: number, locked?: number[], withoutHotMarks?: boolean }} [options]
 *   batchLimit 模拟接口一次只答复前几处；locked 没有阅读权限的章节；withoutHotMarks 热门划线接口不可用
 */
export function createStore(books, { batchLimit = Infinity, locked = [], withoutHotMarks = false } = {}) {
  const chaptersOf = (/** @type {string} */ id) => Object.entries(books.find((b) => b.id === id)?.chapters ?? {});
  const info = (/** @type {StoreBook} */ b) => ({ bookId: b.id, title: b.title, author: b.author, newRatingCount: b.popularity ?? 100, type: 0 });

  /** @param {string} id @param {number} uid */
  function marksOf(id, uid) {
    const chapter = books.find((b) => b.id === id)?.chapters[uid];
    if (!chapter) return [];
    const html = source(chapter);
    return (chapter.marks ?? []).map((mark, i) => {
      const start = html.indexOf(mark.text);
      if (start === -1) throw new Error(`划线不在正文里：${mark.text}`);
      const range = `${start}-${start + mark.text.length}`;
      return { ...mark, range, count: 100 - i };
    });
  }

  return {
    /** @param {string} keyword */
    search(keyword) {
      const byTitle = books.filter((b) => b.title.includes(keyword) || keyword.includes(b.title));
      const results = byTitle.map((b) => ({ bookInfo: info(b) }));
      for (const book of books) {
        for (const [uid, chapter] of chaptersOf(book.id)) {
          const { text } = searchable(chapter);
          const key = strip(keyword);
          const at = key ? text.indexOf(key) : -1;
          if (at === -1) continue;
          results.push(/** @type {any} */ ({ bookInfo: info(book), bookContentInfo: { chapterUid: Number(uid), abstract: ` ${text.slice(Math.max(0, at - 20), at + key.length + 80)}`, keyword: [keyword] } }));
          break;
        }
      }
      return { books: results, totalCount: results.length, hasMore: 0 };
    },

    /** @param {string} id @param {string} keyword */
    searchInBook(id, keyword) {
      const result = [];
      const key = strip(keyword);
      let totalCount = 0;
      for (const [uid, chapter] of chaptersOf(id)) {
        const { text, at } = searchable(chapter);
        for (let i = text.indexOf(key); i !== -1; i = text.indexOf(key, i + 1)) {
          totalCount++;
          if (!locked.includes(Number(uid))) result.push({ chapterUid: Number(uid), abstract: ` ${keyword}`, absStart: at[i], keywordStart: at[i], keyword: [keyword] });
        }
      }
      return totalCount ? { result, totalCount, hasMore: 0 } : { result, hasMore: 0 };
    },

    /** @param {string} id */
    hotMarks(id) {
      if (withoutHotMarks) return { bestBookMarks: { totalCount: 0, chapters: [], items: [] } };
      const items = chaptersOf(id).flatMap(([uid]) =>
        marksOf(id, Number(uid))
          .filter((mark) => mark.hot !== false)
          .map(({ range, text, count }) => ({ bookId: id, chapterUid: Number(uid), range, markText: text, totalCount: count * 10 }))
      );
      return { bestBookMarks: { totalCount: items.length, chapters: [], items } };
    },

    /** @param {string} id */
    toc: (id) => ({
      data: [{ bookId: id, updated: chaptersOf(id).map(([uid, chapter], i) => ({ chapterUid: Number(uid), chapterIdx: i + 1, title: chapter.title, wordCount: chapter.paragraphs.join('').length })) }],
    }),

    /** @param {string} id @param {string} uid */
    underlines: (id, uid) => ({ data: { underlines: marksOf(id, Number(uid)).map(({ range, count }) => ({ range, count })) } }),

    /** @param {{ bookId: string, chapterUid: number, reviews: { range: string, maxIdx: number, count: number }[] }} body */
    readReviews({ bookId, chapterUid, reviews }) {
      const marks = marksOf(bookId, chapterUid);
      return {
        data: {
          reviews: reviews.slice(0, batchLimit).map(({ range, maxIdx, count }) => {
            const mark = marks.find((m) => m.range === range);
            const all = mark?.reviews ?? [{ reviewId: `${chapterUid}-${range}`, content: `关于「${mark?.text.slice(0, 6)}」的想法` }];
            const page = all.slice(maxIdx, maxIdx + count);
            return {
              range,
              totalCount: all.length,
              maxIdx: maxIdx + page.length,
              hasMore: maxIdx + page.length < all.length ? 1 : 0,
              pageReviews: page.map((r) => ({
                reviewId: r.reviewId,
                likesCount: r.likes ?? 0,
                review: { reviewId: r.reviewId, range: r.range ?? range, abstract: r.abstract ?? mark?.text, content: r.content, author: { name: r.name ?? '书城书友' } },
              })),
            };
          }),
        },
      };
    },
  };
}
