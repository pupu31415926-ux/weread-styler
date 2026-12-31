import { startApp } from './app.js';

const GLOBAL = '__wrStyleThoughtsEnhancer';
const w = /** @type {any} */ (window);

// 同时装了两份脚本时只运行先加载的那份
if (!w[GLOBAL]) w[GLOBAL] = startApp(__VERSION__);
