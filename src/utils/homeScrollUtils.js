/**
 * Pure helpers for Home ("الرئيسية") Library scroll container & floating row menu positioning.
 */

export function shouldOpenMenuUpward({
  triggerBottom = 0,
  viewportHeight = 800,
  menuHeight = 250,
  bottomInset = 92,
} = {}) {
  const safeViewport = Math.max(0, Number(viewportHeight) || 0);
  const safeBottom = Number(triggerBottom) || 0;
  const safeMenuHeight = Math.max(0, Number(menuHeight) || 0);
  const safeInset = Math.max(0, Number(bottomInset) || 0);
  return safeBottom + safeMenuHeight > safeViewport - safeInset;
}

export function resetAncestorUiScrollTop(node) {
  if (!node || typeof node.closest !== 'function') return false;
  const scroller = node.closest('[data-ui-scroll="true"].ap-main-scroll, .ap-main-scroll');
  if (!scroller) return false;
  if (typeof scroller.scrollTo === 'function') {
    scroller.scrollTo({ top: 0, behavior: 'auto' });
  } else {
    scroller.scrollTop = 0;
  }
  return true;
}
