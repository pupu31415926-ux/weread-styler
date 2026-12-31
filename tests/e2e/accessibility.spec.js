import AxeBuilder from '@axe-core/playwright';
import { importedBook } from '../fixture/imported.js';
import { BOOK_IMPORTED, expect, reader as readerUrl, test } from './helpers.js';

/** 只检查脚本自己的界面，不评价仿真站点 */
async function violations(reader) {
  await reader.page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));
  const { violations: found } = await new AxeBuilder({ page: reader.page }).include('#wrp-ui').analyze();
  return found.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.flat().at(-1)).join(', ')}`);
}

for (const themeId of ['default', 'parchment', 'sage', 'almond', 'mist', 'lotus', 'pine_dark', 'slate_dark']) {
  test(`设置面板通过 axe 检查：${themeId}`, async ({ open }) => {
    const reader = await open({ settings: { themeId }, night: themeId.endsWith('_dark') });
    await reader.thoughts(4);
    await reader.openPanel();
    await reader.panel.getByText('快捷键与备份').click();
    expect(await violations(reader)).toEqual([]);
  });
}

test('想法浮层通过 axe 检查', async ({ open }) => {
  const reader = await open({ hideModules: true });
  await reader.thoughts(4);
  await reader.clickThought('36-68');
  await expect(reader.drawer).toBeVisible();
  expect(await violations(reader)).toEqual([]);
});

for (const themeId of ['default', 'parchment', 'pine_dark']) {
  test(`对应书目与搜索结果通过 axe 检查：${themeId}`, async ({ open }) => {
    const reader = await open({ ...importedBook, url: readerUrl(BOOK_IMPORTED), settings: { themeId }, night: themeId.endsWith('_dark') });
    await reader.thoughts(4);
    await reader.openPanel();
    await reader.panel.getByRole('button', { name: '更换' }).click();
    await expect(reader.panel.locator('.books button').first()).toBeVisible();
    expect(await violations(reader)).toEqual([]);
  });
}
