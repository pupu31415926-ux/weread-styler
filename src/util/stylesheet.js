/**
 * 优先复用页面已有的 CSP nonce，确保在收紧 style-src 的环境下仍可挂载样式节点。
 * @returns {string}
 */
export function detectNonce() {
  const el = document.querySelector('style[nonce], script[nonce]');
  return (el instanceof HTMLElement || el instanceof HTMLStyleElement || el instanceof HTMLScriptElement ? el.nonce : '') || el?.getAttribute('nonce') || '';
}

/**
 * 编译可复用的构造式样式表（Constructable Stylesheet）。不支持时返回 null 并回退到 <style>。
 * @param {string} css
 * @returns {CSSStyleSheet | null}
 */
export function compileSheet(css) {
  try {
    if (typeof CSSStyleSheet !== 'function' || !('adoptedStyleSheets' in Document.prototype)) return null;
    const sheet = new CSSStyleSheet();
    if (typeof sheet.replaceSync !== 'function') return null;
    sheet.replaceSync(css);
    return sheet;
  } catch {
    return null;
  }
}
