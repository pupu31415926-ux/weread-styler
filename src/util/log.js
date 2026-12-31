const DEBUG_KEY = 'wrp_debug';
const MAX_RECORDS = 20;
const MAX_MESSAGE_LENGTH = 240;

/** @type {{ stage: string, message: string, at: string }[]} */
const records = [];

function isDebugEnabled() {
  try {
    return localStorage.getItem(DEBUG_KEY) === '1';
  } catch {
    return false;
  }
}

/**
 * 截断过长异常并脱敏 URL 查询参数，避免页面内其他脚本通过公开诊断接口读取敏感信息。
 * @param {string} raw
 */
function sanitizeMessage(raw) {
  const masked = raw.replace(/\?[^\s"'<>)]+/g, '?[redacted]');
  return masked.length > MAX_MESSAGE_LENGTH ? `${masked.slice(0, MAX_MESSAGE_LENGTH)}…` : masked;
}

/** @param {string} stage @param {unknown} [detail] */
export function debug(stage, detail) {
  if (isDebugEnabled()) console.debug(`[weread-styler] ${stage}`, detail ?? '');
}

/**
 * 记录一次已被处理的异常。它们不会打扰读者，但会出现在「复制诊断信息」里。
 * @param {string} stage
 * @param {unknown} error
 */
export function report(stage, error) {
  const raw = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  const message = sanitizeMessage(raw);
  const last = records[records.length - 1];
  if (!last || last.stage !== stage || last.message !== message) {
    records.push({ stage, message, at: new Date().toISOString() });
    if (records.length > MAX_RECORDS) records.shift();
  }
  debug(stage, error);
}

export function recentErrors() {
  return records.map((entry) => ({ ...entry }));
}
