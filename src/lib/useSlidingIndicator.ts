import { useLayoutEffect, useRef, type RefObject } from "react";

/**
 * Positions a single indicator element over the active child of a container, so the highlight
 * glides between items instead of cutting. The container receives --ind-x/y/w/h (px) and
 * `data-ind="ready"` once measured (so the very first placement doesn't animate in from 0,0).
 */
export function useSlidingIndicator(
  container: RefObject<HTMLElement | null>,
  activeSelector: string,
  dep: unknown
) {
  const placed = useRef(false);
  useLayoutEffect(() => {
    const root = container.current;
    if (!root) return;
    const measure = () => {
      const el = root.querySelector<HTMLElement>(activeSelector);
      if (!el) {
        root.removeAttribute("data-ind");
        placed.current = false;
        return;
      }
      root.style.setProperty("--ind-x", `${el.offsetLeft}px`);
      root.style.setProperty("--ind-y", `${el.offsetTop}px`);
      root.style.setProperty("--ind-w", `${el.offsetWidth}px`);
      root.style.setProperty("--ind-h", `${el.offsetHeight}px`);
      if (!placed.current) {
        placed.current = true;
        // Next frame: enable transitions only after the first position has been painted.
        requestAnimationFrame(() => root.setAttribute("data-ind", "ready"));
      }
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(root);
    return () => ro.disconnect();
  }, [container, activeSelector, dep]);
}
