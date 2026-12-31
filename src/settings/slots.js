/**
 * 「全天一套」与「日夜分开」两种用法共用的读写逻辑。
 * 日夜分开时，读者看到的是哪一套，改动就落在哪一套上。
 *
 * @typedef {import('./schema.js').Settings} Settings
 * @typedef {import('./schema.js').Slot} Slot
 */

/** @param {Settings} s @param {boolean} isDay @returns {Slot} */
export function activeSlot(s, isDay) {
  return s.followDayNight ? (isDay ? s.day : s.night) : s;
}

/** @param {Settings} s @param {boolean} isDay @param {Partial<Slot>} change @returns {Partial<Settings>} */
export function patchSlot(s, isDay, change) {
  if (!s.followDayNight) return change;
  return isDay ? { day: { ...s.day, ...change } } : { night: { ...s.night, ...change } };
}

/**
 * 打开或关闭「日夜分开」。当前看到的配色保持不变，不会因为拨动开关而跳变。
 * @param {Settings} s @param {boolean} isDay @param {boolean} follow @returns {Partial<Settings>}
 */
export function patchFollow(s, isDay, follow) {
  const { themeId, customBg, customText } = activeSlot(s, isDay);
  const slot = { themeId, customBg, customText };
  if (!follow) return { followDayNight: false, ...slot };
  return { followDayNight: true, [isDay ? 'day' : 'night']: slot };
}
