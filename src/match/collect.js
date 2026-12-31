import { report } from '../util/log.js';

/**
 * @typedef {import('./library.js').Library} Library
 * @typedef {import('./library.js').Underline} Underline
 * @typedef {import('./locate.js').Quote} Quote
 */

const BATCH = 10;
const WORKERS = 2;
/** 一次最多发出这么多个核对请求 */
const MAX_REQUESTS = 80;
const MAX_FAILURES = 3;

/**
 * 同时最多运行 limit 个任务。单个失败时留空，全部失败时抛出。
 * @template T, R
 * @param {T[]} items @param {number} limit @param {(item: T) => Promise<R>} task @param {AbortSignal} signal
 * @returns {Promise<(R | null)[]>}
 */
export async function mapLimited(items, limit, task, signal) {
  /** @type {(R | null)[]} */
  const results = items.map(() => null);
  let next = 0;
  let failures = 0;
  /** @type {unknown} */
  let lastError;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        try {
          results[i] = await task(items[i]);
        } catch (error) {
          signal.throwIfAborted();
          failures++;
          lastError = error;
        }
      }
    })
  );
  if (items.length && failures === items.length) throw lastError;
  return results;
}

/**
 * 分批取回划线原文，按给定的先后顺序，每取回一批就通知一次。
 * 一条都没取到时抛出错误；取到一部分后出错，保留已有的。
 * @template {{ chapterUid: number } & Underline} T
 * @param {Library} library @param {string} bookId @param {T[]} items @param {AbortSignal} signal
 * @param {(quotes: Quote[], answered: T[]) => void} onBatch
 */
export async function collectQuotes(library, bookId, items, signal, onBatch) {
  const queue = [...items];
  /** 接口可能限制一次询问的数量，发现只答复了一部分时随之调小 */
  let size = BATCH;
  let requests = 0;
  let failures = 0;
  let received = 0;
  /** @type {unknown} */
  let lastError;

  /** 同一次请求只能问同一章，把后面同一章的也一起带上 */
  const takeBatch = () => {
    const uid = queue[0]?.chapterUid;
    /** @type {T[]} */
    const batch = [];
    for (let i = 0; i < queue.length && batch.length < size; ) {
      if (queue[i].chapterUid === uid) batch.push(...queue.splice(i, 1));
      else i++;
    }
    return batch;
  };
  const worker = async () => {
    while (queue.length && failures < MAX_FAILURES && requests < MAX_REQUESTS) {
      const batch = takeBatch();
      requests++;
      try {
        const { quotes, missing } = await library.quotes(bookId, batch[0].chapterUid, batch, signal);
        signal.throwIfAborted();
        // 单独询问仍没有答复的，不再追问
        const retry = batch.length > 1 ? batch.filter((item) => missing.includes(item)) : [];
        if (retry.length) {
          size = Math.min(size, batch.length - retry.length || Math.ceil(batch.length / 2));
          queue.unshift(...retry);
        }
        received += quotes.length;
        onBatch(quotes, batch.filter((item) => !retry.includes(item)));
      } catch (error) {
        signal.throwIfAborted();
        failures++;
        lastError = error;
      }
    }
  };
  await Promise.all(Array.from({ length: WORKERS }, worker));
  if (!failures) return;
  if (!received) throw lastError;
  report('match.quotes', lastError);
}
