import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { clampWidth, DEFAULTS, normalizeHex, sanitize, widthCss } from '../../src/settings/schema.js';
import { activeSlot, patchFollow, patchSlot } from '../../src/settings/slots.js';
import { createSettingsStore, STORAGE_KEY } from '../../src/settings/store.js';

globalThis.window = /** @type {any} */ (globalThis);

/** 1.1.0 实际写入的设置 */
const V2 = {
  schemaVersion: 2, themeId: 'mist', customBg: '#112233', customText: '#DDEEFF', buttonBlendMode: 'flat',
  keepBookColors: true, widthMode: '85%', customWidthVal: 85, customWidthUnit: '%',
  scrollThoughtsEnabled: false, thoughtLineOpacity: 0.4,
};

class MemoryStorage {
  data = new Map();
  writes = 0;
  getItem = (key) => this.data.get(key) ?? null;
  setItem = (key, value) => {
    this.writes++;
    this.data.set(key, value);
  };
}

test('全新安装：日夜分开配色', () => {
  const s = sanitize({});
  assert.equal(s.followDayNight, true);
  assert.equal(activeSlot(s, true).themeId, 'parchment');
  assert.equal(activeSlot(s, false).themeId, 'pine_dark');
});

test('从 1.x 升级：全部设置保留，外观不变', () => {
  const s = sanitize(V2);
  for (const [key, value] of Object.entries(V2)) if (key !== 'schemaVersion') assert.deepEqual(s[key], value, key);
  assert.equal(s.followDayNight, false);
  assert.equal(activeSlot(s, true).themeId, 'mist');
  assert.equal(activeSlot(s, false).themeId, 'mist');
});

test('损坏的数据逐字段回退，不影响其他字段', () => {
  const s = sanitize({ themeId: 'nope', customBg: 'red', widthMode: 3, customWidthVal: 'abc', thoughtLineOpacity: 9, day: null, night: { themeId: 'sage' } });
  assert.equal(s.themeId, DEFAULTS.themeId);
  assert.equal(s.customBg, DEFAULTS.customBg);
  assert.equal(s.widthMode, DEFAULTS.widthMode);
  assert.equal(s.customWidthVal, 1240);
  assert.equal(s.thoughtLineOpacity, 0.95);
  assert.equal(s.night.themeId, 'sage');
  assert.deepEqual(s.day, { ...DEFAULTS.day });
  for (const junk of [null, 42, 'x', [], undefined]) assert.equal(sanitize(junk).schemaVersion, 3);
});

test('宽度取值：空输入沿用当前值，超限收回范围内', () => {
  assert.equal(clampWidth('', 'px', 1100), 1100);
  assert.equal(clampWidth(null, '%'), 85);
  assert.equal(clampWidth(10, 'px'), 560);
  assert.equal(clampWidth(500, '%'), 96);
  assert.equal(widthCss(sanitize({ widthMode: 'custom', customWidthVal: 77, customWidthUnit: '%' })), '77%');
});

test('颜色输入接受常见写法', () => {
  assert.equal(normalizeHex(' #abc ', null), '#AABBCC');
  assert.equal(normalizeHex('f5efe0', null), '#F5EFE0');
  assert.equal(normalizeHex('#12345', null), null);
});

test('拨动「日夜分开」时，眼前的配色保持不变', () => {
  const before = sanitize(V2);
  for (const isDay of [true, false]) {
    const on = sanitize({ ...before, ...patchFollow(before, isDay, true) });
    assert.equal(activeSlot(on, isDay).themeId, 'mist');
    const other = activeSlot(on, !isDay);
    assert.deepEqual({ ...other }, { ...(isDay ? DEFAULTS.night : DEFAULTS.day) });

    const changed = sanitize({ ...on, ...patchSlot(on, isDay, { themeId: 'lotus' }) });
    assert.equal(activeSlot(changed, !isDay).themeId, other.themeId, '改一套不影响另一套');
    const off = sanitize({ ...changed, ...patchFollow(changed, isDay, false) });
    assert.equal(activeSlot(off, isDay).themeId, 'lotus');
  }
});

/** @type {MemoryStorage} */
let storage;
beforeEach(() => {
  storage = new MemoryStorage();
});

test('store：只在有变化时通知，并给出变化的字段', () => {
  const store = createSettingsStore(/** @type {any} */ (storage));
  const seen = [];
  store.subscribe((changed) => seen.push([...changed]));
  store.patch({ themeId: 'sage' });
  store.patch({ themeId: 'sage' });
  store.patch({ day: { ...DEFAULTS.day } });
  assert.deepEqual(seen, [['themeId']]);
});

test('store：连续拖动合并为一次写入，flush 立即落盘', () => {
  const store = createSettingsStore(/** @type {any} */ (storage));
  for (let i = 30; i < 60; i++) store.patch({ thoughtLineOpacity: i / 100 }, { lazy: true });
  assert.equal(storage.writes, 0);
  store.flush();
  assert.equal(storage.writes, 1);
  assert.equal(JSON.parse(storage.getItem(STORAGE_KEY)).thoughtLineOpacity, 0.59);
});

test('store：其他标签页的改动会同步，但不回写', () => {
  const store = createSettingsStore(/** @type {any} */ (storage));
  store.acceptExternal(JSON.stringify({ ...store.get(), widthMode: '800px' }));
  store.acceptExternal('{损坏');
  assert.equal(store.get().widthMode, '800px');
  assert.equal(storage.writes, 0);
});

test('store：导入 1.x 的设置会整套生效，不残留当前的日夜配色', () => {
  const store = createSettingsStore(/** @type {any} */ (storage));
  assert.equal(store.get().followDayNight, true);
  store.replace(V2);
  assert.equal(store.get().followDayNight, false);
  assert.equal(activeSlot(store.get(), true).themeId, 'mist');
  assert.equal(JSON.parse(storage.getItem(STORAGE_KEY)).themeId, 'mist');
});

test('store：存储不可用或订阅者出错都不会中断', () => {
  const broken = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('quota'); } };
  for (const s of [broken, null]) {
    const store = createSettingsStore(/** @type {any} */ (s));
    let reached = false;
    store.subscribe(() => { throw new Error('boom'); });
    store.subscribe(() => { reached = true; });
    store.patch({ themeId: 'lotus' });
    assert.ok(reached);
    assert.equal(store.get().themeId, 'lotus');
  }
});
