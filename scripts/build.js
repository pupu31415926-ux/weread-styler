/**
 * 把 src/ 打包成单个可读的用户脚本。
 *
 *   npm run build          生成 .user.js 与 .meta.js
 *   npm run check:build    只比对，已提交的产物与源码不一致时报错（CI 使用）
 */
import { readFile, writeFile } from 'node:fs/promises';
import { rollup } from 'rollup';
import { metadata } from '../src/metadata.js';

const root = new URL('../', import.meta.url);
const NAME = 'weread-style-thoughts';

const { version } = JSON.parse(await readFile(new URL('package.json', root), 'utf8'));

/** CSS 以字符串形式内联；去掉注释，保留换行，方便在开发者工具里查看 */
const cssText = {
  name: 'css-text',
  /** @param {string} code @param {string} id */
  transform(code, id) {
    if (!id.endsWith('.css')) return null;
    const css = code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\n{2,}/g, '\n').trim();
    const literal = css.replace(/[\\`]|\$\{/g, '\\$&');
    return { code: `export default \`\n${literal}\n\`;`, map: null };
  },
};

/** 指向其他模块的类型别名合并后不再有意义，去掉以免干扰阅读 */
const typeAliases = {
  name: 'type-aliases',
  /** @param {string} code @param {string} id */
  transform: (code, id) =>
    id.endsWith('.js') ? { code: code.replace(/^\/\*\* @typedef \{(?:import|ReturnType)[^\n]*\*\/\n/gm, ''), map: null } : null,
};

const versionConstant = {
  name: 'version-constant',
  /** @param {string} code */
  transform: (code) => (code.includes('__VERSION__') ? { code: code.replaceAll('__VERSION__', `'${version}'`), map: null } : null),
};

function header() {
  const entries = metadata(version);
  const width = Math.max(...entries.map(([key]) => key.length)) + 2;
  const lines = entries.map(([key, value]) => `// @${key.padEnd(width)}${value}`.trimEnd());
  return ['// ==UserScript==', ...lines, '// ==/UserScript==', ''].join('\n');
}

async function bundle() {
  const build = await rollup({
    input: new URL('src/main.js', root).pathname,
    plugins: [cssText, typeAliases, versionConstant],
    onwarn(warning) {
      throw new Error(warning.message);
    },
  });
  const { output } = await build.generate({
    format: 'iife',
    indent: '  ',
    generatedCode: { preset: 'es2015' },
  });
  await build.close();
  const notice = '// 本文件由 src/ 构建生成。修改请改源码后运行 npm run build，说明见 CONTRIBUTING.md\n';
  return `${header()}\n${notice}\n${output[0].code}`;
}

const outputs = {
  [`${NAME}.user.js`]: await bundle(),
  [`${NAME}.meta.js`]: header(),
};

const checking = process.argv.includes('--check');
let stale = false;
for (const [file, content] of Object.entries(outputs)) {
  const path = new URL(file, root);
  if (!checking) {
    await writeFile(path, content);
    console.log(`${file}  ${(Buffer.byteLength(content) / 1024).toFixed(1)} KB`);
  } else if ((await readFile(path, 'utf8').catch(() => '')) !== content) {
    stale = true;
    console.error(`${file} 与源码不一致，请运行 npm run build 后一并提交`);
  }
}
if (stale) process.exitCode = 1;
else if (checking) console.log('构建产物与源码一致');
