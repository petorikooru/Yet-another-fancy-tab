// @ts-check
/** Responsive viewport helpers shared by layout and shortcut rendering. */
export const mobileViewportQuery = window.matchMedia('(max-width: 700px)');
export const touchViewportQuery = window.matchMedia('(hover: none), (pointer: coarse)');

export function isMobileViewport() {
  return mobileViewportQuery.matches;
}

export function isTouchViewport() {
  return touchViewportQuery.matches;
}

export function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

export function setResponsiveClasses() {
  if (!document.body) return;
  document.body.classList.toggle('mobile-viewport', isMobileViewport());
  document.body.classList.toggle('touch-device', isTouchViewport());
}
