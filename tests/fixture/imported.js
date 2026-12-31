import { chapters } from './book.js';

/**
 * 读自己导入的书：正文与书城里的《野草》相同，但位置、标点与个别文字不同，
 * 另有一本书名相近、只引用了其中一句的赏析，用来确认不会认错。
 */

const [first, second, third, fourth] = chapters[1].paragraphs;
/** 书城版与导入版有一个字不同 */
const revised = third.replace('我不知道那些花草真叫什么名字', '我不知道那些花草究竟叫什么名字');

/** @type {import('./store.js').StoreBook[]} */
export const library = [
  {
    id: '200',
    title: '野草赏析',
    author: '示例作者',
    popularity: 12,
    chapters: { 1: { title: '秋夜赏析', paragraphs: [`原文写道：“${first}”这一句历来为人称道。`] } },
  },
  {
    id: '100',
    title: '野草（鲁迅经典）',
    author: '鲁迅',
    popularity: 5000,
    chapters: {
      7: {
        title: '秋夜',
        paragraphs: [first, second, revised, fourth],
        marks: [
          {
            text: first,
            reviews: [
              { reviewId: 's1', likes: 328, name: '示例书友甲', content: '不直接说「有两株枣树」，视线先落在一株上，再慢慢移到另一株。读到第二个「枣树」时，那种单调和孤寂就出来了。' },
              { reviewId: 's2', likes: 96, name: '示例书友乙', content: '小时候只觉得啰嗦，后来才明白这是在写一个人夜里站在后园，看了很久。' },
            ],
          },
          { text: '奇怪而高的天空' },
          { text: revised.slice(0, 26) },
          { text: fourth.slice(0, 14) },
        ],
      },
      8: { title: '雪', paragraphs: chapters[2].paragraphs, marks: [{ text: chapters[2].paragraphs[1].slice(0, 15) }] },
    },
  },
];

export const importedBook = { bookId: 'CB_7ZE2uC2tpC4r6of6okE7DDuH', title: '野草.epub', imported: true, repeat: 1, store: library };
