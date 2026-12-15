// SCREEN PROJECTION from the Godot shell: where each lot the page pins something to stands
// on screen. Overlays say which lots they need (want); the union goes to Godot as
// {t:"watch",bbls}; Godot answers {t:"proj",pts:{bbl:[x,y,on]},d,walk} whenever the camera
// moves (x, y fractions of the window; on 0 when behind the camera or off the edges; d the
// camera's distance from its focus, which the chips fade with as they did with the map's zoom).
export type Proj = { pts: Record<string, [number, number, number]>; d: number; walk: boolean };

let send: ((m: object) => void) | null = null;
let cur: Proj = { pts: {}, d: Infinity, walk: false };
const subs = new Set<() => void>();
const wants = new Map<string, string[]>();
let sentKey = "";

function flush() {
  const all = [...new Set([...wants.values()].flat())].sort();
  const k = all.join(",");
  if (k === sentKey || !send) return;
  sentKey = k;
  send({ t: "watch", bbls: all });
}

export const projection = {
  /** the bridge's sender (startGodotBridge) */
  attach(fn: (m: object) => void) { send = fn; sentKey = ""; flush(); },
  /** a fresh town (or back to the menu): ask again */
  reset() { sentKey = ""; cur = { pts: {}, d: Infinity, walk: false }; flush(); subs.forEach((f) => f()); },
  /** Godot's answer */
  update(p: Proj) { cur = p; (window as unknown as { __godotProj?: Proj }).__godotProj = p; subs.forEach((f) => f()); },
  get: () => cur,
  subscribe(f: () => void) { subs.add(f); return () => { subs.delete(f); }; },
  /** what one overlay needs placed; an empty list drops it */
  want(id: string, bbls: string[]) {
    if (bbls.length) wants.set(id, bbls); else wants.delete(id);
    flush();
  },
};

/** A lot's place in window pixels, or null when it is not on screen. */
export function screenAt(bbl: string): { x: number; y: number } | null {
  const p = cur.pts[bbl];
  if (!p || !p[2]) return null;
  return { x: p[0] * window.innerWidth, y: p[1] * window.innerHeight };
}
