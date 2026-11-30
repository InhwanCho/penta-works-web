/** Animate measured heights so native disclosures work on mobile browsers too. */
export function transitionHeight(element: HTMLElement, from: number, to: number, finish: () => void) {
  if (!element.animate || window.matchMedia("(prefers-reduced-motion: reduce)").matches || Math.abs(from - to) < 1) {
    finish();
    return null;
  }
  const overflow = element.style.overflow, boxSizing = element.style.boxSizing;
  element.style.overflow = "hidden";
  element.style.boxSizing = "border-box";
  const animation = element.animate([{ height: `${from}px` }, { height: `${to}px` }], {
    duration: 220, easing: "cubic-bezier(0.2, 0, 0, 1)",
  });
  const cancel = () => {
    animation.onfinish = null;
    animation.cancel();
    element.style.overflow = overflow;
    element.style.boxSizing = boxSizing;
  };
  animation.onfinish = () => { cancel(); finish(); };
  return cancel;
}
