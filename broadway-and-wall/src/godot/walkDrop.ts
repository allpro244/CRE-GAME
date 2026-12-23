// THE PERSON DRAGGED ONTO THE MAP (ui/WalkDrop.tsx draws them; godot/walk_drop.gd says what is under them).
// Pick them up from the map's bar, hold them over the city, let go: walk mode begins there. Pressed and let go without
// moving, they stay on the pointer: the map is dragged as ever, and a click puts them down. Escape, or letting go over
// a panel or outside the window, puts them back.
//   page -> Godot  {t:"drop",k:"at"|"off"|"pan"|"down"|"end",x,y}   Godot -> page  {t:"drop",ok,label}
type Send = (m: object) => void;

export interface DropState { on: boolean; x: number; y: number; over: boolean; ok?: boolean; label: string }
const REST: DropState = { on: false, x: 0, y: 0, over: false, label: "" };
let state = REST;
const subs = new Set<() => void>();
const put = (s: Partial<DropState>) => { state = { ...state, ...s }; subs.forEach((f) => f()); };
export const drop = {
  get: () => state,
  subscribe: (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; },
};

/** Godot's answer about the place under the person. */
export function dropSaid(m: { ok?: boolean; label?: string }) {
  if (state.on) put({ ok: !!m.ok, label: m.label ?? "" });
}

const PANS: Record<string, [number, number]> = {
  KeyA: [-1, 0], KeyD: [1, 0], KeyW: [0, 1], KeyS: [0, -1], ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1],
};
const EDGE = 26, MOVED = 5;

let put_down: (() => void) | undefined;
/** They are held: `e` is the press on the icon. */
export function pickUp(e: { clientX: number; clientY: number; pointerType?: string }, send: Send, overUi: (el: Element | null) => boolean, carried = false) {
  put_down?.();
  // carried: they stay on the pointer with no button down
  let moved = false;
  let press: { x: number; y: number; map: boolean } | null = carried ? null : { x: e.clientX, y: e.clientY, map: false };
  const keys = new Set<string>();
  let pan = "";
  const off = new AbortController();
  const at = (x: number, y: number) => ({ x: x / window.innerWidth, y: y / window.innerHeight });
  const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < window.innerWidth && y < window.innerHeight;
  const city = (x: number, y: number) => inside(x, y) && !overUi(document.elementFromPoint(x, y));

  const look = (x: number, y: number) => {
    const over = city(x, y);
    if (over) send({ t: "drop", k: "at", ...at(x, y) });
    else if (state.over) send({ t: "drop", k: "off" });
    put({ x, y, over, ...(over ? {} : { ok: undefined, label: "" }) });
    slide();
  };
  // held near the window's edge, or with the map's keys, the map moves under them
  const slide = () => {
    let x = 0, y = 0;
    for (const k of keys) { x += PANS[k][0]; y += PANS[k][1]; }
    if (moved && inside(state.x, state.y) && !press?.map) {
      if (state.x < EDGE) x -= 1; else if (state.x > window.innerWidth - EDGE) x += 1;
      if (state.y < EDGE) y += 1; else if (state.y > window.innerHeight - EDGE) y -= 1;
    }
    const said = `${x},${y}`;
    if (said !== pan) { pan = said; send({ t: "drop", k: "pan", x, y }); }
  };
  const end = () => {
    off.abort();
    put_down = undefined;
    if (press?.map) send({ t: "ptr", k: "up", ...at(state.x, state.y), b: 1 });
    send({ t: "drop", k: "end" });
    put(REST);
  };
  put_down = end;
  const letGo = (x: number, y: number) => {
    if (!city(x, y)) { end(); return; }
    // (Godot looks at that very spot and walks there if it can; the answer to the page is walk mode itself)
    send({ t: "drop", k: "down", ...at(x, y) });
    end();
  };

  const on = <K extends keyof WindowEventMap>(kind: K, f: (ev: WindowEventMap[K]) => void) =>
    window.addEventListener(kind, f, { capture: true, signal: off.signal });
  const eat = (ev: Event) => { ev.preventDefault(); ev.stopImmediatePropagation(); };
  on("pointermove", (ev) => {
    if (press && !press.map && Math.hypot(ev.clientX - press.x, ev.clientY - press.y) > MOVED) {
      moved = true;
      if (carried) { press.map = true; send({ t: "ptr", k: "down", ...at(press.x, press.y), b: 1 }); }
    }
    if (carried) moved = true;
    if (press?.map) send({ t: "ptr", k: "move", ...at(ev.clientX, ev.clientY) });
    look(ev.clientX, ev.clientY);
  });
  on("pointerdown", (ev) => {
    if (ev.button !== 0) return;             // (the right button turns the map, as ever)
    if (!city(ev.clientX, ev.clientY)) { eat(ev); end(); return; }
    eat(ev);
    press = { x: ev.clientX, y: ev.clientY, map: false };
  });
  on("pointerup", (ev) => {
    if (ev.button !== 0 || !press) return;
    eat(ev);
    if (!carried && !moved) { carried = true; press = null; return; }
    if (press.map) { send({ t: "ptr", k: "up", ...at(ev.clientX, ev.clientY), b: 1 }); press = null; return; }
    press = null;
    letGo(ev.clientX, ev.clientY);
  });
  for (const kind of ["click", "dblclick", "mousedown", "mouseup"] as const) on(kind, (ev) => { if (ev.button === 0) eat(ev); });
  on("keydown", (ev) => {
    if (ev.key === "Escape") { eat(ev); end(); return; }
    if (ev.code in PANS && !ev.ctrlKey && !ev.metaKey && !ev.altKey) { eat(ev); keys.add(ev.code); slide(); }
  });
  on("keyup", (ev) => { if (keys.delete(ev.code)) slide(); });
  on("blur", end);
  on("pointercancel", end);
  put({ on: true, x: e.clientX, y: e.clientY, over: false, ok: undefined, label: "" });
}
