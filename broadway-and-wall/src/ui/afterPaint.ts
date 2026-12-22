/**
 * Run `f` once the screen that asked for it has been painted; the answer cancels it. For slow work a panel can show
 * itself without. (requestAnimationFrame runs just before a paint, so the task queued from one runs just after it.)
 */
export function afterPaint(f: () => void): () => void {
  let task = 0;
  const frame = requestAnimationFrame(() => { task = window.setTimeout(f, 0); });
  return () => { cancelAnimationFrame(frame); window.clearTimeout(task); };
}
