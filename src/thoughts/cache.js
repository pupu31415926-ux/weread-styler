/**
 * 按章节缓存想法范围，来回翻章时不必重复请求。
 * 有数量上限与有效期，过期后重新获取，读者能看到新增的想法。
 * @template T
 */
export class ChapterCache {
  /** @param {number} capacity @param {number} ttl 毫秒 @param {() => number} [now] */
  constructor(capacity, ttl, now = Date.now) {
    this.capacity = capacity;
    this.ttl = ttl;
    this.now = now;
    /** @type {Map<string, { value: T, at: number }>} */
    this.entries = new Map();
  }

  /** @param {string} key @returns {T | undefined} */
  get(key) {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    this.entries.delete(key);
    if (this.now() - entry.at > this.ttl) return undefined;
    this.entries.set(key, entry); // 移到末尾，表示最近使用
    return entry.value;
  }

  /** @param {string} key @param {T} value */
  set(key, value) {
    this.entries.delete(key);
    this.entries.set(key, { value, at: this.now() });
    if (this.entries.size > this.capacity) {
      this.entries.delete(/** @type {string} */ (this.entries.keys().next().value));
    }
  }

  /** @param {string} key */
  delete(key) {
    this.entries.delete(key);
  }

  /** @param {(key: string) => boolean} matches */
  deleteWhere(matches) {
    for (const key of [...this.entries.keys()]) if (matches(key)) this.entries.delete(key);
  }
}
