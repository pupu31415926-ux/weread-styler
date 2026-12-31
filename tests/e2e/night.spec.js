import { expect, test } from './helpers.js';

const DAY_INK = '#2c241b';
const NIGHT_INK = '#c8d5ce';

/**
 * 日夜分开配色时，切换日夜后眼前的字必须是对应那一套的颜色。
 * 微信读书先改类名还是先重绘、重绘会不会合并或分批，都没有公开，逐一覆盖。
 */
const CASES = [
  { nightSwitch: 'class-first' },
  { nightSwitch: 'draw-first' },
  { nightSwitch: 'late-class' },
  { nightSwitch: 'late-draw' },
  { nightSwitch: 'class-first', drawing: 'throttled' },
  { nightSwitch: 'draw-first', drawing: 'throttled' },
  { nightSwitch: 'class-first', drawing: 'chunked' },
  { nightSwitch: 'draw-first', drawing: 'chunked' },
  { nightSwitch: 'class-first', drawing: 'cached', horizontal: true },
  { nightSwitch: 'draw-first', drawing: 'cached', horizontal: true },
  { nightSwitch: 'draw-first', drawing: 'windowed', horizontal: false },
  { nightSwitch: 'draw-first', horizontal: true, paint: { canvases: 2, unit: 'line', erase: 'resize', baseline: 'top' } },
];

for (const { horizontal: only, ...options } of CASES) {
  for (const horizontal of only === undefined ? [false, true] : [only]) {
    const name = [horizontal ? '双栏' : '滚动', options.nightSwitch, options.drawing, options.paint && '两块画布'].filter(Boolean).join('，');
    test(`切换日夜后，正文颜色跟着换：${name}`, async ({ open }) => {
      const reader = await open({ horizontal, ...options });
      await expect.poll(() => reader.ink()).toEqual([DAY_INK]);
      await reader.page.waitForTimeout(400);
      for (const ink of [NIGHT_INK, DAY_INK]) {
        await reader.fixture((f) => f.reader.toggleNight());
        await expect.poll(() => reader.ink(), { timeout: 4000 }).toEqual([ink]);
        await reader.page.waitForTimeout(500);
        expect(await reader.ink()).toEqual([ink]);
      }
    });
  }
}

const toggle = (/** @type {import('./helpers.js').ReaderPage} */ reader) => reader.fixture((f) => f.reader.toggleNight());

for (const horizontal of [false, true]) {
  test(`切换日夜时不会先闪一下旧颜色，也不重复绘制：${horizontal ? '双栏' : '滚动'}`, async ({ open }) => {
    const reader = await open({ horizontal });
    await expect.poll(() => reader.ink()).toEqual([DAY_INK]);
    await reader.page.waitForTimeout(500);
    await reader.resetColors();
    const before = await reader.fixture((f) => f.draws);
    await toggle(reader);
    await reader.page.waitForTimeout(600);
    expect(await reader.colors()).toEqual([NIGHT_INK]);
    expect(await reader.fixture((f) => f.draws)).toBe(before + 1);
  });
}

for (const prerender of ['hide', 'slide', 'stack']) {
  test(`预先画好的前后几页，翻到时也是新的颜色：${prerender}`, async ({ open }) => {
    const paint = { canvases: 1, unit: 'char', erase: 'clear', baseline: 'alphabetic', prerender };
    const reader = await open({ horizontal: true, nightSwitch: 'draw-first', drawing: 'current-only', paint });
    await expect.poll(() => reader.ink()).toEqual([DAY_INK]);
    await reader.page.waitForTimeout(400);
    await toggle(reader);
    await expect.poll(() => reader.ink()).toEqual([NIGHT_INK]);
    for (const label of /** @type {const} */ (['下一页', '下一页', '上一页'])) {
      await reader.turn(label);
      await expect.poll(() => reader.ink(), { timeout: 1500 }).toEqual([NIGHT_INK]);
    }
  });
}

