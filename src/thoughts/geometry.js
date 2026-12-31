/**
 * 想法划线的几何计算。全部为纯函数，坐标相对于正文容器左上角。
 *
 * @typedef {{ x: number, y: number, w: number, h: number }} Rect
 * @typedef {{ start: number, end: number }} Range
 * @typedef {Range & { id: string, rects: Rect[] }} Group 一处想法，可能跨多行
 * @typedef {{ x1: number, x2: number, y: number }} Segment
 * @typedef {{ groups: Group[], byId: Map<string, Group>, segments: Segment[], buckets: Map<number, Group[]> }} Geometry
 */

const BUCKET = 64;
const round1 = (/** @type {number} */ n) => Math.round(n * 10) / 10;

/** @type {Geometry} */
export const EMPTY_GEOMETRY = { groups: [], byId: new Map(), segments: [], buckets: new Map() };

/** 接口里的范围是 "start-end"，部分字段直接给出对象 @param {unknown} value @returns {Range | null} */
export function parseRange(value) {
  if (!value) return null;
  const { start, end } = /** @type {any} */ (value);
  if (typeof start === 'number' && typeof end === 'number') return { start, end };
  const m = /^(\d+)-(\d+)$/.exec(String(value));
  return m && +m[2] >= +m[1] ? { start: +m[1], end: +m[2] } : null;
}

/** @param {Range} a @param {Range} b */
export const overlaps = (a, b) => a.start < b.end && b.start < a.end;

/** @param {any} r @returns {Rect | null} */
function toRect(r) {
  const x = Number(r?.x);
  const y = Number(r?.y);
  const w = Number(r?.w);
  const h = Number(r?.h);
  return Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0
    ? { x, y, w, h }
    : null;
}

/**
 * 同一行上互相重叠的想法合并成一条虚线，否则两套虚线错开叠加会变成实线。
 * 首尾相接但不重叠的保持分开，读者仍能看出这是两处。
 * @param {Rect[]} rects @returns {Segment[]}
 */
export function mergeSegments(rects) {
  /** @type {Segment[]} */
  const result = [];
  const sorted = rects
    .map((r) => ({ x1: r.x, x2: r.x + r.w, y: Math.round(r.y + r.h) - 0.5 }))
    .sort((a, b) => a.y - b.y || a.x1 - b.x1);
  for (const seg of sorted) {
    const last = result[result.length - 1];
    if (last && last.y === seg.y && seg.x1 < last.x2 - 1) last.x2 = Math.max(last.x2, seg.x2);
    else result.push(seg);
  }
  return result;
}

/**
 * @param {Range[]} ranges
 * @param {(range: Range) => unknown[]} rectsOf 由阅读器给出某段文字占据的矩形
 * @param {{ inTextOrder?: boolean }} [options] inTextOrder 双栏时上下跳转按正文先后，而不是自上而下
 * @returns {Geometry}
 */
export function buildGeometry(ranges, rectsOf, { inTextOrder = false } = {}) {
  /** @type {Map<string, Group>} */
  const byId = new Map();
  /** @type {Rect[]} */
  const allRects = [];
  for (const { start, end } of ranges) {
    const id = `${start}-${end}`;
    if (byId.has(id)) continue;
    /** @type {Rect[]} */
    const rects = [];
    for (const raw of rectsOf({ start, end })) {
      const rect = toRect(raw);
      if (rect) rects.push(rect);
    }
    if (!rects.length) continue;
    rects.sort((a, b) => a.y - b.y || a.x - b.x);
    byId.set(id, { id, start, end, rects });
    for (const r of rects) allRects.push(r);
  }

  const groups = [...byId.values()].sort((a, b) =>
    inTextOrder ? a.start - b.start || a.end - b.end : a.rects[0].y - b.rects[0].y || a.rects[0].x - b.rects[0].x
  );

  // 按纵向分桶，指针移动时只需检查一两个桶
  /** @type {Map<number, Group[]>} */
  const buckets = new Map();
  for (const group of groups) {
    let lastKey = NaN;
    for (const { y, h } of group.rects) {
      const endKey = Math.floor((y + h) / BUCKET);
      for (let k = Math.floor(y / BUCKET); k <= endKey; k++) {
        if (k === lastKey) continue;
        lastKey = k;
        const bucket = buckets.get(k);
        if (bucket) {
          if (bucket[bucket.length - 1] !== group) bucket.push(group);
        } else {
          buckets.set(k, [group]);
        }
      }
    }
  }

  return { groups, byId, segments: mergeSegments(allRects), buckets };
}

/**
 * 找到某个点所在的想法。范围互相嵌套时取最短的一处，否则短的那处永远点不到。
 * @param {Geometry} geometry @param {number} x @param {number} y
 * @returns {Group | null}
 */
export function hitTest(geometry, x, y) {
  /** @type {Group | null} */
  let best = null;
  for (const group of geometry.buckets.get(Math.floor(y / BUCKET)) ?? []) {
    if (best && group.end - group.start >= best.end - best.start) continue;
    if (group.rects.some((r) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h)) best = group;
  }
  return best;
}

/** @param {Segment[]} segments */
export function toPath(segments) {
  let d = '';
  for (let i = 0; i < segments.length; i++) {
    const { x1, x2, y } = segments[i];
    d += `M${round1(x1)} ${y}H${round1(x2)}`;
  }
  return d;
}
