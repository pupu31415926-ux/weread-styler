/**
 * 本地预览：在仿真阅读器里运行当前构建的脚本，不需要登录微信读书。
 *
 *   npm run demo        然后打开 http://localhost:4173
 *
 * 改完源码重新 npm run build，刷新页面即可看到效果。
 * IMPORTED=1 npm run demo 预览读自己导入的书时按原文匹配想法。
 */
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { importedBook } from '../tests/fixture/imported.js';
import { createSite, reader } from '../tests/fixture/site.js';

const PORT = Number(process.env.PORT ?? 4173);
const SCRIPT = new URL('../weread-style-thoughts.user.js', import.meta.url);
const site = createSite({ injected: '<script src="/script.user.js"></script>', repeat: 6, ...(process.env.IMPORTED && importedBook) });

createServer(async (request, response) => {
  const url = new URL(request.url ?? '/', `http://localhost:${PORT}`);
  if (url.pathname === '/') return response.writeHead(302, { location: reader() }).end();
  /** @type {Buffer[]} */
  const body = [];
  for await (const part of request) body.push(part);
  const result =
    url.pathname === '/script.user.js'
      ? { status: 200, type: 'text/javascript', body: await readFile(SCRIPT, 'utf8') }
      : await site.handle(url, Buffer.concat(body).toString());
  if (result) response.writeHead(result.status, { 'content-type': `${result.type}; charset=utf-8` }).end(result.body);
}).listen(PORT, () => console.log(`http://localhost:${PORT}`));
