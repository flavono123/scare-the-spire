export const PULL_RELOAD_DISTANCE = 64;
const PULL_MAX = PULL_RELOAD_DISTANCE * 1.2;

/**
 * Drag-down gesture on `element`: touch through touch events (only those can stop the page
 * from scrolling), mouse and pen through pointer events. `onPull` gets the clamped distance,
 * 0 when the drag ends or turns into something else. The patch Worker's copy lives in
 * `patch-comments-client.js`.
 */
export function attachPullToReload(
  element: HTMLElement,
  onPull: (distance: number) => void,
  onRelease: () => void,
): () => void {
  let start: { x: number; y: number } | null = null;
  let distance = 0;
  const cancel = () => {
    start = null;
    distance = 0;
    onPull(0);
  };
  const move = (x: number, y: number) => {
    if (!start) return false;
    const dy = y - start.y;
    if (dy <= 0 || Math.abs(x - start.x) > dy) {
      // Once pulling, going back up only shrinks the pull; before that it is a scroll.
      if (!distance) {
        if (x !== start.x || y !== start.y) start = null;
        return false;
      }
    }
    distance = Math.max(0, Math.min(dy, PULL_MAX));
    onPull(distance);
    return true;
  };
  const end = () => {
    const crossed = distance >= PULL_RELOAD_DISTANCE;
    cancel();
    if (crossed) onRelease();
  };

  const listeners = [
    ["touchstart", (event: TouchEvent) => {
      if (event.touches.length !== 1) return cancel();
      start = { x: event.touches[0].clientX, y: event.touches[0].clientY };
    }],
    ["touchmove", (event: TouchEvent) => {
      if (event.touches.length !== 1) return cancel();
      if (move(event.touches[0].clientX, event.touches[0].clientY) && event.cancelable) event.preventDefault();
    }],
    ["touchend", end],
    ["touchcancel", cancel],
    ["pointerdown", (event: PointerEvent) => {
      if (event.pointerType === "touch" || event.button !== 0) return;
      start = { x: event.clientX, y: event.clientY };
      element.setPointerCapture(event.pointerId);
    }],
    ["pointermove", (event: PointerEvent) => {
      if (event.pointerType !== "touch") move(event.clientX, event.clientY);
    }],
    ["pointerup", (event: PointerEvent) => {
      if (event.pointerType !== "touch") end();
    }],
    ["pointercancel", (event: PointerEvent) => {
      if (event.pointerType !== "touch") cancel();
    }],
  ] as [string, EventListener][];
  for (const [type, listener] of listeners) element.addEventListener(type, listener, { passive: false });
  return () => {
    for (const [type, listener] of listeners) element.removeEventListener(type, listener);
  };
}
