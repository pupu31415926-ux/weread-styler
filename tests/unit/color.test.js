import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AA, contrastAgainst, fitToBackgrounds } from '../../src/color/contrast.js';
import { derivePalette } from '../../src/color/palette.js';
import { PAPERS } from '../../src/color/presets.js';
import { contrast, hexToRgb, maxChroma, oklchToRgb, rgbToHex, rgbToOklch } from '../../src/color/space.js';
import { createTextMapper, isChromatic, parseCanvasColor } from '../../src/color/text-mapper.js';

/** 固定种子的伪随机数，失败时可以复现 */
function random(seed) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
}
const randomHex = (next) => rgbToHex({ r: next() * 255, g: next() * 255, b: next() * 255 });

/** 逐个比较的直接写法，用来核对实现 */
const minContrast = (color, backgrounds) => Math.min(...backgrounds.map((bg) => contrast(color, bg)));

const hueGap = (a, b) => {
  const d = Math.abs(rgbToOklch(a).h - rgbToOklch(b).h) * (180 / Math.PI);
  return Math.min(d, 360 - d);
};

test('对比度与 WCAG 参考值一致', () => {
  assert.equal(contrast(hexToRgb('#000000'), hexToRgb('#FFFFFF')), 21);
  assert.ok(Math.abs(contrast(hexToRgb('#767676'), hexToRgb('#FFFFFF')) - 4.54) < 0.01);
});

test('contrastAgainst 与逐个比较的结果一致', () => {
  const next = random(3);
  for (let i = 0; i < 2000; i++) {
    const backgrounds = Array.from({ length: 1 + (i % 6) }, () => hexToRgb(randomHex(next)));
    const color = hexToRgb(randomHex(next));
    assert.ok(Math.abs(contrastAgainst(backgrounds)(color) - minContrast(color, backgrounds)) < 1e-9);
  }
});

test('sRGB 与 OKLCH 往返无损', () => {
  const next = random(1);
  for (let i = 0; i < 2000; i++) {
    const hex = randomHex(next);
    assert.equal(rgbToHex(oklchToRgb(rgbToOklch(hexToRgb(hex)))), hex);
  }
});

test('OKLab 与公开参考值一致', () => {
  const { l, c } = rgbToOklch(hexToRgb('#FF0000'));
  assert.ok(Math.abs(l - 0.628) < 0.001 && Math.abs(c - 0.2577) < 0.001);
  assert.ok(maxChroma(0.628, rgbToOklch(hexToRgb('#FF0000')).h) >= 0.2577 - 0.002);
});

test('fitToBackgrounds：已清晰的颜色原样返回', () => {
  const wine = hexToRgb('#7D0022');
  assert.equal(fitToBackgrounds(wine, [hexToRgb('#F5EFE0')]), wine);
});

test('fitToBackgrounds：任意颜色与背景都能达标，且色相基本不变', () => {
  const next = random(7);
  for (let i = 0; i < 3000; i++) {
    const color = hexToRgb(randomHex(next));
    const bg = hexToRgb(randomHex(next));
    const fitted = fitToBackgrounds(color, [bg]);
    assert.ok(contrast(fitted, bg) >= AA, `${rgbToHex(color)} 于 ${rgbToHex(bg)} 得到 ${rgbToHex(fitted)}`);
    // 彩度很低时 8 位取整会让色相失去意义，只检查肉眼能分辨颜色的情况
    if (rgbToOklch(color).c > 0.06 && rgbToOklch(fitted).c > 0.06) {
      assert.ok(hueGap(color, fitted) < 6, `${rgbToHex(color)} → ${rgbToHex(fitted)} 色相偏移过大`);
    }
  }
});

test('预设配色：所有派生的文字与强调色在每一种表面上都达到 AA', () => {
  const surfaces = ['bg', 'outer-bg', 'btn-bg', 'panel-bg', 'card-bg', 'subtle-fill'];
  for (const paper of PAPERS) {
    for (const blend of /** @type {const} */ (['tinted', 'flat'])) {
      const { vars } = derivePalette(paper.bg, paper.text, blend);
      for (const ink of ['text', 'text-sec', 'text-muted', 'accent']) {
        const ratio = minContrast(hexToRgb(vars[ink]), surfaces.map((s) => hexToRgb(vars[s])));
        assert.ok(ratio >= AA, `${paper.name}（${blend}）的 ${ink} 只有 ${ratio.toFixed(2)}`);
      }
      assert.ok(contrast(hexToRgb(vars['on-accent']), hexToRgb(vars.accent)) >= AA);
    }
  }
});

