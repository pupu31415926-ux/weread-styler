/** @typedef {{ cancel(): void }} Handle */

/**
 * 在浏览器空闲时执行。Safari 没有 requestIdleCallback，退回到短定时器。
 * @param {(deadline: { timeRemaining(): number }) => void} task
 * @param {number} timeout
 * @returns {Handle}
 */
export function whenIdle(task, timeout) {
  if (typeof requestIdleCallback === 'function') {
    const id = requestIdleCallback(task, { timeout });
    return { cancel: () => cancelIdleCallback(id) };
  }
  const id = setTimeout(() => {
    const end = performance.now() + 8;
    task({ timeRemaining: () => Math.max(0, end - performance.now()) });
  }, 48);
  return { cancel: () => clearTimeout(id) };
}

/**
 * 同一帧内的多次调用合并为一次。
 * @param {() => void} task
 * @returns {{ schedule(): void, cancel(): void, readonly pending: boolean }}
 */
export function perFrame(task) {
  let id = 0;
  return {
    schedule() {
      if (id) return;
      id = requestAnimationFrame(() => {
        id = 0;
        task();
      });
    },
    cancel() {
      if (id) cancelAnimationFrame(id);
      id = 0;
    },
    get pending() {
      return id !== 0;
    },
  };
}

/**
 * 站内 Vuex action 不接受 AbortSignal，单靠 abort() 无法让它超时，
 * 因此用竞速保证等待一定会结束。
 * @template T
 * @param {Promise<T>} promise
 * @param {number} ms
 * @param {AbortController} [controller]
 * @returns {Promise<T>}
 */
export function withTimeout(promise, ms, controller) {
  /** @type {ReturnType<typeof setTimeout>} */
  let timer;
  /** @type {Promise<never>} */
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const error = new Error(`超过 ${ms}ms 未响应`);
      error.name = 'TimeoutError';
      reject(error);
      controller?.abort();
    }, ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}
