/** Pointer capture fails for pointers the browser no longer tracks (or synthetic ones); the gesture still works without it. */
export function capture(element: Element | null | undefined, pointerId: number) {
  try { element?.setPointerCapture(pointerId); } catch { /* Keep following the pointer through bubbling events. */ }
}
