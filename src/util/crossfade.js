import { report } from './log.js';

const ATTR = 'data-wrp-crossfade';

/** @type {any} */
let running = null;

/**
 * 用整页交叉淡化呈现一次外观变化。
 *
 * 正文是 Canvas，给背景加 CSS 过渡会出现「背景在渐变、文字已跳变」的错位；
 * View Transition 对前后两帧整体淡化，画布与界面同步。不支持或读者要求减少
 * 动态效果时，直接切换。
 * @param {() => void} update
 */
export function crossfade(update) {
  const doc = /** @type {any} */ (document);
  running?.skipTransition();
  if (
    typeof doc.startViewTransition !== 'function' ||
    document.visibilityState !== 'visible' ||
    matchMedia('(prefers-reduced-motion: reduce)').matches
  ) {
    update();
    return;
  }

  const root = document.documentElement;
  root.setAttribute(ATTR, '');
  let transition;
  try {
    transition = doc.startViewTransition(update);
  } catch (error) {
    root.removeAttribute(ATTR);
    report('crossfade', error);
    update();
    return;
  }
  running = transition;
  // 被新的切换跳过时 ready 会拒绝，属于正常情况
  transition.ready.catch(() => {});
  transition.finished
    .catch((/** @type {unknown} */ error) => report('crossfade', error))
    .finally(() => {
      if (running !== transition) return;
      running = null;
      root.removeAttribute(ATTR);
    });
}
