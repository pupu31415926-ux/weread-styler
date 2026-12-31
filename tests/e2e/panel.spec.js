import { expect, test } from './helpers.js';

test('快捷键开关面板，焦点进出正确', async ({ open }) => {
  const reader = await open();
  await reader.thoughts(4);
  const { keyboard } = reader.page;
  await keyboard.press('Alt+w');
  await expect(reader.panel).toBeFocused();
  await expect(reader.entry).toHaveAttribute('aria-expanded', 'true');
  await keyboard.press('Alt+w');
  await expect(reader.panel).toBeHidden();
  await expect(reader.entry).toBeFocused();
  await reader.entry.click();
  await keyboard.press('Escape');
  await expect(reader.panel).toBeHidden();
  await reader.entry.click();
  await reader.page.mouse.click(200, 500);
  await expect(reader.panel).toBeHidden();
});

for (const night of [false, true]) {
  for (const themeId of ['default', 'parchment', 'pine_dark']) {
    test(`入口按钮与原生按钮一致：${night ? '夜间' : '日间'}，${themeId}`, async ({ open }) => {
      const reader = await open({ night, settings: { themeId } });
      await reader.thoughts(4);
      const native = reader.page.getByRole('button', { name: '字号' });
      /** 圆底、图标颜色与滤镜 */
      const look = (/** @type {import('@playwright/test').Locator} */ button) => button.evaluate((el) => {
        const icon = /** @type {Element} */ (el.querySelector('.icon, svg'));
        const { backgroundColor, stroke, filter } = getComputedStyle(icon);
        const base = getComputedStyle(el);
        return { icon: icon.matches('svg') ? stroke : backgroundColor, filter, base: base.backgroundColor, border: base.border };
      });
      await reader.page.mouse.move(5, 5);
      const rest = await look(native);
      expect(await look(reader.entry)).toEqual(rest);
      await native.hover();
      const hovered = await look(native);
      expect(hovered.icon).not.toBe(rest.icon);
      await reader.entry.hover();
      expect(await look(reader.entry)).toEqual(hovered);
    });
  }
}

test('入口按钮的文字标签：默认在右侧，放不下时改到左侧', async ({ open }) => {
  const reader = await open({ settings: { widthMode: '1000px' } });
  await reader.thoughts(4);
  const tip = reader.page.locator('.wrp-tip');
  await expect(tip).toBeHidden();
  await reader.entry.hover();
  await expect(tip).toBeVisible();
  const box = async () => ({ button: await reader.entry.boundingBox(), tip: await tip.boundingBox() });
  let { button, tip: label } = await box();
  expect(label.x).toBeGreaterThan(button.x + button.width);

  await reader.page.setViewportSize({ width: 1100, height: 900 });
  await reader.page.mouse.move(5, 5);
  await reader.entry.hover();
  ({ button, tip: label } = await box());
  expect(label.x + label.width).toBeLessThan(button.x);
});

test('纸样之间留有间隙，「自定义」始终是固定的彩色', async ({ open }) => {
  const reader = await open({ settings: { themeId: 'custom', customBg: '#DCEAD6', customText: '#1E2D22' } });
  await reader.thoughts(4);
  await reader.openPanel();
  const labels = reader.panel.locator('.papers label');
  const boxes = await labels.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().toJSON()));
  expect(boxes).toHaveLength(9);
  expect(boxes[1].left - boxes[0].right).toBeGreaterThanOrEqual(8);
  expect(boxes[3].top - boxes[0].bottom).toBeGreaterThanOrEqual(8);
  const borders = await labels.evaluateAll((els) => els.map((el) => getComputedStyle(el).borderStyle + getComputedStyle(el).borderWidth));
  expect(new Set(borders)).toEqual(new Set(['solid1px']));

  const custom = labels.filter({ hasText: '自定义' });
  const background = () => custom.evaluate((el) => getComputedStyle(el).backgroundImage);
  const before = await background();
  expect(before.match(/rgb/g)?.length).toBeGreaterThan(5);
  await reader.panel.getByLabel('纸色色值').fill('#112233');
  await reader.panel.getByLabel('纸色色值').press('Enter');
  expect(await background()).toBe(before);
});

