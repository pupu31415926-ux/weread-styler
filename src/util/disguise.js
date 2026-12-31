/**
 * 保持包装函数与原生方法相同的 name 与 length，降低被站点特性检测或监控脚本误判的可能。
 * @template {Function} F
 * @param {F} wrapped
 * @param {Function} native
 * @param {string} [name]
 * @returns {F}
 */
export function disguise(wrapped, native, name = native.name) {
  try {
    Object.defineProperty(wrapped, 'name', { value: name, configurable: true });
    Object.defineProperty(wrapped, 'length', { value: native.length, configurable: true });
  } catch {
    /* 极少数环境禁止重定义函数元属性时忽略 */
  }
  return wrapped;
}