test('长章节分成多块画布，滚到后面时也是新的颜色', async ({ open }) => {
  const reader = await open({ drawing: 'windowed', nightSwitch: 'draw-first', repeat: 8 });
  await expect.poll(() => reader.ink()).toEqual([DAY_INK]);
  await reader.page.evaluate(async () => {
    for (let y = 0; y < document.documentElement.scrollHeight; y += 400) {
      scrollTo(0, y);
      await new Promise((resolve) => setTimeout(resolve, 60));
    }
    scrollTo(0, 0);
  });
  await reader.page.waitForTimeout(300);
  await toggle(reader);
  await expect.poll(() => reader.ink()).toEqual([NIGHT_INK]);
  const bottom = await reader.page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
  for (let y = 600; y < bottom + 600; y += 600) {
    await reader.page.evaluate((top) => scrollTo(0, top), y);
    await expect.poll(() => reader.ink(), { timeout: 1500 }).toEqual([NIGHT_INK]);
  }
  // 全部换过来之后，滚动不再触发检查与重绘
  await reader.page.waitForTimeout(800);
  expect((await reader.status()).site.ink.outdated).toBe(0);
});

for (const [name, day, night, inks] of /** @type {const} */ ([
  ['夜间用原生默认', 'parchment', 'default', [['#d2d3d5'], [DAY_INK]]],
  ['日间用原生默认', 'default', 'pine_dark', [[NIGHT_INK], ['#0d141e']]],
])) {
  test(`一侧是原生颜色时同样正确：${name}`, async ({ open }) => {
    const slot = (/** @type {string} */ themeId) => ({ themeId, customBg: '#FFFFFF', customText: '#111111' });
    const settings = { schemaVersion: 3, followDayNight: true, themeId: day, day: slot(day), night: slot(night) };
    const reader = await open({ settings, nightSwitch: 'draw-first', drawing: 'throttled' });
    await reader.thoughts(4);
    await reader.page.waitForTimeout(400);
    for (const ink of inks) {
      await toggle(reader);
      await expect.poll(() => reader.ink()).toEqual(ink);
      await reader.page.waitForTimeout(500);
      expect(await reader.ink()).toEqual(ink);
    }
  });
}

for (const drawing of ['throttled', 'chunked', 'cached']) {
  test(`连续快速切换，停在最后一次的颜色：${drawing}`, async ({ open }) => {
    const reader = await open({ horizontal: true, nightSwitch: 'draw-first', drawing });
    await expect.poll(() => reader.ink()).toEqual([DAY_INK]);
    await reader.page.waitForTimeout(400);
    for (let i = 0; i < 5; i++) {
      await toggle(reader);
      await reader.page.waitForTimeout(70);
    }
    await expect.poll(() => reader.ink()).toEqual([NIGHT_INK]);
    await reader.page.waitForTimeout(1500);
    expect(await reader.ink()).toEqual([NIGHT_INK]);
  });
}

test('在面板里连点几张纸，正文停在最后一张的颜色', async ({ open }) => {
  const reader = await open({ drawing: 'throttled' });
  await reader.thoughts(4);
  await reader.openPanel();
  for (const name of ['豆沙青绿', '深空夜读', '水墨雅灰']) await reader.pickPaper(name);
  await expect.poll(() => reader.ink()).toEqual(['#1f252e']);
});

test('脚本注入较晚，站点又忽略了第一次重绘：仍会换上配色', async ({ open }) => {
  const reader = await open({ horizontal: true, drawing: 'throttled', loadMs: 260, inject: 'late' });
  await expect.poll(() => reader.ink()).toEqual([DAY_INK]);
});

test('只有插图、没有文字的页面不会反复重绘', async ({ open }) => {
  const reader = await open({ horizontal: true, linesPerPage: 0 });
  await reader.page.waitForTimeout(800);
  const before = await reader.fixture((f) => f.draws);
  await toggle(reader);
  await reader.page.waitForTimeout(2500);
  await reader.page.keyboard.press('ArrowRight');
  await reader.page.waitForTimeout(700);
  expect(await reader.fixture((f) => f.draws)).toBeLessThanOrEqual(before + 2);
});

for (const drawing of ['throttled', 'cached']) {
  test(`切换后立刻不停地滚动，也不影响换色：${drawing}`, async ({ open }) => {
    const reader = await open({ horizontal: true, nightSwitch: 'draw-first', drawing });
    await expect.poll(() => reader.ink()).toEqual([DAY_INK]);
    await reader.page.waitForTimeout(400);
    await reader.page.mouse.move(600, 400);
    await toggle(reader);
    // 每次重绘请求之间不到一帧，期间站点会一直忽略
    await reader.page.evaluate(async () => {
      const until = performance.now() + 1200;
      while (performance.now() < until) {
        window.dispatchEvent(new WheelEvent('wheel', { deltaY: 10 }));
        await new Promise((resolve) => requestAnimationFrame(resolve));
      }
    });
    await expect.poll(() => reader.ink(), { timeout: 1500 }).toEqual([NIGHT_INK]);
  });
}
