/**
 * 新旧脚本对照测量。
 *
 *   node scripts/bench.js 旧版.user.js [新版.user.js]
 *
 * 数字来自仿真页面，只用于比较两个版本，不代表真实网站上的绝对耗时。
 */
import { readFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';
import { createSite, reader } from '../tests/fixture/site.js';

const files = process.argv.slice(2);
if (files.length === 1) files.push(new URL('../weread-style-thoughts.user.js', import.meta.url).pathname);
const ROUNDS = 5;
const THOUGHTS = 600;
const median = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];

const ranges = Array.from({ length: THOUGHTS }, (_, i) => ({ range: `${i * 24 + 5}-${i * 24 + 5 + 10 + (i % 5) * 12}` }));

async function measure(browser, script) {
  const site = createSite({
    repeat: 40,
    extraModules: 3000,
    loadMs: 300,
    api: { underlines: () => ({ data: { underlines: ranges } }) },
  });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await context.route('https://weread.qq.com/**', async (route) => {
    const r = await site.handle(new URL(route.request().url()));
    await route.fulfill({ status: r.status, contentType: `${r.type}; charset=utf-8`, body: r.body });
  });
  const page = await context.newPage();
  await page.addInitScript(() => {
    const w = /** @type {any} */ (window);
    // 记录每个空闲任务占用主线程的时间
    w.__idle = [];
    const native = w.requestIdleCallback;
    w.requestIdleCallback = (/** @type {any} */ task, /** @type {any} */ options) =>
      native.call(w, (/** @type {any} */ deadline) => {
        const start = performance.now();
        task(deadline);
        w.__idle.push(performance.now() - start);
      }, options);
    w.__evalStart = performance.now();
  });
  await page.addInitScript({ content: script });
  await page.addInitScript(() => {
    const w = /** @type {any} */ (window);
    w.__evalMs = performance.now() - w.__evalStart;
  });
  await page.goto(`https://weread.qq.com${reader()}`);
  await page.waitForFunction(() => /** @type {any} */ (window).__wrStyleThoughtsEnhancer.status.site?.nativePanel ?? /** @type {any} */ (window).__wrStyleThoughtsEnhancer.status.hasNativePanel, null, { timeout: 30_000 });
  await page.waitForTimeout(300);

  const result = await page.evaluate(() => {
    const w = /** @type {any} */ (window);
    const status = w.__wrStyleThoughtsEnhancer.status;
    const layer = document.querySelector('.wrp-thoughts, .wrp-public-underlines-layer');

    // 把原生绘制换成空函数后再量，得到的就是脚本自身的开销
    const context = /** @type {any} */ (document.querySelector('.wr_canvasContainer canvas')).getContext('2d');
    context.font = '1px sans-serif';
    context.fillStyle = '#212832';
    const plain = document.createElement('canvas').getContext('2d');
    plain.font = '1px sans-serif';
    const loop = (/** @type {any} */ c) => {
      const start = performance.now();
      for (let i = 0; i < 30000; i++) c.fillText('', 0, 0);
      return performance.now() - start;
    };
    for (let i = 0; i < 4; i++) { loop(context); loop(plain); }
    return {
      启动执行: w.__evalMs,
      单次最长阻塞: Math.max(...w.__idle),
      绘制划线: status.perf.drawMs ?? status.perf.lastUnderlineRenderMs,
      划线节点数: layer ? layer.querySelectorAll('*').length : 0,
      三万字着色: loop(context) - loop(plain),
    };
  });
  await context.close();
  return result;
}

const browser = await chromium.launch();
const table = {};
for (const file of files) {
  const script = await readFile(file, 'utf8');
  const version = script.match(/@version\s+(\S+)/)?.[1] ?? file;
  const runs = [];
  for (let i = 0; i < ROUNDS; i++) runs.push(await measure(browser, script));
  table[version] = Object.fromEntries(Object.keys(runs[0]).map((k) => [k, Number(median(runs.map((r) => r[k])).toFixed(1))]));
}
await browser.close();
console.table(table);
