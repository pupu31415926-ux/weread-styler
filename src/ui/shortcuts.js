const platform = /** @type {any} */ (navigator).userAgentData?.platform ?? navigator.platform ?? '';
const isMac = /Mac|iPhone|iPad|iPod/i.test(platform);
const ALT = isMac ? '⌥ ' : 'Alt + ';

/** @typedef {'panel' | 'next' | 'previous' | 'open' | 'escape'} Action */

/** 用物理键位匹配：macOS 上 Option 加字母会输入特殊字符，event.key 不可靠 @type {Record<string, Action>} */
const BINDINGS = { KeyW: 'panel', KeyJ: 'next', KeyK: 'previous', Enter: 'open' };

/** @type {[string, string][]} */
export const SHORTCUT_LABELS = [
  [`${ALT}W`, '打开或关闭这个面板'],
  [`${ALT}J，${ALT}K`, '跳到下一处、上一处想法'],
  [`${ALT}Enter`, '打开选中的想法'],
];

const NON_TEXT_INPUTS = new Set(['range', 'checkbox', 'radio', 'color', 'button', 'submit', 'reset']);

/** @param {EventTarget | undefined} target */
function isTyping(target) {
  if (!(target instanceof HTMLElement)) return false;
  if (target instanceof HTMLInputElement) return !NON_TEXT_INPUTS.has(target.type);
  return target.matches('textarea, select') || target.isContentEditable || Boolean(target.closest('.ck-content'));
}

/**
 * 把按键事件翻译成动作；不是快捷键，或读者正在输入文字时返回 null。
 * @param {KeyboardEvent} event @returns {Action | null}
 */
export function matchShortcut(event) {
  if (event.isComposing || event.ctrlKey || event.metaKey || event.shiftKey) return null;
  if (event.key === 'Escape') return event.altKey ? null : 'escape';
  if (!event.altKey || isTyping(event.composedPath()[0])) return null;
  return BINDINGS[event.code] ?? null;
}
