import { expect, test } from './helpers.js';

const PARCHMENT_INK = '#2c241b';
const PINE_INK = '#c8d5ce';

test('首次安装：日间用羊皮暖黄，夜间用松烟暗夜，跟随微信读书的按钮', async ({ open }) => {
  const reader = await open();
  await reader.thoughts(4);
  expect(await reader.cssVar('bg')).toBe('#F5EFE0');
  expect(await reader.colors()).toEqual([PARCHMENT_INK]);

  await reader.resetColors();
  await reader.page.locator('.readerControls_item.night').click();
  await expect.poll(() => reader.cssVar('bg')).toBe('#19221E');
  await expect.poll(() => reader.colors()).toContain(PINE_INK);
  // 主题明暗与原生图标一致，不需要翻转图标
  await expect(reader.page.locator('html')).not.toHaveAttribute('data-wrp-invert-icons');
});

test('从 1.x 升级：外观与设置保持不变', async ({ open }) => {
  const settings = {
    schemaVersion: 2, themeId: 'pine_dark', customBg: '#112233', customText: '#DDEEFF', buttonBlendMode: 'flat',
    widthMode: 'custom', customWidthVal: 80, customWidthUnit: '%', scrollThoughtsEnabled: true, thoughtLineOpacity: 0.4,
  };
  const reader = await open({ settings });
  await reader.thoughts(4);
  expect(await reader.cssVar('bg')).toBe('#19221E');
  expect(await reader.cssVar('scroll-width')).toBe('80%');
  expect(await reader.cssVar('thought-line')).toBe('rgba(200, 213, 206, 0.4)');
  // 日间模式配深色主题，原生深灰图标需要翻转
  await expect(reader.page.locator('html')).toHaveAttribute('data-wrp-invert-icons', '');
  await reader.page.locator('.readerControls_item.night').click();
  await expect(reader.page.locator('html')).not.toHaveAttribute('data-wrp-invert-icons');
  expect(await reader.cssVar('bg')).toBe('#19221E');
});

test('样式在首次绘制之前就已生效，不闪白底', async ({ open }) => {
  const reader = await open({ inject: 'early', loadMs: 400 });
  const first = await reader.page.evaluate(() => {
    const bg = getComputedStyle(document.body).backgroundColor;
    return { bg, styleBeforeApp: Boolean(document.getElementById('wrp-style')) };
  });
  expect(first).toEqual({ bg: 'rgb(237, 231, 216)', styleBeforeApp: true });
});

test('点选纸张：背景、正文、面板一起换，设置立即保存', async ({ open }) => {
  const reader = await open();
  await reader.thoughts(4);
  await reader.openPanel();
  await reader.resetColors();
  await reader.pickPaper('水墨雅灰');
  await expect.poll(() => reader.colors()).toEqual(['#1f252e']);
  expect(await reader.cssVar('bg')).toBe('#E7EAEE');
  expect((await reader.saved()).day.themeId).toBe('mist');
  expect((await reader.saved()).night.themeId).toBe('pine_dark');
});

test('快速连点多张纸，停在最后一张', async ({ open }) => {
  const reader = await open();
  await reader.thoughts(4);
  await reader.openPanel();
  for (const name of ['豆沙青绿', '杏仁米白', '深空夜读', '藕荷浅粉']) await reader.pickPaper(name);
  await expect.poll(() => reader.cssVar('bg')).toBe('#F4EAE8');
  await reader.resetColors();
  await reader.page.waitForTimeout(400);
  await expect(reader.page.locator('html')).not.toHaveAttribute('data-wrp-crossfade');
  await expect(reader.panel.getByRole('radio', { name: '藕荷浅粉' })).toBeChecked();
});

test('原生默认：恢复原书颜色，虚线浓度仍然有效', async ({ open }) => {
  const reader = await open({ settings: { themeId: 'default', thoughtLineOpacity: 0.9 } });
  await reader.thoughts(4);
  expect(await reader.colors()).toEqual(['#0d141e', '#5f0022']);
  await expect(reader.page.locator('html')).not.toHaveAttribute('data-wrp-theme');
  expect(await reader.cssVar('thought-line')).toBe('rgba(120, 126, 136, 0.9)');
  await reader.openPanel();
  // 没有自定义配色时，与它无关的选项不出现
  await expect(reader.panel.getByText('保留原书彩色')).toBeHidden();
  await expect(reader.panel.getByText('对比度')).toBeHidden();
});

test('自定义配色：点预设不会丢失，在预设上只改一色时另一色沿用预设', async ({ open }) => {
  const reader = await open({ settings: { themeId: 'custom', customBg: '#112233', customText: '#DDEEFF' } });
  await reader.thoughts(4);
  await reader.openPanel();
  await reader.pickPaper('豆沙青绿');
  await reader.pickPaper('自定义');
  expect(await reader.saved()).toMatchObject({ themeId: 'custom', customBg: '#112233', customText: '#DDEEFF' });

  await reader.pickPaper('豆沙青绿');
  await reader.panel.getByLabel('纸色色值').fill('ccddcc');
  await reader.panel.getByLabel('纸色色值').press('Enter');
  expect(await reader.saved()).toMatchObject({ themeId: 'custom', customBg: '#CCDDCC', customText: '#1E2D22' });

  await reader.panel.getByLabel('纸色色值').fill('不是颜色');
  await reader.panel.getByLabel('纸色色值').press('Enter');
  await expect(reader.panel.getByLabel('纸色色值')).toHaveValue('#CCDDCC');
});

