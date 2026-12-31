import { readFile } from 'node:fs/promises';
import { test as base, expect } from '@playwright/test';
import { createSite, reader } from '../fixture/site.js';

export { expect, reader };
export { BOOK_A, BOOK_B, BOOK_IMPORTED, BOOK_IMPORTED_TEXT } from '../fixture/site.js';

/** 环境变量 SCRIPT 可以指向其他版本的脚本，用来做新旧对照 */
export const script = await readFile(process.env.SCRIPT ?? new URL('../../weread-style-thoughts.user.js', import.meta.url), 'utf8');
const KEY = 'wr_style_thoughts_settings_v1';
const ORIGIN = 'https://weread.qq.com';

/**
 * @typedef {Parameters<typeof createSite>[0] & { url?: string, settings?: object, inject?: 'early' | 'late' | 'none' }} OpenOptions
 */

export class ReaderPage {
  /** @param {import('@playwright/test').Page} page @param {ReturnType<typeof createSite>} site */
  constructor(page, site) {
    this.page = page;
    this.calls = site.calls;
    this.panel = page.getByRole('dialog', { name: '阅读样式' });
    this.drawer = page.getByRole('dialog', { name: '热门想法' });
    this.entry = page.getByRole('button', { name: '阅读样式' });
    this.badge = page.locator('.wrp-badge');
  }

  /** 仿真站点记录下来的状态 @template T @param {(f: any) => T} read @returns {Promise<T>} */
  fixture(read) {
    return this.page.evaluate(`(${read})(window.__fixture)`);
  }

  /** 正文画布最近一次绘制实际使用的颜色 */
  colors() {
    return this.page.evaluate(() => /** @type {any} */ (window).__drawnColors());
  }

  /** 清空记录，之后的 colors() 只包含新的绘制 */
  resetColors() {
    return this.page.evaluate(() => /** @type {any} */ (window).__drawnColors.reset());
  }

  /** 眼前的正文实际是什么颜色：读看得见的画布上完全不透明的像素，略去零星的 @returns {Promise<string[]>} */
  ink() {
    return this.page.evaluate(() => {
      /** @type {Map<string, number>} */
      const counts = new Map();
      let total = 0;
      for (const canvas of /** @type {any} */ (window).__fixture.reader?.shownCanvases().filter((/** @type {any} */ c) => c?.width) ?? []) {
        const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
        for (let i = 0; i < data.length; i += 4) {
          if (data[i + 3] !== 255) continue;
          const color = `#${[data[i], data[i + 1], data[i + 2]].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
          counts.set(color, (counts.get(color) ?? 0) + 1);
          total++;
        }
      }
      return [...counts].filter(([, n]) => n > total * 0.02).map(([color]) => color).sort();
    });
  }

  /** @param {string} name */
  cssVar(name) {
    return this.page.evaluate((n) => document.documentElement.style.getPropertyValue(`--wrp-${n}`), name);
  }

  /** @returns {Promise<any>} */
  saved() {
    return this.page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? 'null'), KEY);
  }

  status() {
    return this.page.evaluate(() => /** @type {any} */ (window).__wrStyleThoughtsEnhancer.status);
  }

  /** 等待想法划线完成 @param {number} count */
  async thoughts(count) {
    await expect(this.badge).toHaveText(count ? String(count) : '');
  }

  async openPanel() {
    await this.entry.click();
    await expect(this.panel).toBeVisible();
  }

  /** @param {string} name */
  async pickPaper(name) {
    await this.panel.locator('.papers label', { hasText: name }).click();
  }

  /** 某处想法第一行的中点，坐标相对视口 @param {string} range */
  async pointOf(range) {
    return this.page.evaluate((r) => {
      const { reader: vm } = /** @type {any} */ (window).__fixture;
      const [start, end] = r.split('-').map(Number);
      let objs;
      const native = vm.binaryFindObjIndex;
      vm.binaryFindObjIndex = (/** @type {any} */ list) => ((objs = list), 0);
      vm.findNearestObjByOffset(0);
      vm.binaryFindObjIndex = native;
      const rect = vm.getRectsByContentObjs(objs.slice(start, end))[0];
      const box = vm.$refs.renderTargetContainer.getBoundingClientRect();
      return { x: box.left + rect.x + rect.w / 2, y: box.top + rect.y + rect.h / 2 };
    }, range);
  }

  /** 双栏模式：当前这一屏里某段文字所在的位置 @param {string} text @returns {Promise<{ x: number, right: number, y: number, last: number }>} */
  locate(text) {
    return this.page.evaluate((t) => /** @type {any} */ (window).__fixture.reader.locate(t), text);
  }

  /** 双栏模式：所有虚线，坐标相对视口 @returns {Promise<{ x1: number, x2: number, y: number }[]>} */
  lines() {
    return this.page.evaluate(() => {
      const root = document.querySelector('.wrp-thoughts');
      const d = root?.querySelector('path')?.getAttribute('d') ?? '';
      const box = root?.getBoundingClientRect() ?? { left: 0, top: 0 };
      return [...d.matchAll(/M([\d.-]+) ([\d.-]+)H([\d.-]+)/g)].map((m) => ({ x1: box.left + +m[1], y: box.top + +m[2], x2: box.left + +m[3] }));
    });
  }

  /** @param {'上一页' | '下一页'} label */
  async turn(label) {
    await this.page.getByRole('button', { name: label }).click();
  }

  /** @param {string} range */
  async clickThought(range) {
    const { x, y } = await this.pointOf(range);
    await this.page.mouse.move(x, y);
    await expect(this.page.locator('.wrp-hit').first()).toBeAttached();
    await this.page.mouse.click(x, y);
  }
}

/** @type {import('@playwright/test').TestType<{ open: (options?: OpenOptions) => Promise<ReaderPage> }, {}>} */
export const test = base.extend({
  open: async ({ context }, use) => {
    /** @type {string[]} */
    const errors = [];
    await use(async ({ url = reader(), settings, inject = 'early', ...options } = {}) => {
      const site = createSite(options);
      await context.route(`${ORIGIN}/**`, async (route) => {
        const response = await site.handle(new URL(route.request().url()), route.request().postData());
        // null 表示接口一直不响应
        if (response) await route.fulfill({ status: response.status, contentType: `${response.type}; charset=utf-8`, body: response.body }).catch(() => {});
      });
      const page = await context.newPage();
      page.on('pageerror', (error) => errors.push(error.message));
      await page.addInitScript(() => {
        // 在脚本之前包装原生 fillText，记录画布真正收到的颜色
        const proto = CanvasRenderingContext2D.prototype;
        const native = proto.fillText;
        let seen = new Set();
        proto.fillText = function () {
          seen.add(this.fillStyle);
          return native.apply(this, /** @type {any} */ (arguments));
        };
        const drawn = Object.assign(() => [...seen].sort(), { reset: () => void (seen = new Set()) });
        Object.assign(window, { __drawnColors: drawn });
      });
      if (settings) {
        await page.addInitScript(
          ([key, value]) => localStorage.getItem(key) ?? localStorage.setItem(key, value),
          [KEY, JSON.stringify(settings)]
        );
      }
      if (inject === 'early') await page.addInitScript({ content: script });
      await page.goto(`${ORIGIN}${url}`);
      if (inject === 'late') {
        await page.waitForTimeout(300);
        await page.evaluate(script);
      }
      return new ReaderPage(page, site);
    });
    expect(errors, '页面不应抛出未捕获的异常').toEqual([]);
  },
});
