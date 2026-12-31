/** 写在 <html> 上的变量与属性。值未变化时不写入，避免无谓的整页样式重算。 */

const PREFIX = '--wrp-';
/** @type {Map<string, string>} */
const applied = new Map();

/** @param {string} name @param {string | null} value */
export function setRootVar(name, value) {
  if ((applied.get(name) ?? null) === value) return;
  const { style } = document.documentElement;
  if (value === null) {
    applied.delete(name);
    style.removeProperty(PREFIX + name);
  } else {
    applied.set(name, value);
    style.setProperty(PREFIX + name, value);
  }
}

/** @param {string} name @param {string | null} value */
export function setRootAttr(name, value) {
  const root = document.documentElement;
  if (root.getAttribute(name) === value) return;
  if (value === null) root.removeAttribute(name);
  else root.setAttribute(name, value);
}

/** 离开阅读页时清空，不在书架等页面留下任何痕迹 @param {string[]} attrs */
export function clearRoot(attrs) {
  for (const name of [...applied.keys()]) setRootVar(name, null);
  for (const name of attrs) setRootAttr(name, null);
}
