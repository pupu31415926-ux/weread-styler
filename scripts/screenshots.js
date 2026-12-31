/** 生成 README 使用的截图。界面有可见改动时运行 npm run screenshots 更新 */
import { readFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';
import { PAPERS } from '../src/color/presets.js';
import { importedBook } from '../tests/fixture/imported.js';
import { createSite, reader } from '../tests/fixture/site.js';

const script = await readFile(new URL('../weread-style-thoughts.user.js', import.meta.url), 'utf8');
const output = (name) => new URL(`../docs/images/${name}.png`, import.meta.url).pathname;
const browser = await chromium.launch();

async function open({ settings, width = 1360, height = 850, scale = 1.5, ...options } = {}) {
  const site = createSite(options);
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: scale, locale: 'zh-CN' });
  await context.route('https://weread.qq.com/**', async (route) => {
    const r = await site.handle(new URL(route.request().url()), route.request().postData());
    if (r) await route.fulfill({ status: r.status, contentType: `${r.type}; charset=utf-8`, body: r.body });
  });
  const page = await context.newPage();
  if (settings) {
    await page.addInitScript((s) => localStorage.setItem('wr_style_thoughts_settings_v1', JSON.stringify(s)), settings);
  }
  await page.addInitScript({ content: script });
  await page.goto(`https://weread.qq.com${reader()}`);
  await page.waitForFunction(() => /** @type {any} */ (window).__wrStyleThoughtsEnhancer.status.thoughts.phase === 'ready');
  await page.waitForTimeout(300);
  return page;
}

const base = { followDayNight: true, widthMode: '1000px', keepBookColors: true };

// 设置面板
{
  const page = await open({ settings: base });
  await page.getByRole('button', { name: '阅读样式' }).click();
  await page.waitForTimeout(400);
  await page.screenshot({ path: output('panel') });
  await page.context().close();
}

// 拖动页面标尺
{
  const page = await open({ settings: { ...base, themeId: 'mist', followDayNight: false } });
  await page.getByRole('button', { name: '阅读样式' }).click();
  const box = await page.locator('.ruler').boundingBox();
  const at = (px) => box.x + box.width / 2 + (px / 1360) * (box.width / 2);
  await page.mouse.move(at(1000), box.y + 24);
  await page.mouse.down();
  await page.mouse.move(at(860), box.y + 24, { steps: 6 });
  await page.waitForTimeout(400);
  await page.screenshot({ path: output('width') });
  await page.context().close();
}

// 书友想法
{
  const page = await open({ settings: { ...base, themeId: 'sage', followDayNight: false } });
  const { x, y } = await page.evaluate(() => {
    const box = document.querySelector('.wrp-thoughts').getBoundingClientRect();
    return { x: box.left + 420, y: box.top + 76 };
  });
  await page.mouse.move(x, y);
  await page.waitForSelector('.wrp-hit');
  await page.mouse.click(x, y);
  await page.waitForTimeout(500);
  await page.screenshot({ path: output('thoughts') });
  await page.context().close();
}

// 自己导入的书
{
  const page = await open({ settings: base, ...importedBook });
  await page.getByRole('button', { name: '阅读样式' }).click();
  await page.waitForTimeout(400);
  await page.screenshot({ path: output('imported') });
  await page.context().close();
}

// 全部纸张
{
  const custom = { id: 'custom', name: '自定义', bg: '#E8E0EF', text: '#2E2438' };
  const tiles = [];
  for (const { id, name, bg, text } of [...PAPERS, custom]) {
    const page = await open({
      settings: { ...base, themeId: id, customBg: bg, customText: text, followDayNight: false, widthMode: 'custom', customWidthVal: 560 },
      night: id.endsWith('_dark'),
      width: 1000,
      height: 800,
      scale: 1.5,
    });
    const clip = { x: 254, y: 96, width: 492, height: 356 };
    tiles.push({ name, bg, text, image: (await page.screenshot({ clip })).toString('base64') });
    await page.context().close();
  }
  const context = await browser.newContext({ viewport: { width: 1360, height: 100 }, deviceScaleFactor: 1.5 });
  const page = await context.newPage();
  await page.setContent(`<style>
    body { display: grid; margin: 0; grid-template-columns: repeat(4, 1fr); }
    figure { margin: 0; }
    img { display: block; width: 100%; }
    figcaption { padding: 6px 0 20px; font: 17px "Noto Serif CJK SC", "Songti SC", serif; text-align: center; }
  </style>${tiles
    .map(({ name, bg, text, image }) => `<figure style="background:${bg};color:${text}"><img src="data:image/png;base64,${image}"><figcaption>${name}</figcaption></figure>`)
    .join('')}`);
  await page.locator('body').screenshot({ path: output('papers') });
  await context.close();
}

await browser.close();
