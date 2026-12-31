import { report } from '../util/log.js';
import { sanitize } from './schema.js';

/** @typedef {import('./schema.js').Settings} Settings */
/**
 * @typedef {{ transition?: boolean, lazy?: boolean }} ChangeMeta
 *   transition 表示这次变化适合用渐变呈现；lazy 表示连续拖动中的高频预览，订阅者可按帧合并界面更新
 * @typedef {(changed: Set<string>, settings: Settings, meta: ChangeMeta) => void} Listener
 */

/** 沿用 1.x 的键名，升级后设置不丢失 */
export const STORAGE_KEY = 'wr_style_thoughts_settings_v1';
const SAVE_DELAY = 280;

/** @param {Settings} a @param {Settings} b */
function diffKeys(a, b) {
  const changed = new Set();
  for (const key of /** @type {(keyof Settings)[]} */ (Object.keys(b))) {
    const va = a[key];
    const vb = b[key];
    if (va === vb) continue;
    if (typeof va !== 'object' || JSON.stringify(va) !== JSON.stringify(vb)) changed.add(key);
  }
  return changed;
}

/**
 * 设置的唯一数据源。界面、其他标签页、导入与重置都只通过它改动设置，
 * 订阅者根据变化的字段决定要做什么，因此不会出现「改了设置却忘记刷新」的情况。
 * @param {Storage | null} storage
 */
export function createSettingsStore(storage) {
  /** @type {Set<Listener>} */
  const listeners = new Set();
  let current = load();
  let saveTimer = 0;

  function load() {
    try {
      return sanitize(JSON.parse(storage?.getItem(STORAGE_KEY) || '{}'));
    } catch (error) {
      report('settings.load', error);
      return sanitize({});
    }
  }

  function save() {
    clearTimeout(saveTimer);
    saveTimer = 0;
    try {
      storage?.setItem(STORAGE_KEY, JSON.stringify(current));
    } catch (error) {
      report('settings.save', error);
    }
  }

  /** 立即写入尚未保存的改动 */
  function flush() {
    if (saveTimer) save();
  }

  /** @param {Settings} next @param {ChangeMeta} meta */
  function commit(next, meta) {
    const changed = diffKeys(current, next);
    if (!changed.size) return false;
    current = next;
    for (const listener of listeners) {
      try {
        listener(changed, current, meta);
      } catch (error) {
        report('settings.listener', error);
      }
    }
    return true;
  }

  return {
    get: () => current,

    /**
     * @param {Partial<Settings>} patch
     * @param {ChangeMeta} [options] lazy 用于拖动等连续变化，合并写入与界面重算
     */
    patch(patch, { lazy = false, ...meta } = {}) {
      const changed = commit(sanitize({ ...current, ...patch }), { ...meta, lazy });
      if (!lazy) {
        if (changed || saveTimer) save();
      } else if (changed) {
        clearTimeout(saveTimer);
        saveTimer = window.setTimeout(save, SAVE_DELAY);
      }
    },

    /** 整套替换，用于导入与恢复默认。缺少的字段取默认值，而不是沿用当前设置 @param {unknown} data */
    replace(data) {
      commit(sanitize(data), { transition: true });
      save();
    },

    /** 其他标签页写入后同步过来，不再回写 @param {string | null} json */
    acceptExternal(json) {
      if (!json) return;
      try {
        commit(sanitize(JSON.parse(json)), {});
      } catch (error) {
        report('settings.external', error);
      }
    },

    /** @param {Listener} listener */
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    flush,
  };
}

/** @typedef {ReturnType<typeof createSettingsStore>} SettingsStore */