test('对比度偏低时给出提示，并能一键调到清晰', async ({ open }) => {
  const reader = await open({ settings: { themeId: 'custom', customBg: '#F5EFE0', customText: '#D8A0A8' } });
  await reader.thoughts(4);
  await reader.openPanel();
  await expect(reader.panel.getByText(/对比度 1\.9，很难看清/)).toBeVisible();
  await reader.panel.getByRole('button', { name: '调到清晰' }).click();
  await expect(reader.panel.getByText(/对比度 4\.\d，清晰/)).toBeVisible();
  await expect(reader.panel.getByRole('button', { name: '调到清晰' })).toBeHidden();
});

test('拨动「日夜分开配色」时眼前的颜色不变', async ({ open }) => {
  const reader = await open({ settings: { themeId: 'mist' } });
  await reader.thoughts(4);
  await reader.openPanel();
  await reader.panel.getByRole('switch', { name: /日夜分开配色/ }).check();
  expect(await reader.cssVar('bg')).toBe('#E7EAEE');
  expect(await reader.saved()).toMatchObject({ followDayNight: true, day: { themeId: 'mist' }, night: { themeId: 'pine_dark' } });
  await reader.panel.getByRole('switch', { name: /日夜分开配色/ }).uncheck();
  expect(await reader.cssVar('bg')).toBe('#E7EAEE');
});

test('保留原书彩色：即时重绘，看不清的只调明暗', async ({ open }) => {
  const reader = await open({ settings: { themeId: 'parchment' } });
  await reader.thoughts(4);
  await reader.openPanel();
  await reader.resetColors();
  await reader.panel.getByRole('switch', { name: /保留原书彩色/ }).check();
  await expect.poll(() => reader.colors()).toEqual([PARCHMENT_INK, '#5f0022']);

  // 微信读书夜间模式会把标题提亮成浅粉，放在浅色纸上需要压暗
  await reader.page.keyboard.press('Escape');
  await reader.resetColors();
  await reader.page.locator('.readerControls_item.night').click();
  await expect.poll(async () => (await reader.colors()).length).toBe(2);
  expect(await reader.colors()).not.toContain('#f9dbe5');
});

test('画布：着色后立即还原站点自己的样式，正文以外的画布不受影响', async ({ open }) => {
  const reader = await open();
  await reader.thoughts(4);
  const result = await reader.page.evaluate(() => {
    const drawn = /** @type {any} */ (window).__drawnColors;
    const context = /** @type {any} */ (document.querySelector('.wr_canvasContainer canvas')).getContext('2d');
    context.fillStyle = 'rgba(33, 40, 50, 0.5)';
    context.strokeStyle = '#123456';
    drawn.reset();
    context.fillText('字', 0, 0);
    context.strokeText('字', 0, 0);
    const gradient = context.createLinearGradient(0, 0, 1, 1);
    context.fillStyle = gradient;
    context.fillText('字', 0, 0);
    const keepsGradient = context.fillStyle === gradient;
    const book = drawn().filter((/** @type {unknown} */ c) => typeof c === 'string');

    const other = /** @type {any} */ (document.createElement('canvas')).getContext('2d');
    other.fillStyle = '#123456';
    drawn.reset();
    other.fillText('x', 0, 0);
    return { stroke: context.strokeStyle, keepsGradient, book, other: drawn(), name: context.fillText.name, length: context.fillText.length };
  });
  expect(result).toEqual({
    stroke: '#123456', keepsGradient: true, book: ['rgba(44, 36, 27, 0.5)'], other: ['#123456'], name: 'fillText', length: expect.any(Number),
  });
});

test('着色连续出错时自动停用，正文照常显示', async ({ open }) => {
  const reader = await open();
  await reader.thoughts(4);
  const result = await reader.page.evaluate(() => {
    const context = /** @type {any} */ (document.querySelector('.wr_canvasContainer canvas')).getContext('2d');
    const native = String.prototype.match;
    // 让颜色解析抛错，模拟浏览器或站点出现意料之外的变化
    String.prototype.match = () => { throw new Error('unexpected'); };
    try {
      for (let i = 0; i < 8; i++) {
        context.fillStyle = `rgba(1, 2, ${i}, 0.5)`;
        context.fillText('字', 0, 0);
      }
    } finally {
      String.prototype.match = native;
    }
    return /** @type {any} */ (window).__wrStyleThoughtsEnhancer.status;
  });
  expect(result.site.canvas).toBe('tripped');
  expect(result.errors.at(-1)).toMatchObject({ stage: 'canvas' });
  await reader.openPanel();
  await reader.pickPaper('豆沙青绿');
  expect((await reader.status()).site.canvas).toBe('tripped');
});

test('大片纯白底色融入纸面，彩色装饰与分隔线保留', async ({ open }) => {
  const reader = await open();
  await reader.thoughts(4);
  const color = (/** @type {string} */ s) => reader.page.locator(s).evaluate((el) => getComputedStyle(el).backgroundColor);
  await expect.poll(() => color('.page_block')).toBe('rgb(245, 239, 224)');
  expect(await color('.title_bar')).toBe('rgb(95, 0, 34)');
  expect(await color('.thin_rule')).toBe('rgb(34, 34, 34)');
});

test('双栏模式：配色生效，宽度与想法交还给微信读书', async ({ open }) => {
  const reader = await open({ horizontal: true });
  await expect.poll(() => reader.colors()).toContain(PARCHMENT_INK);
  await expect(reader.page.locator('html')).toHaveAttribute('data-wrp-mode', 'horizontal');
  await reader.openPanel();
  await expect(reader.panel.getByText('双栏模式的宽度由微信读书控制')).toBeVisible();
  await expect(reader.panel.getByText('双栏模式由微信读书提供')).toBeVisible();
  await expect(reader.panel.locator('.ruler')).toBeHidden();
});