test('任意自定义配色：次要文字不会比正文更难看清', () => {
  const next = random(42);
  for (let i = 0; i < 1500; i++) {
    const bg = randomHex(next);
    const text = randomHex(next);
    const { vars } = derivePalette(bg, text, 'tinted');
    const surfaces = [vars.bg, vars['panel-bg'], vars['card-bg']].map(hexToRgb);
    const body = minContrast(hexToRgb(vars.text), surfaces);
    for (const ink of ['text-sec', 'text-muted']) {
      const ratio = minContrast(hexToRgb(vars[ink]), surfaces);
      assert.ok(ratio >= Math.min(AA, body) - 0.01, `${bg}/${text} 的 ${ink}：${ratio}，正文 ${body}`);
    }
  }
});

test('任意自定义配色：设置面板自己的文字始终看得清', () => {
  const next = random(99);
  const white = hexToRgb('#FFFFFF');
  const black = hexToRgb('#000000');
  for (let i = 0; i < 3000; i++) {
    const { vars } = derivePalette(randomHex(next), randomHex(next), i % 2 ? 'tinted' : 'flat');
    const surfaces = ['panel-bg', 'card-bg', 'subtle-fill'].map((s) => hexToRgb(vars[s]));
    // 极少数中等明度的底色上，连纯黑纯白都差一点到 4.5，这时应取两者中更好的
    const best = Math.max(minContrast(white, surfaces), minContrast(black, surfaces));
    for (const ink of ['ui-text', 'ui-text-sec']) {
      const ratio = minContrast(hexToRgb(vars[ink]), surfaces);
      assert.ok(ratio >= Math.min(AA, best) - 0.01, `${vars.bg}/${vars.text} 的 ${ink}：${ratio.toFixed(2)}`);
      assert.ok(ratio > 3.5, `${vars.bg}/${vars.text} 的 ${ink}：${ratio.toFixed(2)}`);
    }
  }
});

test('parseCanvasColor 识别 Canvas 会返回的各种写法', () => {
  assert.deepEqual(parseCanvasColor('#212832'), { r: 33, g: 40, b: 50, a: 1 });
  assert.deepEqual(parseCanvasColor('rgba(33, 40, 50, 0.5)'), { r: 33, g: 40, b: 50, a: 0.5 });
  assert.deepEqual(parseCanvasColor('color(srgb 1 0 0.2 / 0.4)'), { r: 255, g: 0, b: 51, a: 0.4 });
  assert.equal(parseCanvasColor('nonsense'), null);
});

test('彩色文字识别：真实网站上的标题命中，正文与灰阶不命中', () => {
  for (const hex of ['#F9DBE5', '#7D0022', '#FFD700']) assert.ok(isChromatic(hexToRgb(hex)), hex);
  for (const hex of ['#212832', '#D2D3D5', '#333333', '#8A8C90', '#FFFFFF']) assert.ok(!isChromatic(hexToRgb(hex)), hex);
});

test('文字映射：正文、注释、高亮蓝、半透明各归其位', () => {
  const palette = derivePalette('#F5EFE0', '#2C241B', 'tinted');
  const map = createTextMapper(palette, false);
  const { vars } = palette;
  assert.equal(map('#212832'), vars.text.toLowerCase());
  assert.equal(map('#8a8c90'), vars['text-sec'].toLowerCase());
  assert.equal(map('#1b88ee'), vars.accent.toLowerCase());
  assert.equal(map('#7d0022'), vars.text.toLowerCase());
  assert.equal(map('rgba(33, 40, 50, 0.5)'), 'rgba(44, 36, 27, 0.5)');
});

test('文字映射：保留原书彩色时只改看不清的', () => {
  const map = createTextMapper(derivePalette('#F5EFE0', '#2C241B', 'tinted'), true);
  assert.equal(map('#7d0022'), '#7d0022');
  assert.equal(map('#212832'), '#2c241b');
  const title = map('#f9dbe5');
  assert.notEqual(title, '#f9dbe5');
  assert.ok(contrast(hexToRgb(title), hexToRgb('#F5EFE0')) >= AA);
});
