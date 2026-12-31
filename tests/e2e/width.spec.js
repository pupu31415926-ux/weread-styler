import { expect, test } from './helpers.js';

const contentWidth = (reader) => reader.page.locator('.app_content').evaluate((el) => el.offsetWidth);

/** 画布排版宽度应等于容器内宽，否则文字会溢出或留白 */
async function expectLaidOutAt(reader, width) {
  await expect.poll(() => contentWidth(reader)).toBe(width);
  await expect.poll(() => reader.fixture((f) => f.reader.layoutWidth)).toBe(width - 148);
}

test('默认 1280px，选择常用宽度后重新排版并回到原来的位置', async ({ open }) => {
  const reader = await open();
  await reader.thoughts(4);
  await expectLaidOutAt(reader, 1280);
  await reader.openPanel();
  await reader.panel.getByText('1000', { exact: true }).click();
  await expectLaidOutAt(reader, 1000);
  await expect.poll(() => reader.fixture((f) => f.restored)).toEqual([321]);
});

test('排版进行中连续切换宽度，最终以最后一次为准', async ({ open }) => {
  const reader = await open({ relayoutMs: 500 });
  await reader.thoughts(4);
  await reader.openPanel();
  await reader.panel.getByText('1120', { exact: true }).click();
  await reader.page.waitForTimeout(200);
  await reader.panel.getByText('800', { exact: true }).click();
  await expectLaidOutAt(reader, 800);
  await expect.poll(() => reader.fixture((f) => f.restored.at(-1))).toBe(321);
});

test('拖动标尺：页面上实时显示边线，松手后才排版，靠近常用宽度时吸附', async ({ open }) => {
  const reader = await open();
  await reader.thoughts(4);
  await reader.openPanel();
  const box = await reader.panel.locator('.ruler').boundingBox();
  const at = (px) => box.x + box.width / 2 + (px / 1440) * (box.width / 2);
  const drawsBefore = await reader.fixture((f) => f.draws);

  await reader.page.mouse.move(at(1280), box.y + 20);
  await reader.page.mouse.down();
  await reader.page.mouse.move(at(900), box.y + 20, { steps: 8 });
  const guides = reader.page.locator('.guides');
  await expect(guides).toBeVisible();
  await expect(guides).toHaveText('900px');
  await expect(reader.panel.getByText('900px')).toBeVisible();
  expect(await contentWidth(reader)).toBe(1280);
  expect(await reader.fixture((f) => f.draws)).toBe(drawsBefore);

  await reader.page.mouse.move(at(1008), box.y + 20, { steps: 4 });
  await expect(guides).toHaveText('1000px');
  await reader.page.mouse.up();
  await expect(guides).toBeHidden();
  await expectLaidOutAt(reader, 1000);
});

test('标尺支持键盘', async ({ open }) => {
  const reader = await open();
  await reader.thoughts(4);
  await reader.openPanel();
  const slider = reader.panel.getByRole('slider', { name: '页面宽度' });
  await slider.focus();
  await slider.press('ArrowLeft');
  expect((await reader.saved()).customWidthVal).toBe(1270);
});

test('自定义数值：超限收回，清空时沿用当前值，换单位时宽度基本不变', async ({ open }) => {
  const reader = await open();
  await reader.thoughts(4);
  await reader.openPanel();
  const input = reader.panel.getByLabel('自定义宽度');
  await input.fill('900');
  await input.press('Enter');
  await expectLaidOutAt(reader, 900);
  await input.fill('');
  await input.press('Enter');
  await expect(input).toHaveValue('900');
  await input.fill('99999');
  await input.press('Enter');
  await expect(input).toHaveValue('2400');
  await input.fill('900');
  await input.press('Enter');
  await reader.panel.getByText('%', { exact: true }).click();
  await expect(input).toHaveValue('63');
  await expect.poll(() => contentWidth(reader)).toBeGreaterThan(880);
});

test('窗口放不下时说明实际宽度，按钮栏始终在窗口内', async ({ open }) => {
  const reader = await open({ settings: { widthMode: '1440px' } });
  await reader.page.setViewportSize({ width: 1100, height: 800 });
  await reader.thoughts(4);
  await reader.openPanel();
  await expect(reader.panel.getByText('窗口最多容纳 996px')).toBeVisible();
  const box = await reader.entry.boundingBox();
  expect(box.x + box.width).toBeLessThanOrEqual(1100);
});
