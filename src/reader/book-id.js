/**
 * 从阅读页网址里读出书籍编号。
 *
 * 编号写成「校验 3 位 + 类型 1 位 + 2 + 校验 2 位 + 若干段」，每段是「两位十六进制长度 + 内容」，段与段之间用 g 隔开。
 * 类型 3 是数字编号，每 9 位十进制一段；类型 4 是文字编号（自己导入的书形如 CB_…），内容是各字符的编码。
 * 双栏模式翻到别的章节时网址不变，因此只用来识别书，不用来判断章节。
 * @param {string} pathname @returns {string} 无法识别时返回空串
 */
export function bookIdFromPath(pathname) {
  const code = /\/reader\/([0-9a-g]+)/i.exec(pathname)?.[1] ?? '';
  const type = code[3];
  if (code.length < 10 || code[4] !== '2' || (type !== '3' && type !== '4')) return '';
  /** @type {string[]} */
  const parts = [];
  let at = 7;
  do {
    const size = parseInt(code.slice(at, at + 2), 16);
    const part = code.slice(at + 2, at + 2 + size);
    if (!size || part.length !== size || /g/i.test(part)) return '';
    parts.push(part);
    at += 2 + size;
  } while (code[at]?.toLowerCase() === 'g' && at++);

  if (type === '3') {
    const digits = parts.map((part) => String(parseInt(part, 16)));
    return digits.map((d, i) => (i < digits.length - 1 ? d.padStart(9, '0') : d)).join('');
  }
  const text = parts.join('').replace(/../g, (pair) => String.fromCharCode(parseInt(pair, 16)));
  return /^[\w-]+$/.test(text) ? text : '';
}