test('正在输入文字时不响应快捷键', async ({ open }) => {
  const reader = await open();
  await reader.thoughts(4);
  await reader.openPanel();
  await reader.panel.getByLabel('纸色色值').focus();
  await reader.page.keyboard.press('Alt+w');
  await expect(reader.panel).toBeVisible();
});

test('面板里的操作不会传给站点', async ({ open }) => {
  const reader = await open();
  await reader.thoughts(4);
  await reader.page.evaluate(() => {
    const w = /** @type {any} */ (window);
    w.__leaked = [];
    for (const type of ['click', 'mousedown', 'keydown', 'wheel']) document.addEventListener(type, () => w.__leaked.push(type));
  });
  await reader.entry.evaluate((el) => /** @type {HTMLElement} */ (el).click());
  await reader.pickPaper('杏仁米白');
  await reader.page.keyboard.press('ArrowRight');
  await reader.panel.hover();
  await reader.page.mouse.wheel(0, 50);
  expect(await reader.page.evaluate(() => /** @type {any} */ (window).__leaked)).toEqual([]);
});

test('方向键可以在纸张之间移动', async ({ open }) => {
  const reader = await open();
  await reader.thoughts(4);
  await reader.openPanel();
  await reader.panel.getByRole('radio', { name: '羊皮暖黄' }).focus();
  await reader.page.keyboard.press('ArrowRight');
  await expect.poll(() => reader.cssVar('bg')).toBe('#DCEAD6');
});

test('站点样式不影响面板，面板样式不影响站点', async ({ open }) => {
  const reader = await open();
  await reader.thoughts(4);
  await reader.openPanel();
  const heights = () => reader.panel.evaluate((el) => el.offsetHeight);
  const before = await heights();
  await reader.page.addStyleTag({ content: '* { font-size: 40px !important; padding: 30px !important; } button { display: none !important; }' });
  expect(await heights()).toBe(before);
});

test('导出、导入与恢复默认', async ({ open, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const reader = await open({ settings: { themeId: 'lotus', widthMode: '1120px' } });
  await reader.thoughts(4);
  await reader.openPanel();
  await reader.panel.getByText('快捷键与备份').click();
  await reader.panel.getByRole('button', { name: '导出设置' }).click();
  await expect(reader.panel.getByRole('button', { name: '已复制' })).toBeVisible();
  const exported = await reader.page.evaluate(() => navigator.clipboard.readText());

  await reader.panel.getByRole('button', { name: '恢复默认' }).click();
  expect((await reader.saved()).themeId).toBe('lotus');
  await reader.panel.getByRole('button', { name: '再点一次，恢复默认' }).click();
  await expect.poll(() => reader.cssVar('bg')).toBe('#F5EFE0');

  await reader.panel.getByRole('button', { name: '导入设置' }).click();
  await reader.panel.getByLabel('粘贴导出的设置').fill('{"乱写":1}');
  await reader.panel.getByRole('button', { name: '导入', exact: true }).click();
  await expect(reader.panel.getByRole('alert')).toHaveText('这不是导出的设置，请重新复制完整内容。');
  await reader.panel.getByLabel('粘贴导出的设置').fill(exported);
  await reader.panel.getByRole('button', { name: '导入', exact: true }).click();
  await expect.poll(() => reader.cssVar('bg')).toBe('#F4EAE8');
  expect(await reader.cssVar('scroll-width')).toBe('1120px');
});

test('小窗口：面板完整留在视口内', async ({ open }) => {
  const reader = await open();
  await reader.thoughts(4);
  for (const size of [{ width: 1280, height: 600 }, { width: 420, height: 700 }]) {
    await reader.page.setViewportSize(size);
    await reader.page.keyboard.press('Alt+w');
    await reader.panel.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
    const box = await reader.panel.boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(size.width);
    expect(box.y + box.height).toBeLessThanOrEqual(size.height);
    await reader.page.keyboard.press('Escape');
  }
});
