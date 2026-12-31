import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBindings } from '../../src/match/bindings.js';
import { consistentChain, locateQuotes } from '../../src/match/locate.js';
import { indexText, normalize, pickProbes, toObjRange } from '../../src/match/text.js';
import { cleanTitle, coreTitle, titleQueries, titleSimilarity } from '../../src/match/title.js';

/** 每个字一个对象；段落之间空出标签占用的位置 @param {string[]} paragraphs */
function layout(...paragraphs) {
  const objs = [];
  let offset = 0;
  for (const p of paragraphs) {
    offset += 7;
    for (const text of p) objs.push({ text, offset: offset++ });
  }
  return objs;
}

/** 固定种子的伪随机数，失败时可以复现 */
function random(seed) {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const quote = (text, start, chapterUid = 1) => ({ bookId: 'b', chapterUid, start, end: start + text.length, text });

test('归一化：忽略标点、空白、全半角与大小写', () => {
  assert.equal(normalize('“你好，World！”\n　１２３'), '你好world123');
  assert.equal(normalize('「你好」, ｗｏｒｌｄ 123'), '你好world123');
  assert.equal(normalize('前[插图]后'), '前后');
});

test('索引：每个字都能找回所在的对象，排版不变时复用', () => {
  const objs = layout('甲，乙。', 'Ab');
  const index = indexText(objs);
  assert.equal(index.text, '甲乙ab');
  assert.deepEqual([...index.owner], [0, 2, 4, 5]);
  assert.equal(indexText(objs), index);
  objs.push({ text: '丙', offset: 99 });
  assert.equal(indexText(objs).text, '甲乙ab丙', '正文追加后重新建立');
});

test('索引：一个对象含多个字时也能对应', () => {
  const index = indexText([{ text: 'Hello ' }, { text: '世界。' }, {}, { text: '再见' }]);
  assert.equal(index.text, 'hello世界再见');
  assert.deepEqual(toObjRange(index, 5, 9, '世界。再见'), { start: 1, end: 4 });
});

test('划线两端的引号与句号一并包括', () => {
  const objs = layout('他说：“一株是枣树。”然后走了。');
  const index = indexText(objs);
  const from = index.text.indexOf('一株');
  const range = toObjRange(index, from, from + 5, '“一株是枣树。”');
  assert.equal(objs.slice(range.start, range.end).map((o) => o.text).join(''), '“一株是枣树。”');
  const bare = toObjRange(index, from, from + 5, '一株是枣树');
  assert.equal(objs.slice(bare.start, bare.end).map((o) => o.text).join(''), '一株是枣树');
});

test('探针：避开标题，只取不重复的片段，长度适中', () => {
  const same = '这一句在本章里重复出现了两次';
  const index = indexText(layout('第一章秋夜来临的时候', `${same}。`, '在我的后园可以看见墙外有两株树，一株是枣树。', `${same}。`, '这上面的夜的天空奇怪而高得让人仰面不再看见它了。'));
  const probes = pickProbes(index, 2).map((p) => p.text);
  assert.deepEqual(probes, ['在我的后园可以看见墙外有', '这上面的夜的天空奇怪而高']);
  for (const p of pickProbes(index, 2)) assert.equal(index.text.indexOf(normalize(p.text)), p.at);
});

test('探针：西文按词截断并保留空格', () => {
  const index = indexText(layout('Chapter one', 'It was a bright cold day in April and the clocks were striking thirteen.'));
  assert.deepEqual(pickProbes(index, 1).map((p) => p.text), ['It was a bright cold day in April and the']);
});

test('探针：文字太少时不勉强', () => {
  assert.deepEqual(pickProbes(indexText(layout('版权')), 4), []);
  assert.equal(pickProbes(indexText(layout('版权所有', '翻印必究')), 4).length, 1, '不重叠');
  assert.deepEqual(pickProbes(indexText([]), 4), []);
});

test('对照点：去掉与多数矛盾的', () => {
  const at = (offset, local) => ({ chapterUid: 1, offset, at: local });
  assert.deepEqual(consistentChain([at(10, 5), at(20, 900), at(30, 15), at(40, 20)]).map((a) => a.at), [5, 15, 20]);
  assert.deepEqual(consistentChain([]), []);
});

test('定位：重复的短句按前后文决定是哪一处', () => {
  const text = normalize('开头的一段话写得比较长。他笑了。中间这一段话也写得比较长。他笑了。结尾的一段话同样写得比较长。');
  const quotes = [
    quote('开头的一段话写得比较长', 100),
    quote('他笑了。', 150),
    quote('中间这一段话也写得比较长', 200),
    quote('他笑了。', 260),
    quote('结尾的一段话同样写得比较长', 300),
  ];
  const located = locateQuotes(text, quotes);
  assert.equal(located.length, 5);
  assert.deepEqual(located.filter((l) => l.quote.text === '他笑了。').map((l) => l.from), [text.indexOf('他笑了'), text.lastIndexOf('他笑了')]);
});

test('定位：没有依据时宁可不标', () => {
  const text = normalize('他笑了。她也笑了。他笑了。');
  assert.deepEqual(locateQuotes(text, [quote('他笑了。', 10)]), []);
  assert.deepEqual(locateQuotes(text, [quote('完全不在这本书里的一句话', 10), quote('。', 5), quote('', 5)]), []);
});

test('定位：错字、漏字与增字', () => {
  const before = '夜半的灯光照在窗纸上';
  const after = '远处传来几声犬吠便又静了下去';
  const text = normalize(`${before}。枣树简直落尽了叶子，先前还有一两个孩子来打剩下的枣子。${after}。`);
  for (const variant of ['枣树简直落尽了叶子，先前还有一两個孩子来打剩下的枣子', '枣树简直落尽叶子，先前还有一两个孩子来打剩下枣子', '枣树们简直落尽了叶子，先前还有那一两个孩子来打剩下的枣子']) {
    const [hit] = locateQuotes(text, [quote(before, 0), quote(variant, 50), quote(after, 100)]).filter((l) => l.quote.start === 50);
    assert.ok(hit, variant);
    const found = text.slice(hit.from, hit.to);
    assert.ok(found.startsWith('枣树') && found.endsWith('枣子'), found);
  }
});

test('定位：不同章节各自对照', () => {
  const a = '第一部分里独有的一整句话在这里';
  const b = '第二部分里独有的一整句话在这里';
  const located = locateQuotes(normalize(`${a}。${b}。`), [quote(a, 5000, 1), quote(b, 10, 2)]);
  assert.equal(located.length, 2);
});

test('定位：随机生成的长章节，带错字、标点差异与重复短句', () => {
  const next = random(20261229);
  const pick = (n) => Math.floor(next() * n);
  const alphabet = Array.from({ length: 600 }, (_, i) => String.fromCodePoint(0x4e00 + i * 11));
  const sentence = (n) => Array.from({ length: n }, () => alphabet[pick(alphabet.length)]).join('');
  const common = Array.from({ length: 6 }, () => sentence(3));

  // 书城版：每段前后有标签，位置按带标签的原文计算
  const store = [];
  let offset = 0;
  for (let i = 0; i < 900; i++) {
    const text = next() < 0.15 ? common[pick(common.length)] : sentence(6 + pick(30));
    store.push({ text, start: offset });
    offset += text.length + 1 + (next() < 0.3 ? 60 : 0);
  }
  // 导入版：约 1% 的字不同，少数句子缺失
  const local = [];
  const truth = new Map();
  let length = 0;
  store.forEach(({ text }, i) => {
    if (next() < 0.02) return;
    const typed = [...text].map((c) => (next() < 0.01 ? alphabet[pick(alphabet.length)] : c)).join('');
    truth.set(i, length);
    local.push(typed);
    length += typed.length;
  });
  const quotes = store.map(({ text, start }) => quote(`“${text}”`, start));

  const startedAt = performance.now();
  const located = locateQuotes(normalize(local.join('')), quotes);
  const ms = performance.now() - startedAt;

  let wrong = 0;
  for (const { quote: q, from } of located) {
    const i = quotes.indexOf(q);
    if (Math.abs((truth.get(i) ?? NaN) - from) <= 2) continue;
    wrong++;
  }
  assert.ok(wrong / located.length < 0.005, `位置错误 ${wrong} / ${located.length}`);
  assert.ok(located.length / truth.size > 0.97, `找到 ${located.length} / ${truth.size}`);
  assert.ok(ms < 400, `耗时 ${ms.toFixed(0)}ms`);
});

test('书名：去掉文件名里的杂项', () => {
  assert.equal(cleanTitle('《生死疲劳》莫言.epub'), '生死疲劳 莫言');
  assert.equal(cleanTitle('三体全集（全三册）(z-library.org).txt'), '三体全集（全三册）');
  assert.equal(cleanTitle('活着_余华【精校版】'), '活着 余华');
  assert.equal(cleanTitle('紅樓夢'), '红楼梦');
});

test('书名：搜索用的几种写法', () => {
  assert.equal(titleQueries('[www.xx.com]《红楼梦》(精校版)作者：曹雪芹.epub')[0], '红楼梦');
  assert.ok(titleQueries('生死疲劳 莫言.txt').includes('生死疲劳'));
  assert.ok(titleQueries('原则：应对变化中的世界秩序').includes('原则'));
  assert.ok(titleQueries('Pride and Prejudice').includes('Pride and Prejudice'));
  assert.deepEqual(titleQueries('.epub'), []);
  assert.equal(coreTitle('彷徨（果麦经典）'), '彷徨');
  assert.equal(coreTitle('（全彩）'), '（全彩）');
});

test('繁体、异体字与注释号不影响比对，搜索时用简体', () => {
  assert.equal(normalize('在我的後園，可以看見牆外有兩株樹'), normalize('在我的后园可以看见墙外有两株树'));
  assert.equal(normalize('他說著話，甚麼也沒有'), normalize('他说着话，什么也没有'));
  assert.equal(normalize('一株是枣树[12]，还有①一株〔三〕也是枣树²'), '一株是枣树还有一株也是枣树');
  const [probe] = pickProbes(indexText(layout('第一章', '在我的後園，可以看見牆外有兩株樹，一株是棗樹，還有一株也是棗樹。')), 1);
  assert.doesNotMatch(probe.text, /[後園見牆兩樹棗還]/);
});

test('书名：接近程度', () => {
  assert.equal(titleSimilarity('活着', '《活着》'), 1);
  assert.ok(titleSimilarity('生死疲劳', '生死疲劳【中国诺奖得主代表作】') > 0.6);
  assert.ok(titleSimilarity('三体', '一本书读懂生死疲劳') < 0.1);
  assert.equal(titleSimilarity('', '活着'), 0);
});

test('书目对应关系：保存、关闭、恢复，忽略损坏的数据', () => {
  const data = new Map();
  const storage = /** @type {any} */ ({ getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) });
  const bindings = createBindings(storage);
  assert.equal(bindings.get('CB_1'), null);
  bindings.set('CB_1', { id: '695233', title: '书名', author: '作者', manual: true });
  assert.deepEqual(createBindings(storage).get('CB_1'), { id: '695233', title: '书名', author: '作者', manual: true });
  bindings.set('CB_1', { off: true });
  assert.deepEqual(bindings.get('CB_1'), { off: true });
  bindings.set('CB_1', null);
  assert.equal(bindings.get('CB_1'), null);

  for (let i = 0; i < 210; i++) bindings.set(`CB_${i}`, { id: String(i), title: '', author: '' });
  assert.equal(JSON.parse([...data.values()][0]).length, 200);

  for (const broken of ['{', '{}', '[1]', '[["CB_9", {"id": "<b>"}]]']) {
    data.set([...data.keys()][0], broken);
    assert.equal(createBindings(storage).get('CB_9'), null, broken);
  }
});

test('书目对应关系：存储不可用时在本次访问内有效', () => {
  const bindings = createBindings(null);
  bindings.set('CB_1', { off: true });
  assert.deepEqual(bindings.get('CB_1'), { off: true });
});
