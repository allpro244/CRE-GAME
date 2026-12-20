export const schemeHint = "Drag to rotate · Right-drag up or down to inspect floors · Scroll to zoom";

// Pan is a fraction of the building height, so changing the design or zoom
// keeps the selected floor in view. Dragging down pulls the roof into view.
export function schemeDrag(host: HTMLElement, stopSpin: () => void,
  move: (dx: number, dy: number, pan: boolean) => void) {
  let drag: { x: number; y: number; id: number; pan: boolean } | undefined;
  const down = (e: PointerEvent) => {
    if (drag || (e.button !== 0 && e.button !== 2)) return;
    drag = { x: e.clientX, y: e.clientY, id: e.pointerId, pan: e.button === 2 };
    host.setPointerCapture(e.pointerId);
    stopSpin();
  };
  const dragMove = (e: PointerEvent) => {
    if (drag?.id !== e.pointerId) return;
    move(e.clientX - drag.x, e.clientY - drag.y, drag.pan);
    drag.x = e.clientX;
    drag.y = e.clientY;
  };
  const up = (e: PointerEvent) => { if (drag?.id === e.pointerId) drag = undefined; };
  const menu = (e: MouseEvent) => e.preventDefault();
  host.addEventListener("pointerdown", down);
  host.addEventListener("pointermove", dragMove);
  host.addEventListener("lostpointercapture", up);
  host.addEventListener("contextmenu", menu);
  return () => {
    host.removeEventListener("pointerdown", down);
    host.removeEventListener("pointermove", dragMove);
    host.removeEventListener("lostpointercapture", up);
    host.removeEventListener("contextmenu", menu);
  };
}
