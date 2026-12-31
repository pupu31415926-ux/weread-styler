const FOCUSABLE =
  'button:not(:disabled), input:not(:disabled), textarea:not(:disabled), select:not(:disabled), summary, [href], [tabindex]:not([tabindex="-1"])';

/** @param {HTMLElement} el */
function isTabbable(el) {
  if (el.closest('[hidden]')) return false;
  const closedDetails = el.closest('details:not([open])');
  if (closedDetails && closedDetails.querySelector(':scope > summary') !== el) return false;
  return true;
}

/**
 * 将 Tab / Shift+Tab 焦点约束在弹窗内部，防止焦点穿过遮罩逃逸到下层阅读页。
 * @param {HTMLElement} container
 * @param {KeyboardEvent} event
 * @param {Element | null} activeElement
 */
export function trapFocus(container, event, activeElement) {
  if (event.key !== 'Tab' || event.altKey || event.ctrlKey || event.metaKey) return;
  const items = /** @type {HTMLElement[]} */ ([...container.querySelectorAll(FOCUSABLE)]).filter(isTabbable);
  if (!items.length) {
    event.preventDefault();
    return;
  }
  const first = items[0];
  const last = items[items.length - 1];
  if (event.shiftKey) {
    if (activeElement === first || activeElement === container || !activeElement) {
      event.preventDefault();
      last.focus();
    }
  } else if (activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}
