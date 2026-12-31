import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ChapterCache } from '../../src/thoughts/cache.js';
import { buildGeometry, hitTest, mergeSegments, overlaps, parseRange, toPath } from '../../src/thoughts/geometry.js';

const LINE = 40;
const COLUMNS = 20;
/** 每个字 10 宽、每行 20 字的假想排版 */
const rectsOf = ({ start, end }) => {
  const rects = [];
  for (let row = Math.floor(start / COLUMNS); row * COLUMNS < end; row++) {
    const from = Math.max(start, row * COLUMNS) - row * COLUMNS;
    const to = Math.min(end, (row + 1) * COLUMNS) - row * COLUMNS;
    rects.push({ x: from * 10, y: row * LINE, w: (to - from) * 10, h: 28 });
  }
  return rects;
};

test('parseRange', () => {
  assert.deepEqual(parseRange('5-25'), { start: 5, end: 25 });
  assert.deepEqual(parseRange({ start: 1, end: 2 }), { start: 1, end: 2 });
  for (const bad of ['25-5', 'a-b', '', null, undefined, '5']) assert.equal(parseRange(bad), null);
  assert.ok(overlaps({ start: 0, end: 5 }, { start: 4, end: 9 }));
  assert.ok(!overlaps({ start: 0, end: 5 }, { start: 5, end: 9 }));
});

test('几何：跨行、去重、按阅读顺序排列', () => {
  const g = buildGeometry([{ start: 50, end: 55 }, { start: 15, end: 45 }, { start: 15, end: 45 }], rectsOf);
  assert.deepEqual(g.groups.map((x) => x.id), ['15-45', '50-55']);
  assert.equal(g.groups[0].rects.length, 3);
});

test('几何：忽略阅读器给出的异常矩形', () => {
  const g = buildGeometry([{ start: 0, end: 1 }], () => [null, { x: NaN, y: 0, w: 1, h: 1 }, { x: 0, y: 0, w: 0, h: 9 }]);
  assert.equal(g.groups.length, 0);
});

test('命中：嵌套时取最短的一处，空白处不命中', () => {
  const g = buildGeometry([{ start: 0, end: 60 }, { start: 5, end: 10 }], rectsOf);
  assert.equal(hitTest(g, 75, 10)?.id, '5-10');
  assert.equal(hitTest(g, 150, 10)?.id, '0-60');
  assert.equal(hitTest(g, 150, 34), null, '两行之间的空隙');
  assert.equal(hitTest(g, 150, 5000), null);
});

test('命中：与逐个比对的结果一致', () => {
  const ranges = Array.from({ length: 300 }, (_, i) => ({ start: (i * 37) % 4000, end: ((i * 37) % 4000) + 3 + (i % 50) }));
  const g = buildGeometry(ranges, rectsOf);
  for (let i = 0; i < 4000; i++) {
    const x = (i * 53) % 210;
    const y = (i * 97) % 8100;
    const brute = g.groups
      .filter((q) => q.rects.some((r) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h))
      .sort((a, b) => a.end - a.start - (b.end - b.start))[0];
    const hit = hitTest(g, x, y);
    assert.equal(hit && hit.end - hit.start, brute ? brute.end - brute.start : null);
  }
});

test('虚线：重叠的合并，仅相接的保持分开', () => {
  const line = (x, w) => ({ x, y: 0, w, h: 28 });
  assert.deepEqual(mergeSegments([line(0, 100), line(50, 100)]), [{ x1: 0, x2: 150, y: 27.5 }]);
  assert.equal(mergeSegments([line(0, 50), line(50, 50)]).length, 2);
  assert.equal(toPath([{ x1: 0.123, x2: 10, y: 27.5 }]), 'M0.1 27.5H10');
});

test('缓存：过期失效，超出容量时淘汰最久未用的', () => {
  let now = 0;
  const cache = new ChapterCache(2, 100, () => now);
  cache.set('a', 1);
  cache.set('b', 2);
  cache.get('a');
  cache.set('c', 3);
  assert.deepEqual(['a', 'b', 'c'].map((k) => cache.get(k)), [1, undefined, 3]);
  now = 101;
  assert.equal(cache.get('a'), undefined);
});
